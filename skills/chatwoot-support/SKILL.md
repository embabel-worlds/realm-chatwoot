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
`ChatwootFindCompany` with `{ name }`: candidate company names and domains, no counts, the exact
match first, flagged `exactName`, then the nearest names. When an exact record exists, answer for it
alone. A name that differs by a legal suffix, a prefix or a code is a **different company** with a
different domain: never report its cases as the asked one's, or add them to its count; mention it in
a separate sentence. No company named exactly, or no cases for the exact domain, is the answer.

## 2. Call its methods

| Question | Call | Answer |
|---|---|---|
| "Is the customer waiting on us? since when?" | `await c.awaitingReply()` | `awaiting` (true/false), `waitingSince`, `hoursWaiting`, `unansweredCustomerMessages`, the last customer message and our last visible reply |
| "How many open cases does this company have?" | `await c.accountOpenCases()` | open / pending / escalated counts and the cases |
| "Is it escalated?" | `await c.isEscalated()` | open at urgent or high priority |
| "How long has it been open?" | `await c.age()` | `daysOpen`, `daysSinceUpdate`, `waitingOn` |

One script: find, then call. Caseload-wide questions (busiest companies, totals) are the realm's views.
