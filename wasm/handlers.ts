/*
 * Chatwoot's cases as objects that answer for themselves.
 *
 *   MATCH (:ChatwootDesk {status:'open'})-[:HAS_CASE]->(c:ChatwootConversation) WHERE c.priority = 'urgent' RETURN c
 *   c.awaitingReply()  c.accountOpenCases()
 *
 * A method reads this realm's own types through `this.gateway.realm.query`, going back to the case
 * through its company's door (ChatwootCompanyCases, keyed by the case's accountKey), so it costs
 * one company's calls and never reads the desk. The methods that only read say so with `@Reads()`:
 * the host runs them with writes refused.
 */
import { Reads } from "@embabel/realm-types";
import { ChatwootConversationCommands } from "./commands.ts";
import { CAP, num, read, text, uncapped } from "./read.ts";

const COMPANY = "MATCH (company:ChatwootCompanyCases {accountKey: $account})-[:HAS_CASE]->(c:ChatwootConversation)";

/* The case's company and its number, without which it cannot be read again through its company. */
function located(self: { id?: unknown; accountKey?: unknown }): { account: string; id: number } {
  const id = Number(self.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error("not a Chatwoot conversation: the object has no id; find one with a query first");
  const account = text(self.accountKey);
  if (!account) throw new Error(`conversation ${id} has no accountKey, so it cannot be read through its company; read it in the query that found it`);
  return { account: account.toLowerCase(), id };
}

const iso = (epoch: number | null) => (epoch === null || epoch <= 0 ? null : new Date(epoch * 1000).toISOString());

/**
 * One Chatwoot conversation, a SupportCase. Find one company's with
 * `MATCH (:ChatwootCompanyCases {accountKey:'acme.com'})-[:HAS_CASE]->(c:ChatwootConversation) RETURN c`.
 */
export class ChatwootConversation extends ChatwootConversationCommands {
  declare id: number;
  declare accountKey: string;

  /**
   * Whether the customer is waiting on us for a reply, and since when, by Chatwoot's own
   * waitingSince ("since when the customer has been waiting for a reply; 0 when they are not"),
   * read afresh, with hoursWaiting to now. Beside it, what the thread shows: the customer's last
   * message, our last reply the customer could see (private notes and Chatwoot's activity lines
   * are not replies), and how many customer messages have come since that reply. No response-time
   * expectation is declared, so no breach is judged.
   */
  @Reads()
  async awaitingReply() {
    const { account, id } = located(this);
    const rows = await read(this.gateway, `conversation ${id}'s thread`,
      `${COMPANY} WHERE c.id = $id
       OPTIONAL MATCH (c:ChatwootConversation)-[:HAS_MESSAGE]->(m:ChatwootMessage)
       RETURN c.status AS status, c.waitingSince AS waitingSince, m.id AS messageId, m.messageType AS messageType,
              m.internal AS internal, m.sentAt AS sentAt, m.body AS body
       ORDER BY messageId LIMIT ${CAP}`, { account, id });
    const thread = uncapped(rows, `conversation ${id}'s thread`);
    if (thread.length === 0) throw new Error(`conversation ${id} is not among ${account}'s cases`);
    const waitingSince = num(thread[0].waitingSince);
    const messages = thread.filter((r) => num(r.messageId) !== null).map((r) => ({
      id: num(r.messageId), type: num(r.messageType), internal: r.internal === true || r.internal === "true", sentAt: num(r.sentAt), body: text(r.body),
    }));
    const fromCustomer = messages.filter((m) => m.type === 0);
    const replies = messages.filter((m) => m.type === 1 && !m.internal);
    const lastReply = replies[replies.length - 1] ?? null;
    const lastCustomer = fromCustomer[fromCustomer.length - 1] ?? null;
    const waiting = waitingSince !== null && waitingSince > 0;
    return {
      awaiting: waiting,
      status: text(thread[0].status),
      waitingSince: iso(waitingSince),
      hoursWaiting: waiting ? Math.max(0, Math.floor((Date.now() / 1000 - (waitingSince as number)) / 3600)) : 0,
      lastCustomerMessage: lastCustomer && { at: iso(lastCustomer.sentAt), body: lastCustomer.body },
      lastReply: lastReply && { at: iso(lastReply.sentAt), body: lastReply.body },
      unansweredCustomerMessages: fromCustomer.filter((m) => lastReply === null || (m.id ?? 0) > (lastReply.id ?? 0)).length,
    };
  }

  /**
   * The open caseload of this case's account: the same company's cases that are open (waiting on
   * us) or pending (waiting on the customer), this one included and marked, open first, then
   * newest opened. With counts of open, pending and escalated (open at urgent or high priority,
   * the vocabulary's escalation rule). Whether this is one problem or one of several.
   */
  @Reads()
  async accountOpenCases() {
    const { account, id } = located(this);
    const rows = await read(this.gateway, `${account}'s cases`,
      `${COMPANY} WHERE c.status IN ['open', 'pending']
       RETURN c.id AS id, c.subject AS subject, c.status AS status, c.priority AS priority, c.kind AS kind,
              c.requesterName AS requesterName, c.openedOn AS openedOn, c.updatedOn AS updatedOn, c.replyCount AS replyCount
       LIMIT ${CAP}`, { account });
    const cases = uncapped(rows, `${account}'s cases`).map((r) => ({
      id: num(r.id),
      thisCase: num(r.id) === id,
      subject: text(r.subject),
      status: text(r.status),
      priority: text(r.priority),
      kind: text(r.kind),
      requesterName: text(r.requesterName),
      openedOn: text(r.openedOn),
      updatedOn: text(r.updatedOn),
      replyCount: num(r.replyCount),
    })).sort((a, b) => (a.status === b.status ? 0 : a.status === "open" ? -1 : 1) || (b.openedOn ?? "").localeCompare(a.openedOn ?? "") || (b.id ?? 0) - (a.id ?? 0));
    const open = cases.filter((c) => c.status === "open");
    return {
      account,
      open: open.length,
      pending: cases.length - open.length,
      escalated: open.filter((c) => c.priority === "urgent" || c.priority === "high").length,
      cases,
    };
  }
}
