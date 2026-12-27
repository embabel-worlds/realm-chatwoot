import { test } from "node:test";
import assert from "node:assert/strict";
import { ChatwootConversation } from "../../wasm/handlers.ts";
import { instance, shape, stubGateway } from "./gateway.mjs";

const OWN = new Set(["ChatwootDesk", "ChatwootCompanyCases", "ChatwootTextSearch", "ChatwootConversation", "ChatwootMessage"]);
function assertOwnReads(g) {
  for (const { cypher } of g.sent.filter((s) => s.cypher)) {
    const { labels, limit, unlabelled, anonymous } = shape(cypher);
    assert.deepEqual(anonymous, [], `every node is named: ${cypher}`);
    assert.deepEqual(unlabelled, [], `every node carries a label: ${cypher}`);
    for (const l of labels) assert.ok(OWN.has(l), `${l}: ${cypher}`);
    assert.equal(limit, "512", cypher);
  }
}

const row = (m) => ({ status: "open", waitingSince: 1_700_000_000, ...m });

test("awaitingReply: Chatwoot's waitingSince, and customer messages since our last visible reply", async () => {
  const g = stubGateway([["HAS_MESSAGE", { rows: [
    row({ messageId: 1, messageType: 0, sentAt: 10, body: "It is broken" }),
    row({ messageId: 2, messageType: 2, sentAt: 11, body: "Assigned to Sam" }),
    row({ messageId: 3, messageType: 1, internal: true, sentAt: 12, body: "sync bug" }),
    row({ messageId: 4, messageType: 1, sentAt: 13, body: "Fixed now?" }),
    row({ messageId: 5, messageType: 0, sentAt: 14, body: "No" }),
    row({ messageId: 6, messageType: 0, sentAt: 15, body: "Still no" }),
  ] }]]);
  const r = await instance(ChatwootConversation, { id: 7, accountKey: "Acme.com" }, g).awaitingReply();
  assert.deepEqual([r.awaiting, r.waitingSince, r.unansweredCustomerMessages, r.lastReply.body, r.lastCustomerMessage.body],
    [true, "2023-11-14T22:13:20.000Z", 2, "Fixed now?", "Still no"]);
  assert.deepEqual(g.sent[0].params, { account: "acme.com", id: 7 });
  const idle = stubGateway([["HAS_MESSAGE", { rows: [{ status: "pending", waitingSince: 0, messageId: null }] }]]);
  const n = await instance(ChatwootConversation, { id: 7, accountKey: "acme.com" }, idle).awaitingReply();
  assert.deepEqual([n.awaiting, n.hoursWaiting, n.unansweredCustomerMessages], [false, 0, 0]);
  assertOwnReads(g);
});

test("the account's open caseload: open first, this case marked, escalations counted", async () => {
  const g = stubGateway([["RETURN c.id AS id", { rows: [
    { id: 7, status: "open", priority: "low", openedOn: "2026-06-01" },
    { id: 9, status: "open", priority: "urgent", openedOn: "2026-06-05" },
    { id: 10, status: "pending", priority: "high", openedOn: "2026-06-20" },
  ] }]]);
  const r = await instance(ChatwootConversation, { id: 7, accountKey: "acme.com" }, g).accountOpenCases();
  assert.deepEqual(r.cases.map((x) => [x.id, x.thisCase]), [[9, false], [7, true], [10, false]]);
  assert.deepEqual([r.open, r.pending, r.escalated], [2, 1, 1]);
  assertOwnReads(g);
});

test("a case with no accountKey says why it cannot be read again", async () => {
  await assert.rejects(() => instance(ChatwootConversation, { id: 7 }, stubGateway([])).awaitingReply(), /has no accountKey/);
  await assert.rejects(() => instance(ChatwootConversation, { accountKey: "acme.com" }, stubGateway([])).accountOpenCases(), /the object has no id/);
});

test("the compiled tier's commands are carried over with the same Chatwoot calls", async () => {
  const g = stubGateway([], { __apis: { chatwoot: { chatwootConversationAssign: {}, chatwootMessageCreate: { id: 77 } } } });
  const c = instance(ChatwootConversation, { id: 7, accountKey: "acme.com" }, g);
  assert.equal(await c.addNote("internal"), 77);
  assert.equal(await c.reply("hello"), 77);
  await c.assign({ teamId: 3 });
  await c.unassign();
  await assert.rejects(() => c.assign({}), /agentId or a teamId/);
  assert.deepEqual(g.sent.map((s) => s.args), [
    { conversation_id: 7, content: "internal", message_type: "outgoing", private: true },
    { conversation_id: 7, content: "hello", message_type: "outgoing", private: false },
    { conversation_id: 7, team_id: 3 },
    { conversation_id: 7, assignee_id: 0 },
  ]);
});

test("an id is a string in the graph: it is sent as a number, and still marks this case", async () => {
  const g = stubGateway([
    ["HAS_MESSAGE", { rows: [row({ messageId: null })] }],
    ["RETURN c.id AS id", { rows: [{ id: 7, status: "open", openedOn: "2026-06-01" }] }],
  ]);
  const c = instance(ChatwootConversation, { id: "7", accountKey: "acme.com" }, g);
  assert.equal((await c.awaitingReply()).lastCustomerMessage, null);
  assert.equal(g.sent[0].params.id, 7);
  assert.equal((await c.accountOpenCases()).cases[0].thisCase, true);
});

test("hoursWaiting counts the whole hours since waitingSince", async () => {
  const g = stubGateway([["HAS_MESSAGE", { rows: [row({ waitingSince: Math.floor(Date.now() / 1000) - 2 * 3600 - 60, messageId: null })] }]]);
  assert.equal((await instance(ChatwootConversation, { id: 7, accountKey: "acme.com" }, g).awaitingReply()).hoursWaiting, 2);
});

test("a wait that began a moment ahead of this clock is no hours, not minus one", async () => {
  const g = stubGateway([["HAS_MESSAGE", { rows: [row({ waitingSince: Math.floor(Date.now() / 1000) + 30, messageId: null })] }]]);
  const r = await instance(ChatwootConversation, { id: 7, accountKey: "acme.com" }, g).awaitingReply();
  assert.deepEqual([r.awaiting, r.hoursWaiting], [true, 0]);
});

test("no answer from a read that failed, was cut short, or did not find the case", async () => {
  const ask = (answer) => instance(ChatwootConversation, { id: 7, accountKey: "acme.com" }, stubGateway([["MATCH", answer]]));
  const some = [row({ id: 7, messageId: 1, messageType: 0 })];
  for (const warning of [
    "PRODUCER_ERROR: Chatwoot answered 500", "PARTIAL_RESULT: 40 pages were read", "COMPUTE_FAILED: sentOn on 1 record",
    "UNLINKED_CHILDREN: 1 record has no id", "FILTER_REJECTED: status",
  ]) {
    await assert.rejects(() => ask({ rows: some, warnings: [warning] }).awaitingReply(), /could not be read in full/);
    await assert.rejects(() => ask({ rows: some, warnings: [warning] }).accountOpenCases(), /could not be read in full/);
  }
  const full = { rows: Array.from({ length: 512 }, () => some[0]) };
  await assert.rejects(() => ask(full).awaitingReply(), /more than 511 records/);
  await assert.rejects(() => ask(full).accountOpenCases(), /more than 511 records/);
  await assert.rejects(() => ask({ rows: [] }).awaitingReply(), /not among acme\.com's cases/);
  // Advice about a query leaves nothing out.
  assert.equal((await ask({ rows: some, warnings: ["FILTERED_IN_GRAPH: status"] }).accountOpenCases()).open, 1);
});

test("neighbors asks the graph about this case, and passes the options on", async () => {
  const asked = [];
  const g = { kg: { neighbors: async (args) => { asked.push(args); return []; } } };
  const c = instance(ChatwootConversation, { id: 7 }, g);
  await c.neighbors();
  await c.neighbors({ hops: 2 });
  assert.deepEqual(asked, [{ id: 7 }, { id: 7, hops: 2 }]);
});
