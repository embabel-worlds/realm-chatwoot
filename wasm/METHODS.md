# Methods on the Chatwoot types

Find a support case with Virtual Cypher, then ask it what support wants to know. A method reads
the case again through its company's door, keyed by its accountKey, so it costs one company's
calls and never reads the desk.

## Design: behaviour, not getters

**ChatwootConversation**:

- `awaitingReply()` says whether the customer is waiting on us and since when. The answer comes
  from Chatwoot's own `waitingSince`, which is "since when the customer has been waiting for a
  reply; 0 when they are not". The method adds what the thread shows: the customer's last message,
  our last reply that the customer saw, and how many customer messages have gone unanswered since
  that reply. No response-time expectation is declared anywhere, so the method reports how long the
  customer has waited and gives no breach verdict.
- `accountOpenCases()` gives the open and pending cases of the same company. It answers whether
  this is one problem or one of several, which is the account's open caseload, a concept the
  vocabulary and account-health both use.

Whether a case is escalated and how long it has been open are rules of the vocabulary's SupportCase, so
they are not repeated here: read `status`, `priority` and `openedOn`, or `escalated` in
`accountOpenCases()`.

Both are declared `@Reads()`: the host runs them with writes refused. A case with no accountKey
cannot be re-read through its company, and its methods say so. A method whose read did not complete
throws instead of answering from part of the data.

## Commands

`wasm/commands.ts` holds what the team can do to a conversation (`assign`, `unassign`, `addNote`,
`reply`) and `neighbors()`, which every type has. Each command calls one of the realm's write
operations. `neighbors()` only reads, and says so.

- `addNote` and `reply` ask the owner every time, because `chatwootMessageCreate` says
  `approval: always`. They return at once with `sent: false` and `status: "pending"`; nothing is sent
  until the owner approves. The same call made again says what became of it and never sends twice; if
  nobody answered in three days, it asks again.
- `assign` and `unassign` don't ask. `assign` takes an agent or a team, not both: given both, Chatwoot
  keeps only the agent. An agent id Chatwoot doesn't know leaves the conversation with nobody, and
  the answer then has `status: "unassigned"`. A team id it doesn't know changes nothing, and the call fails;
  before Chatwoot 4.17 it leaves the conversation in no team, which is `unassigned` too.
- Assigning a team also takes the conversation from an agent who isn't in that team, and a team that assigns
  automatically may give it to one of its own. Assigning an agent leaves the team as it was.

The README lists every `status` and what it means.
