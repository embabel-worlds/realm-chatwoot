/*
 * What the team can do to a Chatwoot conversation, carried over unchanged from src/api/
 * (conversation.ts and chatwoot.ts), where the compiled bundle declares them. A realm.ts realm
 * builds its types from wasm/handlers.ts and not from that bundle, so the same commands live here
 * too, with the same names, arguments, doc comments and Chatwoot calls; ChatwootConversation in
 * handlers.ts extends this class. Each calls one of the realm's write operations in
 * apis/chatwoot.json.
 *
 * Writing to the customer and writing for the team are different methods, not a flag: `addNote`
 * is only ever seen by agents, and `reply` is the one call that reaches the customer.
 */
import { Entity } from "@embabel/realm-types";

/** Who a conversation goes to: an agent, a team, or both. */
export interface Assignee {
  agentId?: number;
  teamId?: number;
}

interface Neighbor {
  id: string;
  label: string;
  name?: string;
  hops: number;
  relPath?: string[];
}

const chatwoot = (gateway: unknown) => (gateway as { chatwoot: Record<string, (args: unknown) => Promise<any>> }).chatwoot;
const kg = (gateway: unknown) => (gateway as { kg: { neighbors(args: unknown): Promise<Neighbor[]> } }).kg;

/** The conversation's Chatwoot id. The graph carries ids as strings; Chatwoot's are integers. */
function chatwootId(id: unknown): number {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`not a Chatwoot conversation id: '${String(id)}'`);
  return n;
}

async function post(gateway: unknown, id: unknown, text: string, internal: boolean): Promise<number> {
  if (!text.trim()) throw new Error("a message needs some text");
  const message = await chatwoot(gateway).chatwootMessageCreate({
    conversation_id: chatwootId(id), content: text, message_type: "outgoing", private: internal,
  });
  return message.id;
}

/** What the team can do to a conversation once found. */
export class ChatwootConversationCommands extends Entity {
  declare id: number;

  /**
   * Who/what this entity is connected to, related to, or works with in the knowledge graph. Inherited by every pack type, so a new type is graph- navigable for free. Walks outward `hops` (1–3, default 1); optionally filter relationship types (CSV) and cap with `limit`. Returns the connected nodes nearest-first; empty if this node isn't persisted yet.
   */
  async neighbors(args?: { hops?: number; relTypes?: string; limit?: number }): Promise<Neighbor[]> {
    return kg(this.gateway).neighbors({ id: this.id, ...(args ?? {}) });
  }

  /** Put the conversation in an agent's or a team's queue. The customer is not told. */
  async assign(to: Assignee): Promise<void> {
    if (to.agentId === undefined && to.teamId === undefined) throw new Error("assign needs an agentId or a teamId");
    await chatwoot(this.gateway).chatwootConversationAssign({
      conversation_id: chatwootId(this.id),
      ...(to.agentId !== undefined ? { assignee_id: to.agentId } : {}),
      ...(to.teamId !== undefined ? { team_id: to.teamId } : {}),
    });
  }

  /** Take the conversation out of whoever's queue it is in. */
  async unassign(): Promise<void> {
    await chatwoot(this.gateway).chatwootConversationAssign({ conversation_id: chatwootId(this.id), assignee_id: 0 });
  }

  /** Add an internal note to the conversation. Only agents see it; the customer never does. */
  async addNote(text: string): Promise<number> {
    return post(this.gateway, this.id, text, true);
  }

  /** Reply to the customer, on the conversation's channel. Once delivered it cannot be recalled. */
  async reply(text: string): Promise<number> {
    return post(this.gateway, this.id, text, false);
  }
}
