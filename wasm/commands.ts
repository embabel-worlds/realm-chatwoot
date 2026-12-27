/*
 * What the team can do to a Chatwoot conversation. ChatwootConversation in handlers.ts extends this
 * class. Each command calls one of the operations of apis/chatwoot-writes.json, which realm.ts
 * declares as the API `chatwootcases`. An operation's fields go under `body`; its path parameter doesn't.
 *
 * Writing to the customer and writing for the team are different methods, not a flag: `addNote`
 * is only ever seen by agents, and `reply` is the one call that reaches the customer.
 *
 * Both ask the owner every time, because chatwootMessageCreate says `approval: always`. The host then
 * answers the call at once with the request it made, not with Chatwoot's message, so what a command
 * returns says which of the two it is.
 */
import { Entity, Reads } from "@embabel/realm-types";

/** Who a conversation goes to: an agent or a team. Chatwoot takes one of them at a time. */
export interface Assignee {
  agentId?: number;
  teamId?: number;
}

/** What became of a command. */
export interface Outcome {
  /** Whether Chatwoot has it: false while it waits for the owner and after a no, and when that is `unknown`. */
  sent: boolean;
  /**
   * `sent` when it went out now. Otherwise where the owner's answer stands: `pending`, `approved` (it was
   * sent when they approved it, and not again now), `rejected`, or `unknown` (sent, and no
   * answer came back, so look in Chatwoot). `unassigned`: Chatwoot has no such agent or team, and took the
   * conversation from the one it had.
   */
  status: string;
  /** The request in Approvals, when the owner was asked. */
  request: string | null;
  /** Where the request stands, in the host's words, or what `unassigned` did. */
  note: string | null;
}

/** What became of a message. */
export interface MessageOutcome extends Outcome {
  /** Chatwoot's id of the message once it was sent, or null when it wasn't or its id is not known. */
  messageId: number | null;
}

interface Neighbor {
  id: string;
  label: string;
  name?: string;
  hops: number;
  relPath?: string[];
}

type Answer = Record<string, unknown> | null;
const chatwoot = (gateway: unknown) => (gateway as { chatwootcases: Record<string, (args: unknown) => Promise<Answer>> }).chatwootcases;
const kg = (gateway: unknown) => (gateway as { kg: { neighbors(args: unknown): Promise<Neighbor[]> } }).kg;

/** The conversation's Chatwoot id. The graph carries ids as strings; Chatwoot's are integers. */
function chatwootId(id: unknown): number {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`not a Chatwoot conversation id: '${String(id)}'`);
  return n;
}

const said = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** Chatwoot's answer, or the host's when the call is held for the owner, which it marks `held: true`. */
function outcome(answer: Answer): Outcome {
  if (answer?.held !== true) return { sent: true, status: "sent", request: null, note: null };
  const status = said(answer.status) ?? "unknown";
  return { sent: status === "approved", status, request: said(answer.request), note: said(answer.note) };
}

/** The id in Chatwoot's message: the answer itself, or what an approved request keeps of it as text, which may be cut short. */
function messageId(answer: Answer): number | null {
  const id = answer?.held === true ? /^\s*\{\s*"id":\s*(\d+)/.exec(said(answer.result) ?? "")?.[1] : answer?.id;
  return id === undefined || id === null ? null : Number(id);
}

async function post(gateway: unknown, id: unknown, text: string, internal: boolean): Promise<MessageOutcome> {
  if (typeof text !== "string" || !text.trim()) throw new Error("a message needs some text");
  const answer = await chatwoot(gateway).chatwootMessageCreate({
    conversation_id: chatwootId(id), body: { content: text, message_type: "outgoing", private: internal },
  });
  return { ...outcome(answer), messageId: messageId(answer) };
}

const assignment = (gateway: unknown, id: unknown, body: { assignee_id: number } | { team_id: number }): Promise<Answer> =>
  chatwoot(gateway).chatwootConversationAssign({ conversation_id: chatwootId(id), body });

/** What the team can do to a conversation once found. */
export class ChatwootConversationCommands extends Entity {
  declare id: number;

  /**
   * Who/what this entity is connected to, related to, or works with in the knowledge graph. Inherited by every pack type, so a new type is graph- navigable for free. Walks outward `hops` (1–3, default 1); optionally filter relationship types (CSV) and cap with `limit`. Returns the connected nodes nearest-first; empty if this node isn't persisted yet.
   */
  @Reads()
  async neighbors(args?: { hops?: number; relTypes?: string; limit?: number }): Promise<Neighbor[]> {
    return kg(this.gateway).neighbors({ id: this.id, ...(args ?? {}) });
  }

  /** Put the conversation in an agent's queue, or in a team's: give one of the two. It is done at once, without asking the owner, and the customer is not told. */
  async assign(to: Assignee): Promise<Outcome> {
    const { agentId, teamId } = to ?? {};
    if (agentId !== undefined && teamId !== undefined) throw new Error("assign takes an agentId or a teamId, not both: Chatwoot would keep only the agent");
    if (agentId === undefined && teamId === undefined) throw new Error("assign needs an agentId or a teamId");
    if (!((agentId ?? teamId)! > 0)) throw new Error("not a Chatwoot agent or team id; to take the conversation from its agent, call unassign");
    const answer = await assignment(this.gateway, this.id, teamId !== undefined ? { team_id: teamId } : { assignee_id: agentId! });
    const done = outcome(answer);
    // Chatwoot answers an id it has no agent for by assigning nobody, with no error; before 4.17, a team's too. Returned and not thrown: it was sent.
    if (done.status !== "sent" || Number(answer?.id) === (agentId ?? teamId)) return done;
    const note = teamId !== undefined ? `Chatwoot has no team ${teamId}, so the conversation is now in no team` : `Chatwoot has no agent ${agentId}, so the conversation is now assigned to nobody`;
    return { ...done, status: "unassigned", note };
  }

  /** Take the conversation from the agent it is assigned to; its team stays. It is done at once, without asking the owner. */
  async unassign(): Promise<Outcome> {
    return outcome(await assignment(this.gateway, this.id, { assignee_id: 0 }));
  }

  /** Add an internal note to the conversation, which only agents see. The owner is asked every time: until they approve, nothing is sent and the answer is `sent: false`, `status: "pending"`. Calling again with the same words sends nothing and says where that request stands: `approved` means it was sent when they approved it, even long ago. */
  async addNote(text: string): Promise<MessageOutcome> {
    return post(this.gateway, this.id, text, true);
  }

  /** Reply to the customer, on the conversation's channel; once delivered it cannot be recalled. The owner is asked every time: until they approve, nothing is sent and the answer is `sent: false`, `status: "pending"`. Calling again with the same words sends nothing and says where that request stands: `approved` means it was sent when they approved it, even long ago. */
  async reply(text: string): Promise<MessageOutcome> {
    return post(this.gateway, this.id, text, false);
  }
}
