---
name: implement-ticket
description: Implement one GitHub issue of this repo with red-green test-driven development, without committing. Use when asked to implement, build or work on an issue or ticket, e.g. "implement #3", and when the ticket-loop skill hands an issue to a subagent.
---

# Implement a ticket with TDD

You implement exactly one GitHub issue, `#N`, test first. You do not commit or push: the
caller reviews and commits your work.

## Read first

1. The issue: `gh issue view N`. Its sections: Goal, Blocked by, Scope, Out of scope,
   Likely code areas, Tests, Done when.
2. Every issue in "Blocked by": `gh issue view M --json state -q .state`. If any is still
   open, stop and report that the issue is blocked. Do not work around it.
3. `PRD.md`, and `AGENTS.md` if it exists. They win over your own preferences.
4. The source and test files the issue touches, and the test patterns already in use.

If review findings were handed to you, read them too: your job is then to fix exactly those
findings, still test first where they are about behaviour.

## Rules

- Implement only issue #N. Respect its "Out of scope". Do not start other issues.
- Work in vertical red-green cycles: one behaviour test, the smallest code that passes it,
  repeat. Do not write all the tests first and then all the code.
- Test observable behaviour through public interfaces (for this repo: `run()` and
  `tokenize()`, asserting on segments, turtle state, output and error codes), not private
  helpers or pixels.
- Never delete, skip or weaken an existing test to make the suite pass. If an existing
  test contradicts the issue, stop and report it.
- No new dependencies and no build step.
- If you introduce a convention later issues must follow, add one line about it to
  `AGENTS.md`.

## Process

1. Restate the goal and the "Done when" of #N in two or three sentences.
2. RED: write one failing test for the smallest meaningful behaviour. Run the narrowest
   test command (`node --test test/<file>.test.js`) and check it fails for the expected
   reason.
3. GREEN: write the smallest code that makes it pass. Run the same test again.
4. Repeat 2–3 for the next behaviour in the issue's "Tests" list.
5. REFACTOR only when everything is green, then run the tests again.
6. Run the full suite (`node --test`) and every check in "Done when". For a browser check,
   serve the repo (`python3 -m http.server`) and use Playwright if it is available; if you
   cannot run a browser, say so instead of claiming the check passed.

## Report

Keep it under 15 lines; the caller's context is precious.

- Done: yes / no / blocked
- Files changed
- Tests added (one line each)
- Commands run and their result (pass/fail counts)
- Anything you could not verify, and any open question
