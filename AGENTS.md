# Notes for agents

## Language reference

- When the behaviour of a Logo primitive is unclear, follow UCBLogo unless `PRD.md` says
  otherwise. The UCBLogo manual is in `docs/references/ucblogo.texi` (source and licence in
  `docs/references/README.md`).
- The manual is about 8000 lines: search it, do not read it whole. Each primitive has an
  `@cindex` entry for its name and its abbreviations, so
  `grep -n -i -w -A20 '^@cindex repeat' docs/references/ucblogo.texi` (or `fd`, `make`, ...)
  shows its entry. Not every abbreviation has its own `@cindex` line (e.g. `ts`), so if an
  abbreviation finds nothing, search for the full command name (`textscreen`).
