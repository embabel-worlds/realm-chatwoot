---
name: chatwoot-support
description: Answer support questions about one conversation or one company's cases — is the customer waiting on us and since when, is it escalated, how long has it run, how many open cases does the company have — by finding the Chatwoot conversation, then calling methods on it. Also to leave a note on it, reply to the customer or assign it.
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

## 3. Write to it

| To | Call | Asks the owner? |
|---|---|---|
| leave a note only agents see | `await c.addNote("…")` | every time |
| answer the customer (cannot be recalled) | `await c.reply("…")` | every time |
| give it to an agent or a team | `await c.assign({ agentId })` or `await c.assign({ teamId })` | no |
| take it from its agent | `await c.unassign()` | no |

`agentId` and `teamId` are Chatwoot's numbers, and nothing here finds one from a name: ask for it, never guess.
A wrong `agentId` takes the case from whoever has it, and the answer says `status: "unassigned"`.

Read `sent` in the answer. `sent: false` with `status: "pending"` means the owner has been asked and
**nothing has gone out**: say it is waiting for their approval, never that it was sent. Don't rephrase it
and call again: that asks a second time, and both could be sent. The same call with the same words is safe: it says
`approved` (sent once, when they approved it, which may be long ago; this call sent nothing), `rejected` (not sent;
`note` says why) or `unknown` (look in Chatwoot). To send the same words again on purpose, change them a little.

An answer with `requested` instead of `sent` means the call itself is held for the owner, assigning included,
and this call did nothing. `pending`: it waits. `approved`: it was done when they approved it, not now, so if you
wanted it done again, say it wasn't. `unknown`, for a note or a reply: the message may still wait for the owner.

One script: find, then call. Caseload-wide questions (busiest companies, totals) are the realm's views.
