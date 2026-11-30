# Methods on the Chatwoot types

Find a support case with Virtual Cypher, then ask it. A method reads the case through the
company door it already has (its accountKey), so it costs one company's calls, never the desk.

## Why these methods

What support and account managers ask about one case is "what has actually been said" and "is
this the only thing this customer has open". The thread is a separate fetch keyed by the
conversation and its last activity; reading it and telling the customer's words from an agent's,
a private note and Chatwoot's own activity lines is detail every caller would otherwise redo.

**ChatwootConversation**

- `thread()` — the messages, oldest first, each saying who wrote it (customer, agent, activity,
  template) and whether it was a private note; activity lines and private notes can be left out.
- `otherCases()` — the same company's other cases, open first: whether this is one problem or one of
  several.

How long a case has been open is the business vocabulary's `SupportCase.age()`, which every
helpdesk's case inherits.

Not offered: anything that writes.

A method whose read did not complete throws rather than answer from a partial read. A case with no
accountKey cannot be re-read through its company, and its methods say so.
