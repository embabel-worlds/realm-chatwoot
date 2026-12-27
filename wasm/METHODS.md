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

The four that write don't work yet: Worlds refuses them before anything is sent. Use the operations
`chatwootMessageCreate` and `chatwootConversationAssign` instead; the README says why.
