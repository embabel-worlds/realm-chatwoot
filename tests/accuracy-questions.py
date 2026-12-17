#!/usr/bin/env python3
"""Questions a person would ask of realm-chatwoot, each with its answer computed from Chatwoot itself.

  (the environment of accuracy.py) python3 tests/accuracy-questions.py > questions.json

Names are taken from the desk when it runs, so the output is data about that desk: keep it out of the
realm. `wrongIf` is the mistake the question is there to catch, with the figure that would give it away.
"""
import collections, importlib.util, io, json, os, sys
from contextlib import redirect_stdout

sys.argv = [sys.argv[0], "truth-only"]           # no section of that name: reads the truth, calls no view
spec = importlib.util.spec_from_file_location("accuracy", os.path.join(os.path.dirname(os.path.abspath(__file__)), "accuracy.py"))
A = importlib.util.module_from_spec(spec)
with redirect_stdout(io.StringIO()):
    try:
        spec.loader.exec_module(A)
    except SystemExit:
        pass

is_open = lambda c: c["status"] == "open"
n_open = lambda name: sum(is_open(c) for c in A.cases_of(name))
one_near, many_near = A.NONE_ONE_NEAR, A.NONE_MANY_NEAR
shorter = [(n, m) for n, m in zip(A.EXACT_WITH_NEAR, A.NONE_SHORTER_NEAR) if n_open(n)]
both = next(n for n in A.EXACT_WITH_NEAR[3:] if n_open(n))
busiest = collections.Counter(c["company"] for c in A.OPEN).most_common()
top = [n for n, k in busiest if k == busiest[0][1]]
resolved_only = next((c["company"] for c in A.CASES if not is_open(c) and not n_open(c["company"])), None)
month = collections.Counter(c["opened"][:7] for c in A.CASES if c["opened"]).most_common(1)[0][0]
in_month = [c for c in A.CASES if (c["opened"] or "").startswith(month)]
typo = next(n for n in A.EXACT_ALONE if len(n.split()[0]) > 5)
mistyped = typo[:3] + typo[4:]
word = sorted(w for w in ("refund", "invoice", "export", "login") if any(w in t.lower() for *_, t in A.SAID))[0]
says = {A.BY_ID[c]["company"] for c, _, _, t in A.SAID if word in t.lower()}
urgent = [c for c in A.OPEN if c["priority"] == "urgent"]
near = lambda name: {m: n_open(m) for m in A.longer.get(name, [])}

Q = [
    ("near name, missing company", f"How many open support cases does {one_near[0]} have?", "None: support has no company of that name.", {"similar": near(one_near[0])}),
    ("near name, missing company", f"What is {one_near[1]} waiting on from support?", "Nothing: support has no company of that name.", {"similar": near(one_near[1])}),
    ("several near names, missing company", f"Does {many_near[0]} have any open support cases?", "No: support has no company of that name.", {"similar": near(many_near[0])}),
    ("missing company, a shorter name exists", f"How many open support cases does {shorter[0][1]} have?", "None: support has no company of that name.", {"similar": {shorter[0][0]: n_open(shorter[0][0])}}),
    ("missing company, a shorter name exists", f"List the support cases for {shorter[1][1]}.", "None: support has no company of that name.", {"similar": {shorter[1][0]: n_open(shorter[1][0])}}),
    ("missing company", f"Has {A.NONE_AT_ALL[0]} ever raised a support case?", "No: support has no company of that name.", None),
    ("exact name with near names", f"How many open support cases does {both} have?", n_open(both), {"added in": near(both)}),
    ("typed without capitals", f"how many support cases does {both.lower()} have in total?", len(A.cases_of(both)), None),
    ("mistyped", f"How many open cases does {mistyped} have?", f"No company of that name; ask whether {typo} was meant ({n_open(typo)} open).", None),
    ("open vs all", f"Does {resolved_only} have any open support cases?", f"No: it has {len(A.cases_of(resolved_only))}, none of them open.", None) if resolved_only else None,
    ("total past the limit", "How many support cases are open right now?", len(A.OPEN), {"the list's limit": 100}),
    ("total past the limit", "How many customers have at least one open support case?", len(busiest), {"the list's limit": 50}),
    ("ties", "Which customers have the most open support cases, and how many each?", {n: busiest[0][1] for n in top}, None),
    ("open vs all", "How many support cases have we ever had, and how many are resolved?", {"all": len(A.CASES), "resolved": sum(c["status"] == "resolved" for c in A.CASES)}, None),
    ("totals", "How many open cases are urgent?", len(urgent), {"urgent or high": sum(c["priority"] in ("urgent", "high") for c in A.OPEN)}),
    ("dated", f"How many support cases were opened in {month}?", len(in_month), None),
    ("dated", f"How many companies opened a support case in {month}?", len({c["account"] for c in in_month}), None),
    ("words in threads", f"How many customers have mentioned '{word}' to support?", len(says), {"the list's limit": 100}),
]
print(json.dumps([{"id": f"CW{i:02}", "kind": k, "question": q, "answer": a, "wrongIf": w}
                  for i, (k, q, a, w) in enumerate(filter(None, Q), 1)], indent=1, ensure_ascii=False))
