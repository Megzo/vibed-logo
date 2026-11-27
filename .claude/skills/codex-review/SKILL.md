---
name: codex-review
description: Get a second-opinion review of the uncommitted changes from a different model, through Codex CLI (default gpt-6.2-sol with high reasoning). Use after implementing an issue and before committing, when the ticket-loop skill asks for a review, or whenever the user asks for a codex review.
---

# Codex review

A reviewer that did not write the code, running on a different model, reads the
uncommitted changes against the issue and returns a verdict. You only run it and relay the
result; you do not review or fix the code yourself.

## Settings

- Model: `gpt-6.2-sol`, reasoning effort `high`, unless the user names something else
  (e.g. "review with gpt-6.1-terra on medium").
- Sandbox: `read-only`. Codex may read files and run tests, but it never edits.

## Steps

1. Build the prompt in a temp file: the review instructions from `review-prompt.md` (next to
   this file), then the issue text.

   ```sh
   N=<issue number>; ROUND=<1, 2, 3>
   P=/tmp/codex-review-$N-$ROUND
   { cat .claude/skills/codex-review/review-prompt.md
     echo; echo "## The issue (#$N)"; echo
     gh issue view "$N"
   } > "$P.prompt.md"
   ```

   From round 2 on, append the previous round's findings under a `## Previous findings`
   heading, so Codex checks whether they were really fixed.

2. Run Codex. It can take several minutes: give the command a 10-minute timeout.

   ```sh
   codex exec -m gpt-6.2-sol -c model_reasoning_effort='"high"' -s read-only --ephemeral \
     -o "$P.md" - < "$P.prompt.md" > "$P.log" 2>&1
   ```

   (`codex exec review --uncommitted` cannot take custom instructions, which is why this
   uses plain `codex exec` with our own prompt.)

3. Read `$P.md`. If it is missing or has no `VERDICT:` line, look at the end of `$P.log`,
   and report the failure instead of inventing a verdict.

## Report

Return Codex's findings verbatim, then one line: `VERDICT: PASS` or `VERDICT: FAIL`, and the
path of the review file. Do not soften, filter or argue with the findings; the caller
decides what to do with them.
