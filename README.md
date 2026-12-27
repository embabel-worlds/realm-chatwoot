# realm-chatwoot

Chatwoot, spoken to through its own application API, as an Embabel realm — and as the
**support** slot of the business vocabulary. A conversation here *is* a `SupportCase`; a message
*is* a `SupportMessage`. The node carries both labels:

```cypher
MATCH (d:ChatwootDesk {status:'open'})-[:HAS_CASE]->(c:SupportCase)
WHERE c.priority IN ['urgent', 'high']
RETURN c.accountKey, c.subject, c.requesterName, c.replyCount
```

Nothing in that query names Chatwoot except the door, and a view written this way keeps
working when the helpdesk behind `SupportCase` is a different product. Nothing is mirrored:
every traversal reads Chatwoot at query time, so a conversation resolved in Chatwoot's own UI
is gone from the open cases on the next ask. People keep working in Chatwoot; this realm is
how the rest of the business finds out what they know.

## What's inside

- `apis/` — seven operations of Chatwoot's application API, vendored and curated, each with
  what was found by calling it or reading its source: the filter endpoint takes a status and a
  window on a date attribute, and its `values` is **not** an IN-list; `q` searches message text and then ignores `status`; a thread asked for
  without `after`/`before` is only its latest 20 messages. The four the producers read with are the API
  `chatwoot` (`apis.yml`, `chatwoot.json`). The two that write are the API `chatwootcases`
  (`chatwoot-writes.json`, declared in `realm.ts`), because a method may only call an API that `realm.ts`
  declares and that isn't named after the realm. It also has `chatwootConversationShow`, which reads one
  conversation, because Worlds takes no API that only writes. The two writes:
  - `chatwootConversationAssign` puts a conversation in an agent's or a team's queue
    (`assignee_id: 0` unassigns).
  - `chatwootMessageCreate` adds a message. `private: true` makes an internal note, `private: false`
    delivers it to the customer on the conversation's channel, after which it cannot be recalled. Always
    give it: Chatwoot takes a message without it as a reply. The methods below do.

  Each declares `x-embabel-effect`: what it changes, whether it can be undone, and which
  arguments identify a repeat. `chatwootMessageCreate` says `approval: always`: the owner is asked before
  every message, a private note included, whoever sends it and whatever they may do otherwise. Assigning
  doesn't ask. This holds whether the operation is called directly or by a method. Called directly, they are
  `chatwootcases_chatwootMessageCreate` and `chatwootcases_chatwootConversationAssign`. Unassigning that
  way is reported as an error although it was done, because Chatwoot answers it with `null`; `unassign()` says it was done.

  **Updating from before 0.5.0:** their names began with `chatwoot_`. A routine that calls an old name fails. An
  agent's authority that names one no longer covers the operation, and its default applies instead: an agent
  that was to ask before `chatwoot_chatwootConversationAssign`, or never to call it, may now assign at once if its
  default is `act`. The methods are verbs of their own, so name all three:
  `chatwootcases_chatwootConversationAssign`, `chatwootconversation_ChatwootConversation_assign` and
  `chatwootconversation_ChatwootConversation_unassign`. An agent whose `reach` lists `chatwoot` needs
  `chatwootcases` too, and `chatwootconversation` for the methods.
- `types/` — three doors onto a case, `ChatwootDesk` (pinned by status, default `all`),
  `ChatwootCompanyCases` (one company, by domain) and `ChatwootTextSearch` (the cases whose
  threads contain some words); `ChatwootCompanySearch` and `ChatwootEmailSearch` (the desk's
  contacts by the company they gave or by email, which is how a name becomes a domain);
  `ChatwootConversation` (`parents: [SupportCase]`), `ChatwootMessage` (`parents: [SupportMessage]`)
  and `ChatwootContact`.
- `producers/` — the desk by status, one company's cases by domain, the cases Chatwoot's search
  finds for some text, a conversation's thread, and contacts by company name or by email.
- `views/` — `ChatwootOpenCases` (filterable by priority), `ChatwootCompanyCases` (one company's cases
  from its name), `ChatwootCasesForCompany` (from its domain), `ChatwootFindCompany` (is there a company
  of this name, and its domain), `ChatwootCasesMentioning`, `ChatwootOpenCasesByAccount`,
  `ChatwootCaseCounts`, `ChatwootCaseCountsAtPriority`, `ChatwootCompanies` (cases per company,
  optionally over a window of the day each was opened). All prefixed: view names resolve globally across
  realms.
- `realm.ts` — says that the classes in `wasm/` are this realm's types, declares the API they write with, and
  carries the realm's name, version and description, which must match `realm.yml`. Everything else stays in the folders above.
- `wasm/` — the methods on a conversation, in TypeScript. Worlds builds them to WebAssembly when the
  realm is installed, so no built file is kept here. `wasm/METHODS.md` says what each answers and why.
- `skills/chatwoot-support/` — tells an agent how to find one case exactly, and which method answers
  which question.
- `tests/*.test.ts`, `tests/methods/` — unit tests of the methods and of the declarations around them:
  `npm test`. They need no Chatwoot.
- `tests/accuracy.py` — every view against Chatwoot's plain listings: exactly the right rows, and that a
  caller is told what was left out. `tests/accuracy-questions.py` writes questions in plain words with
  their answers computed from Chatwoot, for a model to be measured on.
- `tests/verify.sh` — ground truth from Chatwoot itself, then the traversal by the
  vocabulary's labels, then the views, then what they COST: one company without the desk door,
  a thread read whole, words found by Chatwoot's search. Exact equality, one command.
- `tests/verify-writes.sh` — each write verb through the appliance, against a scratch contact and
  conversation it deletes afterwards. A seeded conversation is never touched: Chatwoot cannot
  backdate, so a note would move its last activity to now. It approves its own note, so sign in as the
  owner. It stops before writing through the appliance if that writes to another Chatwoot than the one
  the script is given. `verify.sh` runs it with `VERIFY_WRITES=1`.
- `stack/` — a disposable Chatwoot in Docker with its first boot automated.
- `seed/load_book.py` — loads the support part of a product-neutral book.

## What a name is told

A company is asked for by its whole name. Capitals, spaces and punctuation are typing and do not matter;
any other word does, a legal suffix included: 'Acme AB' is not 'Acme'.

| Asked for | `ChatwootCompanyCases` and `ChatwootFindCompany` answer |
|---|---|
| a name one company has | that company alone, with the name asked (`askedFor`) and its own (`company`) on every row; the finder adds that the name with any other word is another company |
| a name a company has, with no such case | one row, `cases` 0: `"<name>" is on the support desk and has no open cases.` |
| a name nobody has | one row, `cases` 0: `NO COMPANY NAMED "<name>" on the support desk: it has no support cases. Do not answer with another company, however similar its name.` It says how to look for similar names, not whether there are any |
| the same, with the finder's `similar: true` | that row, then similar names in their own column, `similarCompany`, with no domain |

A row with `cases` 0 carries a null `caseId`: count `cases`, not rows. The row says so in words because
"no rows" is ambiguous, and because the host marks it `FETCHED_NOT_MATCHED` when the search read similar
names on the way. Cypher cannot tell a search that failed from one that found nobody; the host marks such
a result partial, and the row says to ask again when it is.

Every view that lists up to `limit` rows says how many there are altogether, in a column.

## What a question costs

Chatwoot lists conversations 25 to a page and throttles each client IP (Rack::Attack, 3,000
requests a minute unless the server says otherwise), so the door a question goes through is most
of what it costs:

| Question | Door | Calls |
|---|---|---|
| counts by status (`ChatwootCaseCounts`; one priority: `ChatwootCaseCountsAtPriority`) | `ChatwootDesk`, one count per Chatwoot status | 4 |
| everything open, busiest companies | `ChatwootDesk` | one per 25 cases in that status (a count alone: one) |
| cases opened, updated or closed after or before a day — `WHERE c.openedOn > '2026-09-01'` | `ChatwootDesk`, the window sent to Chatwoot | one per 25 cases in the window, a count too |
| one company's cases — `WHERE c.accountKey = 'acme.com'` | `ChatwootCompanyCases`, taken by the engine itself | one per 25 of that company's cases (a count alone: one) |
| one company's cases from its name — `ChatwootCompanyCases` | `ChatwootCompanySearch`, then `ChatwootCompanyCases` | two; one when nobody has the name |
| a company's domain from its name — `ChatwootFindCompany` | `ChatwootCompanySearch`, `ChatwootEmailSearch` | two; `similar: true` adds one per 15 contacts for each word of the name |
| which cases say some words | `ChatwootTextSearch` | one per 25 cases found, then one thread read per case found |
| a case's thread | `HAS_MESSAGE` | one per case, cached until something is said in it |

A query that pins a case's `accountKey` — inline, by `WHERE`, or with an `IN` list — goes through
the company door without naming it, because the join declares `materializedKeyField: accountKey`.
On the company door a status of `open` or `resolved` and a priority are sent to Chatwoot too;
`pending` is not, so it is kept from that company's cases in the graph. On the desk door a
bare business day under `>`, `>=`, `<` or `<=` (`c.openedOn >= '2026-09-01'`, also `updatedOn` and
`closedOn`) is sent, so a dated question reads only its window, and so are a status of `open` or
`resolved` and a priority on the case.
Anything else a case carries (requester, kind, the row clocks) is applied in the graph after the
door it went through, so a question about one company should say the company.

What is NOT pushed, and why:

- **A business-day bound with a time of day** (`c.openedOn >= '2026-09-01T12:00:00Z'`). Chatwoot
  compares by the day, strictly; a bare day under `>=` or `<=` is sent moved by a day
  (`granularity: day`), but part of a day cannot be said, so it stays in the graph.
- **`createdAt` and `lastActivityAt`.** Chatwoot filters them by the day and the graph holds epoch
  seconds, so no bound in the graph's terms names the day Chatwoot compares. Use the business days.

- **Words in a thread through `(c)-[:HAS_MESSAGE]->(m) WHERE m.body CONTAINS …`**: a filter on
  the message cannot narrow which conversations are read, so that shape reads one thread per case.
  Start from `ChatwootTextSearch` (or the `ChatwootCasesMentioning` view) and only the threads
  Chatwoot found are read.
- **The requester's email or company name**: Chatwoot's conversation filter cannot test the
  contact. `accountKey` is the company key; `ChatwootCompanyCases` goes from a name to it through the
  contacts.

Chatwoot's `/search/messages` is not used for text: it looks back three months only, and with
full-text search switched on it matches whole words, so it would find fewer cases than contain the
words. The list endpoint's `q` matches text anywhere in a customer or agent message, all of history.

## Working on a conversation you found

`ChatwootConversation` carries methods, written in TypeScript in `wasm/`, so a conversation found by a
query is worked on where it is found:

| Method | Does |
|---|---|
| `awaitingReply()` | says whether the customer is waiting on us and since when, with the last words from each side |
| `accountOpenCases()` | lists the open and pending cases of the same company, and counts them |
| `assign({agentId})` or `assign({teamId})` | puts it in an agent's or a team's queue, at once |
| `unassign()` | takes it from its agent, at once; its team stays |
| `addNote(text)` | an internal note only agents see; asks the owner first |
| `reply(text)` | a reply delivered to the customer, which cannot be recalled; asks the owner first |

Writing for the team and writing to the customer are separate methods, not a flag, so a reply is
never sent by accident. Read with `gateway.cypher.query`, bind a row with `state.set`, then call
the method on `state.get(...)`. To change one: edit `wasm/`, run `npm run typecheck` and `npm test`,
then refresh the realm (`realm_refresh`), which builds it again.

The first two only read, and are declared `@Reads()`, so Worlds runs them with writes refused.

The other four return what became of the command: `{ sent, status, request, note }`, and for a message
`messageId` too.

| When | `sent` | `status` | |
|---|---|---|---|
| it went out now | true | `sent` | every assignment; a message never does |
| Chatwoot has no such agent | true | `unassigned` | the conversation is now with nobody (before Chatwoot 4.17 an unknown team does this too: it is then in no team) |
| the owner has been asked | false | `pending` | nothing was sent; `request` is the id in Approvals |
| they said yes, now or long ago | true | `approved` | it was sent at that moment, once, and not by this call; `messageId` is Chatwoot's |
| they said no | false | `rejected` | nothing was sent; `note` carries their reason |
| Chatwoot gave no good answer after the yes | false | `unknown` | it may have been sent: look in Chatwoot |

When Chatwoot refuses an assignment (a team it doesn't know) or gives no good answer to it, the call fails, and
the error doesn't say which: look in Chatwoot.

A call doesn't wait for the owner: it returns `pending`. To see what they answered, open the request, or
make the same call again: with the same words on the same conversation it asks nobody and sends nothing, and
returns where that request stands. Only a request nobody answered in three days, or one that could not be
sent, is asked afresh. So a method never sends the same words to a conversation twice, even months
apart: to send them again on purpose, or after a no, change the words. An approved message is sent as it was asked for, even if the conversation has been
answered or resolved since.

Someone messaging the owner's assistant, or an agent with no authority to act, has any of the four held for
the owner first, and then sees that request (`requested`, `status`) instead. There `approved` means the call was
made when the owner said yes, not now: such an agent that assigns a conversation to someone it was assigned to
before gets the earlier `approved` back, and nothing is assigned. For a message the owner is then
asked twice: to make the call, and to send the message, which they see in full. The first request then
reads as unknown, because the call it allowed ended with the message still waiting; the second says what happened.

## Setup

1. **realm-business-vocabulary installed first.** It declares `SupportCase` and
   `SupportMessage`. The realm `requires` it, so installing this realm brings it in.
2. A Chatwoot and a user's access token (Profile settings → Access Token). For a demo,
   `stack/` brings one up and mints the token.
3. `CHATWOOT_API_TOKEN` in the appliance's environment (`secrets.env` beside the compose file
   on the Docker appliance).
4. The server URL is the one install-specific fact, and it holds two things: where Chatwoot is **as the
   appliance reaches it**, and the **account id**. It is in `apis/chatwoot.json` and in
   `apis/chatwoot-writes.json`: change both, or the realm writes to another Chatwoot than it reads.
5. Install by reference from the appliance's realms mount, then `realm_refresh` after edits.

## The custom attributes this realm reads

Chatwoot is an inbox: a conversation has no subject, no company, and only the time its row was
created. A desk that wants those records them as conversation custom attributes — which is
what Chatwoot provides them for — and this realm reads these:

| Attribute | Becomes | |
|---|---|---|
| `account_key` | `accountKey` | the requester's company domain; the cross-product join key |
| `subject` | `subject` | |
| `kind` | `kind` | bug, feature-request, question, … |
| `opened_on`, `updated_on`, `closed_on` | `openedOn`, `updatedOn`, `closedOn` | the business dates, not the row's |
| `reply_count` | `replyCount` | |
| `case_id` | `caseRef` | the desk's own reference, where it keeps one |

`seed/load_book.py` writes exactly these, and DEFINES them (Settings → Custom Attributes). The
definition matters for `account_key`: Chatwoot's filter silently drops a clause on an attribute
the desk has not defined and answers with every conversation. On such a desk a query that pins
`c.accountKey` is still right (the graph keeps only that company's cases) and merely slow, but
`(a:CustomerAccount)-[:HAS_CASE]->(c)` asked per account links every case to the account: define
the attribute. A real desk that does not keep the attributes gets those properties empty,
and everything Chatwoot holds natively — status, priority, requester, labels, the thread —
regardless.

## Where Chatwoot's shape differs from the vocabulary

A producer's `project` renames a source field and its `compute:` derives one, so the gaps
between Chatwoot and the vocabulary's contract are closed here, once, rather than by every
reader:

| The contract asks for | How this realm gives it |
|---|---|
| `sourceUrl` | built from `id`: `<chatwoot>/app/accounts/<account>/conversations/<id>` (the demo stack's host, as realm-odoo's links are) |
| `status`: open, pending, resolved | Chatwoot's word, with `snoozed` folded into `pending`. The desk door still takes Chatwoot's own words |
| `SupportMessage.fromCustomer` | `messageType = 0`; `messageType` stays beside it (1 agent, 2 Chatwoot's own activity line) |
| `SupportMessage.sentOn` | the day of `sentAt` |
| `tags` | Chatwoot's `labels`, under the vocabulary's name |

## The account join, and why it cannot be exercised yet

`ChatwootConversation` declares the vocabulary's own edge from the vocabulary's own anchor:

```yaml
- { anchorLabel: CustomerAccount, relationship: HAS_CASE, keyField: accountKey, … }
```

so **any** CRM realm whose accounts carry an `accountKey` reaches this desk's cases, and this
realm has never heard of that CRM. It is declared and it validates. It has not been seen to
work, because no CRM realm can produce an `accountKey` yet: Odoo holds a website URL, turning
`https://www.acmecorp.com` into `acmecorp.com` is a computation, and see the section above.

## Things found the hard way

- Chatwoot's **contact filter leaves `%` a wildcard** (it is an ILIKE that does not escape it), so
  `a%c%m%e%` finds 'Acme' however it is spaced or punctuated. `ChatwootCompanyCases` and
  `ChatwootFindCompany` search with it and keep the exact name in the graph. A Chatwoot that began to
  escape it would answer "no company" for every name: `tests/accuracy.py` is what would say so.
- A **RETURN expression is printed back to the caller** (`columnSources`). A `CASE` holding the words "no
  company of that name" put them in every answer, so the words are built inside the row.
- **Several searches keyed by computed variables in one query are refused** (`PARTIAL_RESULT: the key … is
  computed from`), where one is not. The finder runs its name searches as one `UNWIND` over terms.
- A **path parameter needs string mode** (`keyTemplate: "{key}"` with `"{keys}"` in `args`).
  List mode asked Chatwoot for conversation `[182]`.
- The host reads producer YAML **without resolving anchors**, so the two conversation
  producers carry the same `project` written out twice. Keep them identical.
- Chatwoot's **default conversation order moves while you page** (it is by last activity).
  `sort_by=created_at_asc` does not, but only the list takes it, and the list takes no date. The
  desk door reads the filter, which is always in last-activity order: a case touched during the few
  seconds of a walk can be missed, and the door's note says so. The text door still reads the list
  in creation order.
- A **thread asked for with no arguments is its latest 20 messages**, silently. The realm asks
  for `after=0&before=2147483648`, the whole thread oldest first up to 1,000.
- A **thread is cached for a day, keyed on the conversation AND its last activity.** Chatwoot moves
  `last_activity_at` on every message it records, so a thread with something new in it is a new
  key and is read again; one that has not moved — every resolved case — is read once.
- **A count over a pushed filter needs a host with embabel/me#4236.** The desk door sends a status,
  a priority and a window on the business days to Chatwoot, and the count is the filter's own total.
  An older host counted a pushed status as 1 and read every page of a window. The realm cannot say
  so in `requires`, which names realms, not hosts, so check the host before trusting such a count.
- With **`q`, Chatwoot ignores `status`** and its `all_count` is not the total; the text door sends
  no status and pages until a short page.
