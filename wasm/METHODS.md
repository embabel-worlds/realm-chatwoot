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
- `isEscalated()` and `age()` come from the vocabulary's SupportCase, and every helpdesk's case
  inherits them.

Writes are left out. A case with no accountKey cannot be re-read through its company, and its
methods say so. A method whose read did not complete throws instead of answering from part of the
data.

## Carried over unchanged

The realm's compiled bundle (src/api/, dist/) already gives its types commands, and `neighbors()` on
every type. A realm.ts realm builds its types from wasm/handlers.ts instead of that bundle, so
`wasm/commands.ts` carries the same commands over: same names, arguments and doc comments, calling
the same write operations. With it, these types keep every method they had and gain the ones above.
None of these commands is called while the methods are verified.
