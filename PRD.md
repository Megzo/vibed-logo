# vibed-logo — product requirements

## Why

Many people met programming through Logo: you tell a turtle to walk and turn, and a drawing
appears. The feedback is instant and visual, and the language grows from `fd 100` to
recursion without changing tools. vibed-logo brings this to the browser for children who
learn in Hungarian or English, with nothing to install.

## Users

- **Children, 8–14**, in school or at home. They type short programs, make mistakes, and need
  to understand what went wrong without an adult.
- **Teachers and parents** who prepare exercises, share programs and show examples.

## Goals

1. A child can open a link and draw a square within a minute, in Hungarian or English.
2. The language is big enough for real programs: loops, variables, procedures, recursion.
3. Typos in accents never get in the way: `előre`, `elöre` and `elore` all work.
4. Mistakes are explained in plain, friendly language, with the line that caused them.
5. Work is never lost: it is saved automatically and can be exported, imported and shared.
6. Every command is documented in both languages, with an example.

## Non-goals

- No backend, accounts, or server-side storage. The site is static, hosted on GitHub Pages.
- No build step and no runtime dependencies.
- Not a complete UCBLogo. List and word processing, multiple turtles, file I/O and the
  workspace commands come later, if at all.
- No copying of any existing Logo product's look, name or documentation. Semantics follow
  UCBLogo (the manual goes into `docs/references/`, issue #2); the design is our own.

## Decisions

| Topic | Decision |
|---|---|
| Audience | Children 8–14 and their teachers |
| Languages | Hungarian is the default UI language, English is one click away. **Both keyword sets always work**, whatever the UI language: `fd 100` and `előre 100` run the same. |
| Names | Commands, procedures and variables are matched **case- and accent-insensitively**: `ELŐRE`, `elöre` and `elore` are all `előre`. |
| Scope | Turtle graphics, control flow, variables, arithmetic, procedures with recursion. Lists and words are later work. |
| Storage | `localStorage` autosave, `.logo` file import/export, shareable link with the program in the URL. No backend. |
| Hosting | GitHub Pages, served from the root of `main`. Relative paths only: the repo will move to another GitHub account. |
| Workflow | One issue = one commit, pushed straight to `main`, with `Closes #N`. CI runs the tests on every push. |

## The language

Logo semantics follow UCBLogo: commands take a fixed number of inputs and need no
separators; `[ ... ]` is an instruction list; `:name` reads a variable; `"word` is a quoted
word; procedures use dynamic scope.

Each Run executes the whole editor from a clean state: the turtle starts at home and
procedures are defined by the program itself. A run that takes too long (an endless loop
or runaway recursion) stops with a friendly error instead of freezing the tab.

### Primitives and their names

English names follow UCBLogo. Thanks to accent-insensitive matching, every Hungarian name
also works without accents or with short vowels (`tollszín` = `tollszin`, `törölképernyő` =
`torolkepernyo` = `törölképernyö`); these variants are not listed separately.

| English | Hungarian | Issue |
|---|---|---|
| `forward`, `fd` | `előre`, `e` | #1 |
| `back`, `bk` | `hátra`, `h` | #3 |
| `right`, `rt` | `jobbra`, `j` | #3 |
| `left`, `lt` | `balra`, `b` | #3 |
| `home` | `haza` | #3 |
| `clearscreen`, `cs` | `törölképernyő`, `tk` | #3 |
| `hideturtle`, `ht` | `elrejt` | #3 |
| `showturtle`, `st` | `megmutat` | #3 |
| `repeat` | `ismételd`, `ism` | #4 |
| `repcount` | `ismszám` | #4 |
| `penup`, `pu` | `tollatfel`, `tf` | #5 |
| `pendown`, `pd` | `tollatle`, `tl` | #5 |
| `setpencolor`, `setpc` | `tollszín`, `tsz` | #5 |
| `setpensize` | `tollvastagság`, `tv` | #5 |
| `make` | `legyen` | #6 |
| `print`, `pr` | `kiír`, `ki` | #6 |
| `to` … `end` | `tanuld` … `vége` | #7 |
| `stop` | `állj` | #7 |
| `if` | `ha` | #8 |
| `ifelse` | `hakülönben` | #8 |
| `random` | `véletlen` | #8 |

Colour names exist in both languages too (`red` / `piros`, …), also accent-insensitive.

## Experience

- One screen: the editor on the left, the drawing on the right, a Run button
  (Ctrl+Enter), and a status line for messages. On a narrow screen, the panes stack.
- Error messages say what went wrong and where (line number) in the UI language, in a
  child's vocabulary: "I don't know how to *fdd*. Did you mean *fd*?" rather than
  "unknown token".
- A reference page lists every command with both names, a one-line description and an
  example, generated from the command table.
- An example gallery gives children something to start from: square, star, spiral,
  flower, fractal tree.

## Technical design

```
source ─► lexer.js ─► parser.js ─► interpreter.js ─► { turtle, segments, error }
                         ▲               │                      │
                    commands.js      turtle.js              render.js ─► <canvas>
```

- Plain ES modules under `src/`, loaded by `index.html`; tests with `node --test` (Node 22+).
- `src/commands.js` is the single source of truth for primitives: English and Hungarian
  names, inputs and their types, docs in both languages, an example. The parser, the
  reference docs and the language switch all read it. No command name is hard-coded
  anywhere else.
- Everything except the canvas renderer and the UI wiring is pure and runs in Node: no DOM,
  no globals. `run(source)` returns `{ turtle, segments, error }`.
- User mistakes are `LogoError`s with a `code`, `params` and a `line`/`col`, never plain
  `Error`s; `run()` returns them instead of throwing. A syntax error means nothing runs; a
  runtime error keeps what was drawn before it.
- Logo coordinates: origin in the centre, y grows upwards, heading 0 is north and grows
  clockwise, in degrees. One turtle step is one CSS pixel.

## Quality

- Red-green TDD for every issue; tests go through `run()` and assert on segments, turtle
  state and error codes, never on pixels.
- Every example in the gallery and in the command table must run without errors; a test
  checks this.
- Each issue is reviewed by a second model (Codex CLI) before it is pushed.

## Later

Lists and words (`first`, `butfirst`, `sentence`, `item`, `output`), `label` for text on
the drawing, filled shapes, multiple turtles, saving the drawing history as an animation.
