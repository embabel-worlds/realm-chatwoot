import { describe, it, expect, vi } from "vitest";
import { ChatwootConversation } from "../wasm/handlers";
import { entityForTest } from "./realm-types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function conversation(chatwootcases: Record<string, (args: any) => any>) {
  return entityForTest(ChatwootConversation, { id: "2241", subject: "Export fails" }, { chatwootcases });
}

/** What the host answers in place of Chatwoot while a call is held for the owner, and once they decided. */
const held = (status: string, more: object = {}) => ({ held: true, request: "req_1", requested: "req_1", status, note: `it is ${status}`, ...more });

describe("ChatwootConversation", () => {
  it("assigns to an agent or a team, and unassigns with 0", async () => {
    // Chatwoot answers the agent or the team, and null once nobody has it.
    const chatwootConversationAssign = vi.fn(async ({ body }) => (body.assignee_id === 0 ? null : { id: body.assignee_id ?? body.team_id }));
    const c = conversation({ chatwootConversationAssign });
    const done = { sent: true, status: "sent", request: null, note: null };
    expect(await c.assign({ agentId: 1 })).toEqual(done);
    expect(await c.assign({ teamId: 3 })).toEqual(done);
    expect(await c.unassign()).toEqual(done);
    expect(chatwootConversationAssign.mock.calls).toEqual([
      [{ conversation_id: 2241, body: { assignee_id: 1 } }],
      [{ conversation_id: 2241, body: { team_id: 3 } }],
      [{ conversation_id: 2241, body: { assignee_id: 0 } }],
    ]);
  });

  it("sends no assignment that would not do what it says", async () => {
    const chatwootConversationAssign = vi.fn(async () => null);
    const c = conversation({ chatwootConversationAssign });
    await expect(c.assign({})).rejects.toThrow(/agentId or a teamId/);
    await expect(c.assign(undefined as never)).rejects.toThrow(/agentId or a teamId/);
    await expect(c.assign({ agentId: 1, teamId: 3 })).rejects.toThrow(/not both/);
    await expect(c.assign({ agentId: 0 })).rejects.toThrow(/call unassign/);
    expect(chatwootConversationAssign).not.toHaveBeenCalled();
  });

  it("says when Chatwoot had no such agent and left the conversation with nobody", async () => {
    const c = conversation({ chatwootConversationAssign: vi.fn(async () => null) });
    expect(await c.assign({ agentId: 99 })).toMatchObject({ sent: true, status: "unassigned", note: expect.stringMatching(/no agent 99/) });
  });

  it("says when a Chatwoot before 4.17 had no such team and left the conversation in none", async () => {
    const c = conversation({ chatwootConversationAssign: vi.fn(async () => null) });
    expect(await c.assign({ teamId: 99 })).toMatchObject({ sent: true, status: "unassigned", note: expect.stringMatching(/no team 99/) });
  });

  it("doesn't say Chatwoot lacks the agent when the assignment was held and never reached it", async () => {
    const c = conversation({ chatwootConversationAssign: vi.fn(async () => held("pending")) });
    expect(await c.assign({ agentId: 1 })).toEqual({ sent: false, status: "pending", request: "req_1", note: "it is pending" });
  });

  it("keeps a note internal, and only reply reaches the customer", async () => {
    const chatwootMessageCreate = vi.fn(async () => ({ id: 88 }));
    const c = conversation({ chatwootMessageCreate });
    expect(await c.addNote("Customer is on the enterprise plan")).toEqual({ sent: true, status: "sent", request: null, note: null, messageId: 88 });
    await c.reply("We have reproduced it and are on it.");
    expect(chatwootMessageCreate.mock.calls).toEqual([
      [{ conversation_id: 2241, body: { content: "Customer is on the enterprise plan", message_type: "outgoing", private: true } }],
      [{ conversation_id: 2241, body: { content: "We have reproduced it and are on it.", message_type: "outgoing", private: false } }],
    ]);
  });

  it("says a message is waiting for the owner, and what they answered, never that it was sent when it wasn't", async () => {
    const answers = [
      held("pending"),
      held("approved", { result: '{"id":88,"content":"hello","sender":{"id":5}}' }),
      held("approved", { result: '{"id":88,"content":"a long one, cut sh' }),
      held("approved", { result: '{"content":"{\\"id\\":5}","id":88}' }),
      held("approved", { result: null }),
      held("rejected"),
      held("unknown"),
    ];
    const c = conversation({ chatwootMessageCreate: vi.fn(async () => answers.shift()) });
    const said = async () => { const { sent, status, messageId } = await c.reply("hello"); return [sent, status, messageId]; };
    expect(await c.reply("hello")).toEqual({ sent: false, status: "pending", request: "req_1", note: "it is pending", messageId: null });
    expect(await said()).toEqual([true, "approved", 88]);
    expect(await said()).toEqual([true, "approved", 88]);
    expect(await said()).toEqual([true, "approved", null]);
    expect(await said()).toEqual([true, "approved", null]);
    expect(await said()).toEqual([false, "rejected", null]);
    expect(await said()).toEqual([false, "unknown", null]);
  });

  it("sends nothing empty, and nothing to an id that is not Chatwoot's", async () => {
    await expect(conversation({ chatwootMessageCreate: vi.fn() }).addNote("  ")).rejects.toThrow(/some text/);
    const bad = entityForTest(ChatwootConversation, { id: "globex.io" }, { chatwootcases: {} });
    await expect(bad.reply("hi")).rejects.toThrow(/not a Chatwoot conversation id/);
  });
});
