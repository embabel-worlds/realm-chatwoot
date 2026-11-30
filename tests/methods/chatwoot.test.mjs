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
