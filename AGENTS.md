# AGENTS.md

vibed-logo: a Logo for children in the browser, Hungarian and English. Read `PRD.md` for
the product; this file is how to work on the code.

## Commands

- `node --test` runs every test (Node 22+). `node --test test/<file>.test.js` runs one file.
- `python3 -m http.server` serves the app at <http://localhost:8000>.

## Architecture

```
source ─► lexer.js ─► parser.js ─► interpreter.js ─► { turtle, segments, error }
                         ▲               │                      │
                    commands.js      turtle.js              render.js ─► <canvas>
```

- `src/lexer.js`: `tokenize(source)` makes `number`, `word`, `quoted`, `variable` (`:side`,
  value `side`), `operator` (`+ - * / = < >`, one character each), `[`, `]`, `(` and `)` tokens, each with `line` and
  `col` (1-based). As in UCBLogo, a variable name runs up to what ends a quoted word (below)
  or an infix operator character `+ - * / = < >`, so quotes, colons and other punctuation
  are part of it (`:my:side`, `:a"b`) while `:x+1` and `(:x)` still split. A minus sign
  follows UCBLogo: at a token start (the start, after white space, `[` or `(`; not after
  `)` or `]`) before a number it is part of the number (`-10`); at a token start before
  anything but white space it is marked `unary` and never a difference, so `3 -1` is two
  values while `3 - 1`, `3-1` and `(2 + 3)-4` are differences. `"red` is a `quoted` token with the value `red`;
  as in UCBLogo it runs up to a space, `[`, `]`, `(`, `)` or `;`, so `"light-blue` is one word.
  A `"` starts one only where a token can start or right after an operator
  (`(1<2)="true`); inside a word it is part of the word (`setpc"red` is one word). `;` starts a comment to the end of the line; LF, CRLF and CR
  all end a line. A word is read whole, then classified: `10`, `-10`, `.5` are numbers,
  `10fd` is a word. The source is scanned by Unicode code point: columns count code points,
  and an emoji is one character.
- `src/parser.js`: tokens to `call` / `number` / `list` nodes, using the command table for
  arities. Syntax errors are thrown here, so nothing runs. A `[ ... ]` given to a
  `list`-typed input is an instruction list: its items are also parsed into `body`, so a
  mistake inside it is a syntax error too. An instruction must be a command that outputs
  nothing: a number, a list or a reporter call (`repcount`) there is a `noCommand` syntax
  error, at the top level and in an instruction list alike. A command in parentheses is an
  instruction (`(print 14)`), and parentheses around an instruction list keep it one
  (`repeat 2 ([fd 10])`): a `list` input only accepts a list with a parsed `body`. Lists nest at most `maxDepth`
  (100) deep; the `[` one deeper is a `tooDeep` syntax error, so parsing and running never
  overflow the stack. Parsing is linear in the program size: a list's tokens are read once,
  and an instruction list's `body` is parsed from its `items`, reusing the nested list nodes.
  Expressions: `* /` bind tighter than `+ -`, which bind tighter than the comparisons
  `= < >`, all tighter than a reporter's inputs, and a
  chain of one precedence is one flat `infix` node (`first`, `rest`), evaluated in a loop;
  minus signs where a value is expected are one `negate` node with a `count`; parentheses
  share the `maxDepth` counter with lists (`tooDeep` with `bracket: '('`). So no
  expression, however long, overflows the stack. The inputs of a reporter call with inputs
  (`random random 10`) count towards the same `maxDepth` (`tooDeep` with `inputs: true` and
  the reporter's `name`, at the one too many). Empty parentheses are `emptyParentheses`,
  a second value before the `)` (`(2 3)`) is `tooMuchInParentheses`, and a `(` with no `)`
  after it in its sequence is `unmatchedBracket`.
  Procedures: `to name :a ... end` is only read at the top level (a `to` in `[ ]` is
  `toInsideList`, a stray `end` `endWithoutTo`). Its name (else `noProcedureName`) and inputs are
  on the line of its `to`, as in UCBLogo: a `:x` on the next line is part of the body. A definition with no `end` is `missingEnd`
  at the `to` (its `closer` param: the `end` name in the language of that `to`), unless an `end` is hidden in a `[` never closed: then that `[` is
  `unmatchedBracket`. All definitions are cut out of the tokens and collected before
  anything is parsed, so calls parse by arity even above the definition; the stretches between definitions are parsed each on its own. A procedure is
  a command object (`procedure: true`, inputs of type `any`, `body`) found through the same
  lookup as primitives, after them. `to` and `end` are table entries for their names only:
  their `run` is never called. A body is a syntax-checked sequence even if never called.
- `src/interpreter.js`: `run(source, { bounds, maxSteps, maxOutput, random })` returns
  `{ turtle, segments, output, error, states }` (`output`: the printed lines, as strings;
  `states`: see `src/states.js`), never
  throws for user mistakes. Input types (`number`, `word`, `numberOrWord`, `boolean`, `list`)
  are checked here, at run time; a `boolean` (a condition) is only the word `true` or
  `false`, in any case (`trueWord`/`isBoolean()` in `commands.js`), else `notABoolean`.
  Comparisons report those words and, as in UCBLogo, take a word that looks like a number
  (`wordNumber()` in `lexer.js`, the source's number syntax) as that number: `< >` take
  numbers, `=` any two values: numbers by value, other words case-insensitively but with
  their accents (NFC, not `foldName()`), lists member by member in a loop; a number never
  equals another word, nor a word a list. Each comparison is one step, and each pair of list
  members `=` compares one more. `random` is where
  `random` gets its numbers, a function like `Math.random` (the default): tests pass
  `seededRandom(seed)` from `src/random.js`, and `app.js` picks a seed per Run (from
  `init(document, window, { newSeed })`: `newSeed()` must return an unsigned 32-bit integer
  (0 up to 2^32 - 1), not a fraction like `Math.random()`, which `>>> 0` would make 0; the
  default is `Math.floor(Math.random() * 2 ** 32)`, and tests pass known seeds)
  and reuses it when a resize reruns the program, so a random drawing keeps its shape. Variables live in `ctx.variables`, keyed by `foldName()` of
  the name, like command names; reading an unset one is `unsetVariable`. Arithmetic is on
  numbers only (`wrongInputType` with the operator as `name`), `/` by 0 is `divideByZero`
  and a result or operand that is not finite (a huge literal is `Infinity`) is
  `numberTooBig`, as is a `make` of one; `print` formats `toPrecision(15)` text directly,
  never through `Number()` again. Only list values built from the
  source have a parsed body, so `make` and `print` take a `numberOrWord`, not a list. A quoted word's value is a string without
  its quote (in a list it keeps it, as in UCBLogo); messages show a word value as `"red`. `bounds` is `{ width, height }` of the fence (see
  Rules); without it the turtle is not fenced. `maxSteps` (default 1,000,000) is the step
  budget: every primitive call, arithmetic operation (each operator of an `infix` chain)
  and `negate` node is one step, charged through `step()`, and the step over it is a
  `tooLong` error at that call, operator or first minus sign.
  `maxOutput` (default 1,000,000) is the output budget in characters, each printed line
  counting one more for its line break; everything printed goes through `ctx.print(line)`,
  and the print over it is a `tooMuchOutput` error that keeps the lines before it.
  A command runs an instruction list it got as input with `ctx.runList(list)`. Each list
  in the source is built once per run and its value shared, so no command may change a list.
  A procedure runs through `ctx.runProcedure()`: its inputs are bound in `ctx.variables`
  for the call and restored after it (dynamic scope); `stop` throws a private signal that
  only `runProcedure` catches (outside a procedure it is `notInProcedure`). Procedure calls
  and `runList` calls share one depth counter, at most `maxRunDepth` (500) deep, the one
  over it a runtime `tooDeep` (no `bracket` param) at the call; a test checks the deepest
  run fits in a 600 KB stack, so new code on the call path must keep frames small. An
  engine whose stack is smaller still overflows first: `run()` catches only the engine's
  stack overflow (`isStackOverflow()`: a `RangeError` or `InternalError` saying "call stack"
  or "too much recursion"; any other error is rethrown) and makes it a `tooDeep` at
  `ctx.errorCall`, the innermost procedure call it came out of (set by an assignment only
  in `runProcedure`'s `catch`), keeping what was drawn and printed. A command's `run` gets
  its call node as a third argument (`run(ctx, args, call)`).
- `src/commands.js`: the command table, `foldName()`, `lookup()` and `closestName()`, which
  the parser uses to add a `suggestion` param to `unknownCommand`: the closest primitive (any
  language) or procedure name, as written in the table or the definition, by folded optimal
  string alignment distance (a swap of neighbours is one mistake), at most 1 for a word of
  3 to 5 letters, 2 for a longer one, none for a shorter one. The distance is banded by that
  limit and gives up early, so a long word costs its length times the limit. Equally close
  primitive names of both languages are settled by the language whose primitive names the
  program calls more (`nameLanguage()`, counted over the calls the parser reads, in a second,
  counting pass over the whole program after the error: not data-list words or quoted words);
  a tie there is no suggestion. The UI language is not used (it never reaches `run()`).
- `src/reference.js`: the command reference, pure: `groups` (its order) and
  `reference(lang)`, each group's `title` and `entries` (`id`, `names` per language with the
  UI language first, or once with `lang: null` when written the same in both, `usage`,
  `doc`, `example`), made from `commands` and `syntaxForms` each call. `app.js` builds the
  `#reference` dialog's list from it (again on a language switch); Try it is like an Open
  (`mayReplace()` asks `tryReplace`/`tryReplaceStored`, `readCount`, saved at once, no file
  name), then runs the example. The fake page makes generic elements with `children`.
- `src/examples.js`: the example gallery, pure data: `examples`, each `{ id, title, program }`
  with `title` and `program` per language (`{ en, hu }`), each program using only that
  language's names, colour names and comments, line for line the same as the other.
  `test/examples.test.js` checks each runs without errors in both languages and the two
  draw the same, inside the fence of a phone's canvas (280 x 240) that stops none of their
  moves, with a seeded random, that each draws its own shape (a new example adds a check of
  one defining property to `shapes` there), and that its title and every comment line differ
  between the languages (translated, not copied). `app.js` builds the `#gallery` dialog from it (a button per
  example: an SVG picture of its drawing and its title, again on a language switch); picking
  one loads its program in the UI language through the same path as Try it.
- `src/colors.js`: the pen colours, one table: `id`, `names: { en, hu }` (one each, matched
  through `foldName()`), `css`. The first, black, is the starting pen colour.
- `src/i18n.js`: the UI strings in both languages, `translate(lang, key, params)` and
  `errorMessage(lang, error)`, which says an error (`{ code, params }`) by its `error<Code>`
  string, or, for a code in `errorVariants` whose message depends on its params, by the
  `error<Code><Variant>` its params pick (`errorKey()`, `errorKeys(code)`). A param given per
  language (`{ en, hu }`) is said in `lang`, a list is joined with commas. A message names a
  command only through its `name` param, as written, never by a name of its own. Every
  param filled into an error message is directly in the quote marks of the language
  (`„{name}”`, `“{name}”`; a variable with its colon, `„:{name}”`; only the colour list
  `{colors}` is bare): a test scans every error string. Only error
  strings start with `error` and a capital (besides `errorAt`): a test checks each belongs
  to a thrown code. A new code, or a new variant, adds its strings in both languages and a
  program making it to `errorCases` in `test/i18n.test.js`.
- `src/storage.js`: keeping the program, pure (the storage and timers are passed in):
  `readItem`/`writeItem` (a missing or throwing `localStorage` is nothing stored, never a
  throw; every `localStorage` access goes through them), `loadProgram(storage, welcome)`
  (the stored program verbatim, even empty; `welcome` only when no program is stored),
  `autosaver()` (debounced `save(text)`, `flush()`, `saved(ok)` told after each store), and
  the file helpers `logoFileName()`, `isProgramFile()` (`.logo`, `.txt`), `baseName()`,
  `programFromFile(bytes)` (UTF-8, or UTF-16 LE/BE after its BOM, the BOM dropped; `null`
  when not text in that encoding). `app.js` saves the program only on an edit, an Open or a Try it
  (debounced, flushed on `pagehide` and a hidden page), never at load or on a language
  switch, so an unedited welcome example (`commands[0].example` in the UI language) follows
  the UI language on the next load. A failing save shows `autosaveFailed` once until a save
  works again; the save that works clears it if it is still the status. At load a non-empty
  editor wins over the stored program. Save downloads a UTF-8 blob named after the last
  opened file, else `defaultName`; a browser never reports whether the download happened, so
  a Save never counts as a copy kept. Open reads `#open-file` as bytes, drops a read
  finished after an edit or a later choice (`readCount`), and asks
  `window.confirm(openReplace)` when `losesWork(program)`: the editor's program or the one
  in localStorage is non-empty, not an unedited example of the reference (the welcome one
  included) or of the gallery, in either language, not the incoming program and not
  `opened` (`editor.value` as it was after the last file Open; a textarea turns CRLF and CR
  into LF, and so does the fake editor in `test/app.test.js`). A typing save still waiting
  is stored first; when the stored program then differs from the editor's and may be lost
  (hidden behind a shared program, or one the browser put back), it asks
  `openReplaceStored` instead, which says that program goes too. No keeps both. The opened
  program is saved at once, after that typing save, so the old program never overwrites it.
- `src/share.js`: share links, pure: `shareLink(pageUrl, program)` is the page's URL (its
  fragment dropped, never a host of its own) plus `#code=` and the UTF-8 bytes in base64url
  without padding; `programFromLink(href)` is `null` for no `#code=` fragment, `{ program }`,
  or `{ problem }`: `tooLong` when the whole link (not just its fragment) is over
  `maxLinkLength` (8000), `broken` when the fragment is not strict base64url (its alphabet
  only, no `=`, a length mod 4 never 1, and exactly the text Share makes for its bytes, so a
  cut-short last character is no other program) of UTF-8 text, or fails `canShare()` (a
  NUL, or a lone surrogate: half of a pair, no Unicode text). Share
  checks the same whole link and `canShare()` before copying (`shareTooLong`,
  `shareNotText`), and shows the link in `window.prompt` when the clipboard is missing or
  refuses. `app.js` opens a link at load and on `hashchange`: it asks
  `confirm(sharedReplace)` under the same rule as Open (`losesWork()`), never saves the
  shared program until an edit, and counts as an Open for `readCount` (no file name). A link
  with the editor's own program changes nothing; a shared program never becomes `opened`,
  so Open over it asks, and a draft kept only in localStorage is never replaced unasked. The `#code=` fragment
  is always taken off with `history.replaceState(null, '', location.href.split('#')[0])`
  (the whole URL: a path alone starting with `//` is another host), so a reload brings back
  what is saved.
  The fake page in `test/app.test.js` has `location`, `history`, `navigator.clipboard` and
  `prompt` for this.
- `src/svg.js`: `toSVG(result)`, pure: the segments of a run as an SVG picture, one `<line>`
  each with its own `stroke` and `stroke-width`, round ends, y flipped (SVG's y grows
  down), no turtle, `viewBox` cropped to the lines (half the pen width past each end) plus
  a 10-pixel margin, `width`/`height` the viewBox size. Numbers, the viewBox's too, are written with `String(n)`,
  never rounded (a 0.0000004 pen stays non-zero), and the bounds and size are kept to
  `Number.MAX_VALUE`, so a span past it is never `Infinity`. An empty drawing is an empty
  `<svg>` around the origin. `app.js`'s PNG and SVG buttons (`#export-png`,
  `#export-svg`) download the last run's drawing (`current()`, rerun first if the canvas was
  resized), named like Save with `.png`/`.svg`, the name taken at the click (a file opened
  while `toBlob()` encodes does not rename it; the fake page's `document.encodings` defers
  its callbacks); PNG is `render()` on a canvas of its own
  (`document.createElement('canvas')`, which the fake page in `test/app.test.js` records),
  at the canvas size and pixel ratio, with `{ background: '#ffffff', showTurtle: false }`;
  no blob from `toBlob()` is `exportPngFailed`.
- `src/turtle.js`: turtle state (`x`, `y`, `heading`, `visible`, `penDown`, `penColor`,
  `penSize`) and moves. Every change the drawing shows (a move, a turn, `home`,
  `clearscreen`, hiding or showing the turtle) goes through it and ends with
  `ctx.states.record(turtle)`; a pen change records nothing. `src/states.js`: those states,
  compact (typed arrays, no object per state: a run may make a million), `length`, `at(i)`
  (`{ x, y, heading, visible }`) and `frame(count)`, the `{ turtle, segments }` after the
  first `count` states (0: the empty canvas, the turtle at home; `length`: the whole run).
  `clearscreen` hands the segments it erases to `states.erase()` first, so a replay shows them. `src/errors.js`: `LogoError`, whose `message` is `errorMessage('en')`.
- `src/render.js` and `src/app.js`: the only modules that touch the DOM. `app.js` exports
  `init(document, window)`, called from `index.html`; `render(canvas, result, size, dpr)`
  gets the canvas CSS size and the pixel ratio passed in, so neither reads DOM globals.
  It scales each axis by the rounded backing-buffer size over the CSS size, not by `dpr`.
  The speed switch (`data-speed`: instant, fast, slow; stored in `localStorage`) decides how
  a Run is shown: instant draws the result at once; fast and slow replay `states.frame()`
  on `requestAnimationFrame` by elapsed time (`statesPerSecond`, the whole gap between two
  repaints, but none of the time the page was hidden: `visibilitychange`; each repaint
  drawing the frame of the rerun when a resize reran the program; a speed switch first
  counts the time since the last repaint at the old speed, so each speed paces only its own
  time). `init(document, window, { requestAnimationFrame, cancelAnimationFrame, now })`
  takes the repaints and their clock (`performance.now()`), as tests pass fake ones. A new
  Run starts over; an edit, an Open, a shared link or switching to instant stops the replay
  and draws the whole result; PNG and SVG always export the whole result.
  An error with a line makes the status line focusable (`tabindex`, a `title` hint); a
  click or Enter on it selects that line of the editor (LF, CRLF and CR end a line). An
  edit (`input` on the editor) drops that line, the `tabindex` and the hint, but keeps the
  message.

## Rules

- `src/commands.js` is the single source of truth for primitives: its reference `group`
  (one of `groups` in `reference.js`), names in both languages,
  typed inputs, `outputs`, `doc` in both languages, `example` in both languages
  (`{ en, hu }`, each using only that language's names), `run`. The syntax forms that are
  no commands (`:name`, `"word`, `[ ]`, operators, `( )`, `;`) are `syntaxForms` there, in
  the same format without `inputs` and `run`, never looked up; a new one adds what its
  example must contain to `syntaxShows` in `test/commands.test.js`. No command name is
  hard-coded anywhere else, not even in `index.html` (the starter program comes from the
  table); only the gallery's programs in `src/examples.js` are written out, as data.
- Names are looked up through `foldName()` (NFD, combining marks dropped, lower case), so
  matching is case- and accent-insensitive. No two primitives may fold to the same name.
- Everything except `render.js` and `app.js` is pure: no DOM, no globals, runs in Node.
- User mistakes are `LogoError(code, params, line, col)`, never plain `Error`s. Each code
  has a message in both languages in `src/i18n.js` (a test collects the codes thrown in `src/`). A syntax error draws nothing; a runtime error keeps
  what was drawn before it.
- Logo coordinates: origin in the centre, y grows upwards, heading 0 is north and grows
  clockwise, in degrees. One turtle step is one CSS pixel.
- A segment is `{ x1, y1, x2, y2, color, width }` in Logo coordinates: the line, and the
  pen's CSS colour and width when it was drawn; later pen state is added as extra fields.
  Every line a move draws goes through `draw()` in `src/turtle.js`, which records nothing
  with the pen up and stamps the pen state. `render.js` draws each segment with its own
  `color` and `width`. Tests that compare whole segments include the default pen
  (`{ ...line, ...pen }`); `clearscreen` does not reset the pen.
- Every UI string lives in `src/i18n.js`, keyed, with the same keys in `hu` and `en`.
  `index.html` has no text of its own: an element marked `data-i18n="key"` gets the string
  as its text, `data-i18n-aria-label` / `data-i18n-title` fill those attributes, and `app.js`
  says everything else through `translate()`. The UI language (default `hu`, stored in
  `localStorage`) never reaches `run()`: both keyword sets always work.
- Relative paths only (the site is served from the repo root on GitHub Pages and the repo
  will move to another account).
- No dependencies and no build step.
- Never spread an array that grows with the program into a call (`push(...x)`,
  `Math.max(...x)`): engines limit the number of arguments, so append or compare in a loop.
- Red-green TDD. Test through `run()` and `tokenize()`, asserting on segments, turtle
  state and error codes, never on pixels or private helpers. Every command `example` must
  be non-empty, use that command by a name of its language and run without errors; a new
  command also adds what its example must do to `exampleShows`, and its id and names to
  the exact primitive list, both in `test/commands.test.js`, and an equivalent English and
  Hungarian program using its names to `programPairs` in `test/i18n.test.js`. The page
  wiring is smoke-tested in `test/app.test.js` with a hand-made fake DOM and canvas (no
  jsdom, no browser).
- A command reports its own runtime mistakes as `LogoError`s without a position; the
  interpreter fills in the position of the call and adds its `name` as written to `params`.
- A loop must make at least one primitive call per round, so the step budget can stop it
  (`repeat` skips an empty list). Movement never rounds coordinates, and a
  distance or end point that is not a finite number is `numberTooBig`.
- The fence is the edge of the visible canvas: `app.js` passes the canvas CSS size as
  `run(source, { bounds: { width, height } })`, centred on the origin, and reruns the last
  run program with the new bounds when the canvas is resized. The size is the exact one
  from `getBoundingClientRect()`, never the rounded `clientWidth`/`clientHeight`, and the
  same size goes to `render()`. The turtle's centre may go
  right up to the edge (half of its drawing sticks out). A move that would cross the edge
  stops on it along its heading, drawing up to it, with no error, and the program goes on;
  a move from the edge outwards records a zero-length segment there. Every move along the
  heading (`fd`, `bk`) goes through `move()` in `src/turtle.js`, which applies the fence;
  `home` draws straight to the origin, which is always inside the fence.
- Fence tests go through `run()`, like every other test of turtle behaviour.
- Headings are kept in [0, 360) by `turn()` in `src/turtle.js`, with plain float arithmetic;
  every turning primitive goes through it. `clearscreen` empties `segments` in place and
  does not change `visible`.
- Float noise is tolerated, not computed away: a heading within 1e-9° of 0/90/180/270 moves
  exactly along that axis, and in the fence a direction component below 1e-12 counts as 0
  and a turtle within 1e-12 steps of an edge is on it (so a move along an edge slides, and
  one pointing outwards from it is zero-length). Test with tolerances, not exact roundings.
- An `exampleShows` check gets `(result, { before, through, after })`: the example split
  around the first use of the command, to check the state right before or after it.

## Language reference

- When the behaviour of a Logo primitive is unclear, follow UCBLogo unless `PRD.md` says
  otherwise. The UCBLogo manual is in `docs/references/ucblogo.texi` (source and licence in
  `docs/references/README.md`).
- The manual is about 8000 lines: search it, do not read it whole. Each primitive has an
  `@cindex` entry for its name and its abbreviations, so
  `grep -n -i -w -A20 '^@cindex repeat' docs/references/ucblogo.texi` (or `fd`, `make`, ...)
  shows its entry. Not every abbreviation has its own `@cindex` line (e.g. `ts`), so if an
  abbreviation finds nothing, search for the full command name (`textscreen`).
