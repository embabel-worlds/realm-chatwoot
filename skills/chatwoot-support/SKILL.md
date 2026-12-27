---
name: chatwoot-support
description: Answer support questions about one conversation or one company's cases — is the customer waiting on us and since when, is it escalated, how long has it run, how many open cases does the company have — by finding the Chatwoot conversation, then calling methods on it.
---

# Chatwoot support — find the case, then ask the case

## 1. Find it, exactly

```js
const q = async (cypher, params) => (await gateway.kg.query({ cypher, params })).rows;
// by conversation number
const [{ c }] = await q("MATCH (c:ChatwootConversation) WHERE c.id = $id RETURN c LIMIT 1", { id: 2361 });
// or one company's cases, by its domain (accountKey, e.g. 'acmecorp.com')
const cases = await q("MATCH (c:SupportCase) WHERE c.accountKey = $a RETURN c", { a: "acmecorp.com" });
```

A company's domain is its `accountKey`, matched exactly. If you only have a name, `view_run`
`ChatwootFindCompany` with `{ name }`: the company of exactly that name and its domain (`account`),
or a row whose `note` says nobody has the name. `ChatwootCompanyCases` takes the name directly and
lists its cases. Only add `similar: true` when asked for names like it; they come in
`similarCompany`. A name that differs by a legal suffix, a prefix or a code is a **different
company** with a different domain: never report its cases as the asked one's. No company named
exactly, or no cases for the exact domain, is the answer.

## 2. Call its methods

| Question | Call | Answer |
|---|---|---|
| "Is the customer waiting on us? since when?" | `await c.awaitingReply()` | `awaiting` (true/false), `waitingSince`, `hoursWaiting`, `unansweredCustomerMessages`, the last customer message and our last visible reply |
| "How many open cases does this company have?" | `await c.accountOpenCases()` | open / pending / escalated counts and the cases |
| "Is it escalated?" | read `c.status` and `c.priority` | escalated is open at urgent or high priority |
| "How long has it been open?" | read `c.openedOn` | the day it was opened; count from there |

To write, don't call `c.addNote()`, `c.reply()`, `c.assign()` or `c.unassign()`: Worlds refuses them for
now. Call the realm's operations, with the conversation's number as `conversation_id`:
`chatwootMessageCreate` with `content`, `message_type: "outgoing"` and `private` (`true` is a note only
agents see; `false` reaches the customer and cannot be recalled), or `chatwootConversationAssign` with
`assignee_id` or `team_id` (`assignee_id: 0` unassigns).

One script: find, then call. Caseload-wide questions (busiest companies, totals) are the realm's views.
