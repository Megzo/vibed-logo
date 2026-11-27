# Reference material

## `ucblogo.texi`

The Berkeley Logo (UCBLogo) 6.2 user manual, in Texinfo format. vibed-logo follows UCBLogo
semantics unless `PRD.md` says otherwise, and this is the reference for how a primitive
should behave.

- Source: https://github.com/jrincayc/ucblogo-code, file `docs/ucblogo.texi`
- Commit: `9759803a0c0af198a1937c04014b0ee2339ffab5` (2026-11-22), the `master` branch at
  the time of download
- Raw URL: https://raw.githubusercontent.com/jrincayc/ucblogo-code/9759803a0c0af198a1937c04014b0ee2339ffab5/docs/ucblogo.texi
- Copyright (C) 1993 by the Regents of the University of California
- Licence: GNU General Public License, version 3 or (at your option) any later version
  (GPL-3.0-or-later). See [Licence](#licence) below.
- The file is unmodified. Its git blob hash is `8def628fbb6638ed48dfc7713a831b0a14ec72b1`,
  the same as upstream at the commit above; check with
  `git hash-object docs/references/ucblogo.texi`.

### Byte-for-byte check

Run on 2026-11-27, from the repository root:

```sh
curl -sSfL -o /tmp/ucblogo.texi \
  https://raw.githubusercontent.com/jrincayc/ucblogo-code/9759803a0c0af198a1937c04014b0ee2339ffab5/docs/ucblogo.texi
cmp docs/references/ucblogo.texi /tmp/ucblogo.texi
```

Result: `cmp` printed nothing and exited with status 0, so the files are identical
(242847 bytes, SHA-256 `383708c7cf6e4be77c58a9de657a40c4d02018434927c06151eb621d83742357`).
The upstream blob SHA reported by the GitHub API for `docs/ucblogo.texi` at that commit is
also `8def628fbb6638ed48dfc7713a831b0a14ec72b1`.

## Licence

The manual's Overview section says it may be redistributed and/or modified "under the terms
of the GNU General Public License as published by the Free Software Foundation, either
version 3 of the License, or (at your option) any later version".

This was cross-checked on 2026-11-27 against the source repository's licence file at the
same commit,
https://github.com/jrincayc/ucblogo-code/blob/9759803a0c0af198a1937c04014b0ee2339ffab5/LICENSE,
which is the unmodified GNU General Public License, version 3 (29 June 2007).

[`COPYING.GPL-3.0`](COPYING.GPL-3.0) is the full text of that licence, as required for
verbatim redistribution of the manual (GPLv3 section 4). It is a byte-identical copy of the
upstream `LICENSE` at the commit above, checked with:

```sh
curl -sSfL -o /tmp/LICENSE \
  https://raw.githubusercontent.com/jrincayc/ucblogo-code/9759803a0c0af198a1937c04014b0ee2339ffab5/LICENSE
cmp docs/references/COPYING.GPL-3.0 /tmp/LICENSE
```

Result: no output, exit status 0 (35149 bytes, SHA-256
`3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986`, git blob hash
`f288702d2fa16d3cdf0035b15a9fcbc552cd88e7`, the same as upstream). It is also identical to
https://www.gnu.org/licenses/gpl-3.0.txt (`cmp` exit status 0 on the same date).

The GPL applies only to the vendored manual (`ucblogo.texi`) in this directory. It does not
apply to the vibed-logo code, which is licensed under MIT.

## Scope

This is reference material only, kept separate from the vibed-logo app code; the app does
not load or use it. Do not copy its text into the app's own documentation: our docs are
written from scratch.
