#!/usr/bin/env python3
"""Every view of realm-chatwoot against Chatwoot itself: does it say what is true, and what it leaves out?

The expected rows are computed here from Chatwoot's plain listings (conversations, contacts, threads),
which no view reads, and from what each view's DESCRIPTION promises. Exits nonzero on any difference.
verify.sh checks figures and their cost; this checks what a caller is TOLD: that a list cut at its limit
says so, that a company nobody has heard of is answered "none" in words, and that a similarly named
company never stands in for it.

  CHATWOOT=http://127.0.0.1:3100 CHATWOOT_ACCOUNT_ID=1 CHATWOOT_API_TOKEN=... \\
  APPLIANCE=http://127.0.0.1:11043 AUTH=user:pass python3 tests/accuracy.py [only-these-sections ...]

TRUTH=<file> keeps what was read from Chatwoot and reads it back while it is younger than an hour.
It only reads, one request at a time. Names are picked from the desk by search, never written here.
"""
import base64, collections, json, os, re, sys, time, urllib.error, urllib.request

CW = os.environ.get("CHATWOOT", "http://127.0.0.1:3100") + "/api/v1/accounts/" + os.environ.get("CHATWOOT_ACCOUNT_ID", "1")
APP = os.environ.get("APPLIANCE", "http://127.0.0.1:11043") + "/api/v1"
AUTH = "Basic " + base64.b64encode(os.environ["AUTH"].encode()).decode()
ONLY = set(sys.argv[1:])
SUFFIXES = ("AB", "Ltd", "Inc", "GmbH", "Pty", "SA", "Group", "Holdings")
checks = failures = 0
cost = collections.defaultdict(lambda: [0, 0, 0])


def check(what, want, got):
    global checks, failures
    checks += 1
    if want == got:
        return
    failures += 1
    short = lambda v: (lambda s: s if len(s) < 260 else s[:260] + "…")(json.dumps(v, ensure_ascii=False, default=str))
    print(f"  FAIL {what}\n         want {short(want)}\n         got  {short(got)}")


def section(name):
    if ONLY and name not in ONLY:
        return False
    print(f"== {name} ==")
    return True


# ---- Chatwoot, through its plain listings ----

def cw(path):
    req = urllib.request.Request(CW + path, headers={"api_access_token": os.environ["CHATWOOT_API_TOKEN"]})
    return json.load(urllib.request.urlopen(req))


def pages(path, inner):
    out, page = [], 1
    while True:
        got = inner(cw(f"{path}&page={page}"))
        if not got:
            return out
        out, page = out + got, page + 1


def read_truth():
    cases = [{
        "id": c["id"], "status": "pending" if c["status"] == "snoozed" else c["status"], "priority": c["priority"],
        "account": c["custom_attributes"].get("account_key"), "subject": c["custom_attributes"].get("subject"),
        "company": (c["meta"]["sender"].get("additional_attributes") or {}).get("company_name"),
        "opened": c["custom_attributes"].get("opened_on"), "replies": c["custom_attributes"].get("reply_count") or 0,
    } for c in pages("/conversations?status=all&assignee_type=all&sort_by=created_at_asc", lambda d: d["data"]["payload"])]
    contacts = sorted({((k.get("additional_attributes") or {}).get("company_name"), k["email"].split("@")[1].lower())
                       for k in pages("/contacts?sort=id", lambda d: d["payload"]) if k.get("email")}, key=str)
    said = [[c["id"], m["id"], m["created_at"], m["content"]] for c in cases
            for m in cw(f"/conversations/{c['id']}/messages?after=0&before=2147483648")["payload"]
            if m["message_type"] in (0, 1) and m.get("content")]
    return {"cases": cases, "contacts": contacts, "said": said}


def truth():
    path = os.environ.get("TRUTH")
    if path and os.path.exists(path) and time.time() - os.path.getmtime(path) < 3600:
        return json.load(open(path))
    got = read_truth()
    if path:
        json.dump(got, open(path, "w"))
    return json.loads(json.dumps(got))


# ---- the realm ----

def view(called, /, **args):
    """The view's rows, as a caller gets them. A refusal is {"refused": why} and no rows."""
    req = urllib.request.Request(f"{APP}/views/{called}/invoke", data=json.dumps({"args": args}).encode(), method="POST",
                                 headers={"Authorization": AUTH, "Content-Type": "application/json"})
    try:
        got = json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as e:
        return {"refused": e.read().decode()[:400], "rows": []}
    if got.get("error") or not isinstance(got.get("data"), list):
        return {"refused": str(got.get("error") or got)[:400], "rows": []}
    m = got.get("metrics") or {}
    cost[called][0] += 1; cost[called][1] += m.get("externalCalls") or 0; cost[called][2] += m.get("durationMs") or 0
    doubt = [got[k] for k in ("reason", "incomplete") if got.get(k)]
    if doubt:
        print(f"  note {called} {args}: {doubt}")
    return {"rows": got["data"], "text": json.dumps(got, ensure_ascii=False), "doubt": doubt}


def col(rows, *names):
    return [r.get(names[0]) if len(names) == 1 else [r.get(n) for n in names] for r in rows]


T = truth()
CASES, CONTACTS, SAID = T["cases"], [tuple(c) for c in T["contacts"]], T["said"]
BY_ID = {c["id"]: c for c in CASES}
NAMES = {}
for company, domain in CONTACTS:
    NAMES.setdefault(company, set()).add(domain)
letters = lambda s: "".join(ch for ch in (s or "").lower() if ch.isalnum())
KEYS = {letters(n) for n in NAMES}
PRIORITY = {"urgent": 0, "high": 1, "medium": 2, "low": 3}
STATUS = {"open": 0, "pending": 1, "resolved": 2}
OPEN = sorted((c for c in CASES if c["status"] == "open"), key=lambda c: (PRIORITY.get(c["priority"], 4), -c["replies"], c["id"]))
spread = lambda xs, n: xs[:: max(1, len(xs) // n)][:n]


def cases_of(name, status=""):
    got = [c for c in CASES if c["account"] in NAMES.get(name, ()) and status in ("", c["status"])]
    return sorted(got, key=lambda c: (c["company"], c["account"], STATUS[c["status"]],
                                      [-ord(x) for x in c["opened"] or ""], -c["id"]))


# Companies to ask about, found on the desk: the name shapes that were answered with the wrong company.
longer = collections.defaultdict(list)          # a name -> the names that begin with it and go on
for n in sorted(filter(None, NAMES)):
    for m in (n.rsplit(" ", 1)[0], " ".join(n.split(" ")[:2])):
        if m != n and n not in longer[m]:
            longer[m].append(n)
EXACT_WITH_NEAR = spread([n for n in sorted(longer) if n in NAMES], 12)
EXACT_ALONE = spread([n for n in sorted(filter(None, NAMES)) if n not in longer and n.rsplit(" ", 1)[0] not in NAMES], 12)
MANY_CASES = [n for n, _ in collections.Counter(c["company"] for c in CASES).most_common(6)]
NONE_ONE_NEAR = spread([n for n in sorted(longer) if letters(n) not in KEYS and len(longer[n]) == 1 and " " in n], 12)
NONE_MANY_NEAR = spread([n for n in sorted(longer) if letters(n) not in KEYS and len(longer[n]) > 1 and " " in n], 12)
NONE_SHORTER_NEAR = [m for n in EXACT_WITH_NEAR for m in [next(f"{n} {s}" for s in SUFFIXES if letters(f"{n} {s}") not in KEYS)]]
NONE_AT_ALL = ["Zzyzx Quuxworks", "Nobody Has This Name 4711"]
MISSING = NONE_ONE_NEAR + NONE_MANY_NEAR + NONE_SHORTER_NEAR + NONE_AT_ALL


def retyped(name):
    return [name.lower(), name.upper(), name.replace(" ", "  "), name.replace(" ", "-"), f" {name}. "]


def says_none(what, got, asked):
    """The caller is told, in words, that nobody has the name, and gets no other company's name or domain as an answer."""
    rows = got["rows"]
    first = rows[0] if rows else {}
    check(f"{what}: says no company has the name", True,
          bool(first) and "NO COMPANY NAMED" in (first.get("note") or "") and asked in first["note"])
    check(f"{what}: says how to look for similar names, and not that there are any", True,
          "similar: true" in (first.get("note") or "") or "ask the person about" in (first.get("note") or ""))
    check(f"{what}: echoes what was asked", asked, first.get("askedFor"))
    check(f"{what}: gives no company, domain or case", [], [v for r in rows for v in (r.get("company"), r.get("account"), r.get("caseId")) if v])
    check(f"{what}: no other company's domain anywhere in the answer", [],
          sorted({d for _, d in CONTACTS if f'"{d}"' in got.get("text", "") or f"({d})" in got.get("text", "")}))


print(f"Chatwoot: {len(CASES)} cases ({len(OPEN)} open), {len(NAMES)} company names, {len(SAID)} messages")
print(f"names asked: {len(EXACT_WITH_NEAR)} exact with near names, {len(EXACT_ALONE)} exact alone, {len(MANY_CASES)} with most cases; missing: "
      f"{len(NONE_ONE_NEAR)} with one near name, {len(NONE_MANY_NEAR)} with several, {len(NONE_SHORTER_NEAR)} longer than a real one, {len(NONE_AT_ALL)} with none")

if section("ChatwootCompanyCases"):
    for name in EXACT_WITH_NEAR + EXACT_ALONE + MANY_CASES:
        for status in ("", "open", "resolved", "pending") if name in MANY_CASES else ("", "open"):
            want, rows = cases_of(name, status), view("ChatwootCompanyCases", company=name, status=status)["rows"]
            what = f"{name!r} {status or 'every status'}"
            check(f"{what}: exactly its cases, in order", [c["id"] for c in want], [i for i in col(rows, "caseId") if i])
            check(f"{what}: the count, the name asked and the company on every row", [[len(want), name, name]] * max(1, len(want)),
                  col(rows, "cases", "askedFor", "company"))
            if not want:
                check(f"{what}: a company with none says so", True, "has no" in str(rows[0].get("note")) if rows else False)
    for name in spread(EXACT_WITH_NEAR + EXACT_ALONE, 6):
        for typed in retyped(name):
            check(f"{typed!r} is {name!r}", [c["id"] for c in cases_of(name)], col(view("ChatwootCompanyCases", company=typed)["rows"], "caseId"))
    for name in MISSING:
        for status in ("", "open"):
            says_none(f"{name!r} {status}", view("ChatwootCompanyCases", company=name, status=status), name)
    check("a status Chatwoot does not have is refused, not answered 'none'", True, "refused" in view("ChatwootCompanyCases", company=MANY_CASES[0], status="closed"))

if section("ChatwootCasesForCompany"):
    for name in spread(EXACT_WITH_NEAR + EXACT_ALONE, 8) + MANY_CASES:
        for domain in sorted(NAMES[name]):
            for status in ("", "open"):
                want = [c for c in cases_of(name, status) if c["account"] == domain]
                rows = view("ChatwootCasesForCompany", account=domain, status=status)["rows"]
                check(f"{domain} {status}: exactly its cases", [c["id"] for c in want], [i for i in col(rows, "caseId") if i])
                check(f"{domain} {status}: every row says whose cases these are", [[domain, name, len(want)]] * len(want),
                      col(rows, "askedFor", "company", "cases")[: len(want)])
                check(f"{domain} {status}: and that they are nobody else's", True,
                      all(f'"{name}" only' in str(r.get("note")) for r in rows) if want else bool(rows) and rows[0].get("cases") == 0)
            check(f"{domain} in capitals", [c["id"] for c in cases_of(name) if c["account"] == domain],
                  [i for i in col(view("ChatwootCasesForCompany", account=domain.upper())["rows"], "caseId") if i])
    for asked in ("nobody-has-this.example", NONE_MANY_NEAR[0]):
        rows = view("ChatwootCasesForCompany", account=asked)["rows"]
        check(f"{asked!r}: told in words that no case is under it", [[asked, 0, None]], col(rows, "askedFor", "cases", "caseId"))
        check(f"{asked!r}: told where a name goes", True, "ChatwootCompanyCases" in str(rows[0].get("note")) if rows else False)

if section("ChatwootFindCompany"):
    for name in EXACT_WITH_NEAR + EXACT_ALONE:
        got = view("ChatwootFindCompany", name=name)
        check(f"{name!r}: that company alone", [[True, name, d, None] for d in sorted(NAMES[name])], col(got["rows"], "exactName", "company", "account", "similarCompany"))
        check(f"{name!r}: warned that another word is another company", True, all("another company" in str(r.get("note")) for r in got["rows"]) and bool(got["rows"]))
    for name in spread(EXACT_ALONE, 4):
        for typed in retyped(name) + sorted(NAMES[name]):
            check(f"{typed!r} is {name!r}", [[True, name]], col(view("ChatwootFindCompany", name=typed)["rows"], "exactName", "company"))
    for name in MISSING:
        got = view("ChatwootFindCompany", name=name)
        says_none(repr(name), got, name)
        check(f"{name!r}: one row, no similar names unasked", 1, len(got["rows"]))
        check(f"{name!r}: no similar name is even hinted at", [False, None], ["imilar names found" in got["text"], got["rows"][0].get("similarCompany")] if got["rows"] else None)
        check(f"{name!r}: the words come before the empty columns", ["askedFor", "note"], list(got["rows"][0])[:2] if got["rows"] else None)
        check(f"{name!r}: no near name anywhere in the answer", [], [n for n in NAMES if n and name.lower() != n.lower() and f'"{n}"' in got["text"]])
    for name in spread(NONE_MANY_NEAR, 4) + NONE_SHORTER_NEAR[:4]:
        got = view("ChatwootFindCompany", name=name, similar=True, limit=100000)
        says_none(f"{name!r} similar", got, name)
        words = [w.lower() for w in [name] + name.split(" ") if len(w) > 2]
        check(f"{name!r}: every name holding it or a word of it", sorted(n for n in NAMES if n and any(w in n.lower() for w in words)),
              sorted(filter(None, col(got["rows"], "similarCompany"))))
        check(f"{name!r}: each said to be another company", True, all("different company" in str(r.get("note")) for r in got["rows"][1:]) and len(got["rows"]) > 1)
    for name in spread([n for n in EXACT_ALONE if len(n.split()[0]) > 5], 4):
        typo = name[1] + name[0] + name[2:] if name[0].lower() != name[1] else name[1:]
        check(f"{typo!r}: a mistyped {name!r} is offered among the first similar names", True,
              name in col(view("ChatwootFindCompany", name=typo, similar=True, limit=100000)["rows"], "similarCompany"))

if section("ChatwootOpenCases"):
    for priority in ("", "urgent", "high", "medium", "low"):
        want = [c for c in OPEN if priority in ("", c["priority"])]
        for limit in (None, 1, 7, 100000) if priority in ("", "medium") else (None,):
            rows = view("ChatwootOpenCases", priority=priority, **({"limit": limit} if limit else {}))["rows"]
            what = f"priority={priority or 'any'} limit={limit or 'default'}"
            check(f"{what}: the most urgent, in order", [[c["id"], c["company"], c["account"], c["priority"]] for c in want[: limit or 100]],
                  col(rows, "caseId", "company", "account", "priority"))
            check(f"{what}: says there are {len(want)} altogether", {len(want)}, set(col(rows, "openCasesInAll")))
    for wrong in ("High", "critical"):
        check(f"priority {wrong!r} is refused, not answered 'none'", True, "refused" in view("ChatwootOpenCases", priority=wrong))

if section("ChatwootOpenCasesByAccount"):
    load = collections.defaultdict(lambda: [0, 0, 0])
    for c in OPEN:
        row = load[c["account"], c["company"]]
        row[0] += 1; row[1] += c["priority"] in ("urgent", "high"); row[2] += c["replies"]
    want = [[a, n, *v] for (a, n), v in sorted(load.items(), key=lambda kv: (-kv[1][0], -kv[1][1], kv[0][0]))]
    for limit in (None, 1, 3, 10, 100000):
        n = limit or 50
        rows = view("ChatwootOpenCasesByAccount", **({"limit": limit} if limit else {}))["rows"]
        check(f"limit={limit or 'default'}: the busiest, in order", want[:n], col(rows, "account", "company", "openCases", "urgentOrHighCases", "replies"))
        check(f"limit={limit or 'default'}: says how many companies, and how many tie with the last but are left out",
              {(len(want), sum(w[2] == want[:n][-1][2] for w in want[n:]))}, {tuple(x) for x in col(rows, "companiesInAll", "tiedButNotListed")})

if section("ChatwootCaseCounts"):
    want = collections.Counter(c["status"] for c in CASES)
    check("cases per status", dict(want), {r["status"]: r["cases"] for r in view("ChatwootCaseCounts")["rows"]})
    for p in PRIORITY:
        check(f"cases per status at {p}", dict(collections.Counter(c["status"] for c in CASES if c["priority"] == p)),
              {r["status"]: r["cases"] for r in view("ChatwootCaseCountsAtPriority", priority=p)["rows"]})
    check("a priority Chatwoot does not have is refused", True, "refused" in view("ChatwootCaseCountsAtPriority", priority="Urgent"))

if section("ChatwootCompanies"):
    days = sorted(c["opened"] for c in CASES if c["opened"])
    a, b = days[len(days) // 3], days[2 * len(days) // 3]
    for frm, to in (("", ""), (a, ""), ("", b), (a, b), (b, b), ("2031-01-01", "")):
        within = [c for c in CASES if (not frm or (c["opened"] or "") >= frm) and (not to or (c["opened"] and c["opened"] <= to))]
        n = collections.Counter((c["account"], c["company"]) for c in within)
        live = collections.Counter((c["account"], c["company"]) for c in within if c["status"] != "resolved")
        want = [[k[0], k[1], v, live[k]] for k, v in sorted(n.items(), key=lambda kv: (-kv[1], -live[kv[0]], kv[0][0]))]
        check(f"opened {frm or 'ever'}..{to or 'now'}: {len(within)} cases at {len(want)} companies", want,
              col(view("ChatwootCompanies", openedFrom=frm, openedTo=to)["rows"], "account", "company", "cases", "openOrPendingCases"))

if section("ChatwootCasesMentioning"):
    seen = collections.Counter(w for _, _, _, t in SAID for w in set(re.findall(r"[a-z]{5,}", t.lower())))
    nearest = lambda n: sorted(seen, key=lambda w: (abs(seen[w] - n), w))[0]
    words = [nearest(1), nearest(40), nearest(150), "zzqqxx"]   # said once, a page, several pages, never
    for text in words + [words[1].upper()]:
        want = sorted(([c, m, at] for c, m, at, t in SAID if text.lower() in t.lower()), key=lambda x: (-x[2], -x[1]))
        for limit in (None, 2, 100000):
            rows = view("ChatwootCasesMentioning", text=text, **({"limit": limit} if limit else {}))["rows"]
            what = f"{text!r} limit={limit or 'default'}"
            check(f"{what}: the newest messages that say it", [[c, m, BY_ID[c]["company"]] for c, m, _ in want[: limit or 100]], col(rows, "caseId", "messageId", "company"))
            check(f"{what}: says {len(want)} messages in {len({w[0] for w in want})} cases altogether",
                  {(len(want), len({w[0] for w in want}))} if want else set(), {tuple(x) for x in col(rows, "messagesInAll", "casesInAll")})

if section("descriptions"):
    import yaml
    for v in yaml.safe_load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "views", "chatwoot.yml"))):
        check(f"{v['name']} does not claim to be THE answer: every view has a limit, a filter or a default", None, re.search(r"\bthe\s+answer\s+for\b", v["description"], re.I))

print("\nview: invocations, calls to Chatwoot, mean ms")
for name, (n, calls, ms) in sorted(cost.items()):
    print(f"  {name}: {n}, {calls}, {ms // max(1, n)}")
print(f"\n{checks} checks, {failures} failures")
sys.exit(1 if failures else 0)
