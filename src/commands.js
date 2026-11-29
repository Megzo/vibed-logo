// The single source of truth for primitives. The parser, the reference docs and the
// language switch all read this table; no command name is hard-coded anywhere else.
//
// Each entry:
//   id       stable identifier (the main English name)
//   group    the group of the reference it is listed in (`groups` in reference.js):
//            'movement', 'pen', 'control', 'variables', 'procedures' or 'other'
//   names    { en: [...], hu: [...] }, the first name of each list is the main one
//   inputs   [{ name: { en, hu }, type }], type is 'number', 'word' (a quoted word, "red),
//            'numberOrWord' (either), 'boolean' (the word true or false, see trueWord) or
//            'list'; a literal list given to a 'list' input is an instruction list (see
//            parser.js)
//   outputs  true if the command reports a value (can be used as an input)
//   doc      { en, hu }, one line each
//   example  { en, hu }, a short program in each language that runs without errors
//   run      (ctx, args, call) => value, ctx is { turtle, segments, output, variables, bounds,
//            repcounts, random, runList, runProcedure, stop }, `call` the call node being
//            run; ctx.random() gives a number from 0 up to (not including) 1
//
// `to` and `end` are keywords, not commands: the parser reads a definition from `to` to
// `end` (see parser.js), so their `run` is never called and `to` lists no inputs.

import { colors } from './colors.js';
import { LogoError } from './errors.js';
import { back, clearScreen, forward, home, left, setPenSize, turn } from './turtle.js';

export const commands = [
  {
    id: 'forward',
    group: 'movement',
    names: { en: ['forward', 'fd'], hu: ['előre', 'e'] },
    inputs: [{ name: { en: 'distance', hu: 'távolság' }, type: 'number' }],
    outputs: false,
    doc: {
      en: 'Moves the turtle forward by the given number of steps.',
      hu: 'A teknőc előre megy a megadott számú lépést.',
    },
    example: { en: 'fd 100', hu: 'előre 100' },
    run: (ctx, [distance]) => forward(ctx, distance),
  },
  {
    id: 'back',
    group: 'movement',
    names: { en: ['back', 'bk'], hu: ['hátra', 'h'] },
    inputs: [{ name: { en: 'distance', hu: 'távolság' }, type: 'number' }],
    outputs: false,
    doc: {
      en: 'Moves the turtle backward by the given number of steps, without turning it.',
      hu: 'A teknőc hátrafelé megy a megadott számú lépést, nem fordul meg.',
    },
    example: { en: 'bk 100', hu: 'hátra 100' },
    run: (ctx, [distance]) => back(ctx, distance),
  },
  {
    id: 'right',
    group: 'movement',
    names: { en: ['right', 'rt'], hu: ['jobbra', 'j'] },
    inputs: [{ name: { en: 'degrees', hu: 'fok' }, type: 'number' }],
    outputs: false,
    doc: {
      en: 'Turns the turtle right (clockwise) by the given number of degrees.',
      hu: 'A teknőc jobbra fordul (az óramutató járásával egyezően) a megadott fokkal.',
    },
    example: { en: 'rt 90 fd 50', hu: 'jobbra 90 előre 50' },
    run: (ctx, [degrees]) => turn(ctx, degrees),
  },
  {
    id: 'left',
    group: 'movement',
    names: { en: ['left', 'lt'], hu: ['balra', 'b'] },
    inputs: [{ name: { en: 'degrees', hu: 'fok' }, type: 'number' }],
    outputs: false,
    doc: {
      en: 'Turns the turtle left (counter-clockwise) by the given number of degrees.',
      hu: 'A teknőc balra fordul (az óramutató járásával ellentétesen) a megadott fokkal.',
    },
    example: { en: 'lt 90 fd 50', hu: 'balra 90 előre 50' },
    run: (ctx, [degrees]) => left(ctx, degrees),
  },
  {
    id: 'home',
    group: 'movement',
    names: { en: ['home'], hu: ['haza'] },
    inputs: [],
    outputs: false,
    doc: {
      en: 'Sends the turtle back to the middle, facing up. With the pen down, it draws a line on its way.',
      hu: 'A teknőc visszamegy középre, és felfelé fordul. Ha a toll lent van, közben vonalat húz.',
    },
    example: { en: 'rt 90 fd 100 home', hu: 'jobbra 90 előre 100 haza' },
    run: (ctx) => home(ctx),
  },
  {
    id: 'clearscreen',
    group: 'other',
    names: { en: ['clearscreen', 'cs'], hu: ['törölképernyő', 'tk'] },
    inputs: [],
    outputs: false,
    doc: {
      en: 'Erases the drawing and sends the turtle back to the middle, facing up.',
      hu: 'Letörli a rajzot, a teknőc visszamegy középre, és felfelé fordul.',
    },
    example: { en: 'rt 90 fd 100 cs fd 50', hu: 'jobbra 90 előre 100 tk előre 50' },
    run: (ctx) => clearScreen(ctx),
  },
  {
    id: 'hideturtle',
    group: 'other',
    names: { en: ['hideturtle', 'ht'], hu: ['elrejt'] },
    inputs: [],
    outputs: false,
    doc: {
      en: 'Hides the turtle. It still moves and draws.',
      hu: 'Elrejti a teknőcöt. Továbbra is mozog és rajzol.',
    },
    example: { en: 'fd 100 ht', hu: 'előre 100 elrejt' },
    run: ({ turtle }) => {
      turtle.visible = false;
    },
  },
  {
    id: 'showturtle',
    group: 'other',
    names: { en: ['showturtle', 'st'], hu: ['megmutat'] },
    inputs: [],
    outputs: false,
    doc: {
      en: 'Shows the turtle again after it was hidden.',
      hu: 'Újra megmutatja a teknőcöt, ha el volt rejtve.',
    },
    example: { en: 'ht fd 100 st', hu: 'elrejt előre 100 megmutat' },
    run: ({ turtle }) => {
      turtle.visible = true;
    },
  },
  {
    id: 'repeat',
    group: 'control',
    names: { en: ['repeat'], hu: ['ismételd', 'ism'] },
    inputs: [
      { name: { en: 'times', hu: 'hányszor' }, type: 'number' },
      { name: { en: 'instructions', hu: 'utasítások' }, type: 'list' },
    ],
    outputs: false,
    doc: {
      en: 'Runs the instructions in the [ ] the given number of times.',
      hu: 'A [ ] közötti utasításokat a megadott számszor végrehajtja.',
    },
    example: { en: 'repeat 4 [fd 100 rt 90]', hu: 'ismételd 4 [előre 100 jobbra 90]' },
    // A count that is not whole runs the list as many whole times as fit, a count below 1
    // not at all. An empty list does nothing however often it runs, so it is not run: a
    // huge count would loop without a single call to count against the step budget.
    run: (ctx, [times, list]) => {
      if (list.length === 0) return;
      const { repcounts } = ctx;
      repcounts.push(0);
      try {
        for (let count = 1; count <= times; count++) {
          repcounts[repcounts.length - 1] = count;
          ctx.runList(list);
        }
      } finally {
        repcounts.pop();
      }
    },
  },
  {
    id: 'repcount',
    group: 'control',
    names: { en: ['repcount'], hu: ['ismszám'] },
    inputs: [],
    outputs: true,
    doc: {
      en: 'Gives back which round of the innermost repeat is running: 1, 2, 3, ...',
      hu: 'Megadja, hányadik körénél tart a legbelső ismételd: 1, 2, 3, ...',
    },
    example: { en: 'repeat 50 [fd repcount rt 90]', hu: 'ismételd 50 [előre ismszám jobbra 90]' },
    run: ({ repcounts }) => {
      if (repcounts.length === 0) throw new LogoError('notInRepeat');
      return repcounts.at(-1);
    },
  },
  {
    id: 'penup',
    group: 'pen',
    names: { en: ['penup', 'pu'], hu: ['tollatfel', 'tf'] },
    inputs: [],
    outputs: false,
    doc: {
      en: 'Lifts the pen: the turtle moves without drawing.',
      hu: 'Felemeli a tollat: a teknőc rajzolás nélkül mozog.',
    },
    example: { en: 'fd 50 pu fd 50 pd fd 50', hu: 'előre 50 tollatfel előre 50 tollatle előre 50' },
    run: ({ turtle }) => {
      turtle.penDown = false;
    },
  },
  {
    id: 'pendown',
    group: 'pen',
    names: { en: ['pendown', 'pd'], hu: ['tollatle', 'tl'] },
    inputs: [],
    outputs: false,
    doc: {
      en: 'Puts the pen down: the turtle draws again as it moves.',
      hu: 'Leteszi a tollat: a teknőc újra rajzol, amikor mozog.',
    },
    example: { en: 'pu fd 50 pd fd 50', hu: 'tollatfel előre 50 tollatle előre 50' },
    run: ({ turtle }) => {
      turtle.penDown = true;
    },
  },
  {
    id: 'setpensize',
    group: 'pen',
    names: { en: ['setpensize'], hu: ['tollvastagság', 'tv'] },
    inputs: [{ name: { en: 'size', hu: 'vastagság' }, type: 'number' }],
    outputs: false,
    doc: {
      en: 'Sets how thick the lines are that the turtle draws from now on (bigger than 0).',
      hu: 'Beállítja, milyen vastag vonalat húz ezután a teknőc (0-nál nagyobb szám).',
    },
    example: { en: 'setpensize 10 fd 100', hu: 'tollvastagság 10 előre 100' },
    run: (ctx, [size]) => setPenSize(ctx, size),
  },
  {
    id: 'setpencolor',
    group: 'pen',
    names: { en: ['setpencolor', 'setpc'], hu: ['tollszín', 'tsz'] },
    inputs: [{ name: { en: 'colour', hu: 'szín' }, type: 'word' }],
    outputs: false,
    doc: {
      en: 'Sets the colour of the lines the turtle draws from now on. For example: setpc "red',
      hu: 'Beállítja, milyen színű vonalat húz ezután a teknőc. Például: tsz "piros',
    },
    example: { en: 'fd 50 setpc "red fd 50', hu: 'előre 50 tollszín "piros előre 50' },
    run: ({ turtle }, [name]) => {
      const color = colorByName.get(foldName(name));
      if (!color) throw new LogoError('unknownColor', { color: name, colors: colorNames() });
      turtle.penColor = color.css;
    },
  },
  {
    id: 'make',
    group: 'variables',
    names: { en: ['make'], hu: ['legyen'] },
    inputs: [
      { name: { en: 'name', hu: 'név' }, type: 'word' },
      { name: { en: 'value', hu: 'érték' }, type: 'numberOrWord' },
    ],
    outputs: false,
    doc: {
      en: 'Gives a variable a value. Then :name stands for that value. For example: make "side 50',
      hu: 'Értéket ad egy változónak. Ezután a :név ezt az értéket jelenti. Például: legyen "oldal 50',
    },
    example: {
      en: 'make "side 80 repeat 4 [fd :side rt 90]',
      hu: 'legyen "oldal 80 ismételd 4 [előre :oldal jobbra 90]',
    },
    // Variable names match like command names: :SZÁM, :szam and :szám are one variable.
    // A number too big to be one (a huge literal is Infinity) is not stored.
    run: ({ variables }, [name, value]) => {
      if (typeof value === 'number' && !Number.isFinite(value)) throw new LogoError('numberTooBig');
      variables.set(foldName(name), value);
    },
  },
  {
    id: 'print',
    group: 'other',
    names: { en: ['print', 'pr'], hu: ['kiír', 'ki'] },
    inputs: [{ name: { en: 'value', hu: 'érték' }, type: 'numberOrWord' }],
    outputs: false,
    doc: {
      en: 'Writes a number or a word on a new line of the output, under the program.',
      hu: 'Kiír egy számot vagy egy szót a kimenet egy új sorába, a program alá.',
    },
    example: { en: 'print 2 + 3 * 4', hu: 'kiír 2 + 3 * 4' },
    run: (ctx, [value]) => ctx.print(printed(value)),
  },
  {
    id: 'to',
    group: 'procedures',
    names: { en: ['to'], hu: ['tanuld'] },
    inputs: [],
    outputs: false,
    doc: {
      en: 'Teaches the turtle a new word: to name :input ... end. Then the name runs the instructions in between.',
      hu: 'Új szót tanít a teknőcnek: tanuld név :bemenet ... vége. Ezután a név végrehajtja a köztük lévő utasításokat.',
    },
    example: {
      en: 'to square :side repeat 4 [fd :side rt 90] end square 80',
      hu: 'tanuld négyzet :oldal ismételd 4 [előre :oldal jobbra 90] vége négyzet 80',
    },
    run: () => {},
  },
  {
    id: 'end',
    group: 'procedures',
    names: { en: ['end'], hu: ['vége'] },
    inputs: [],
    outputs: false,
    doc: {
      en: 'Ends the instructions of a new word started with to.',
      hu: 'Lezárja egy tanuld-dal kezdett új szó utasításait.',
    },
    example: {
      en: 'to triangle repeat 3 [fd 80 rt 120] end triangle',
      hu: 'tanuld háromszög ismételd 3 [előre 80 jobbra 120] vége háromszög',
    },
    run: () => {},
  },
  {
    id: 'stop',
    group: 'procedures',
    names: { en: ['stop'], hu: ['állj'] },
    inputs: [],
    outputs: false,
    doc: {
      en: 'Stops the procedure it is in right away: the instructions after it do not run.',
      hu: 'Azonnal leállítja az eljárást, amelyben van: az utána következő utasítások nem futnak le.',
    },
    example: {
      en: 'to line fd 50 stop fd 50 end line',
      hu: 'tanuld vonal előre 50 állj előre 50 vége vonal',
    },
    run: (ctx) => ctx.stop(),
  },
  {
    id: 'if',
    group: 'control',
    names: { en: ['if'], hu: ['ha'] },
    inputs: [
      { name: { en: 'condition', hu: 'feltétel' }, type: 'boolean' },
      { name: { en: 'instructions', hu: 'utasítások' }, type: 'list' },
    ],
    outputs: false,
    doc: {
      en: 'Runs the instructions in the [ ] only if the condition is true. For example: if :n < 5 [stop]',
      hu: 'A [ ] közötti utasításokat csak akkor hajtja végre, ha a feltétel igaz. Például: ha :n < 5 [állj]',
    },
    example: {
      en: 'if 2 > 1 [fd 100] if 1 > 2 [rt 90 fd 100]',
      hu: 'ha 2 > 1 [előre 100] ha 1 > 2 [jobbra 90 előre 100]',
    },
    run: (ctx, [condition, list]) => {
      if (isTrue(condition)) ctx.runList(list);
    },
  },
  {
    id: 'ifelse',
    group: 'control',
    names: { en: ['ifelse'], hu: ['hakülönben'] },
    inputs: [
      { name: { en: 'condition', hu: 'feltétel' }, type: 'boolean' },
      { name: { en: 'if true', hu: 'ha igaz' }, type: 'list' },
      { name: { en: 'if false', hu: 'ha hamis' }, type: 'list' },
    ],
    outputs: false,
    doc: {
      en: 'Runs the instructions in the first [ ] if the condition is true, and the ones in the second [ ] if it is false.',
      hu: 'Ha a feltétel igaz, az első [ ] közötti utasításokat hajtja végre, ha hamis, a második [ ] közöttieket.',
    },
    example: {
      en: 'ifelse 1 > 2 [lt 90 fd 100] [rt 90 fd 100]',
      hu: 'hakülönben 1 > 2 [balra 90 előre 100] [jobbra 90 előre 100]',
    },
    run: (ctx, [condition, ifTrue, ifFalse]) => ctx.runList(isTrue(condition) ? ifTrue : ifFalse),
  },
  {
    id: 'random',
    group: 'other',
    names: { en: ['random'], hu: ['véletlen'] },
    inputs: [{ name: { en: 'limit', hu: 'határ' }, type: 'number' }],
    outputs: true,
    doc: {
      en: 'Gives back a whole number picked by chance, from 0 up to one less than the given number.',
      hu: 'Véletlenszerűen választ egy egész számot 0-tól a megadott számnál eggyel kisebbig.',
    },
    example: { en: 'repeat 20 [fd random 100 rt 90]', hu: 'ismételd 20 [előre véletlen 100 jobbra 90]' },
    // As in UCBLogo, the limit must be a whole number bigger than 0. The numbers come from
    // ctx.random (see run() in interpreter.js), so a test can make them the same each run.
    run: (ctx, [limit]) => {
      if (!Number.isFinite(limit)) throw new LogoError('numberTooBig');
      if (!Number.isInteger(limit) || limit < 1) throw new LogoError('notPositiveWhole', { value: limit });
      return Math.min(limit - 1, Math.floor(ctx.random() * limit));
    },
  },
];

// The syntax forms that are not commands, for the reference: written like commands (`id`,
// `group`, `names`, `doc`, `example`), but never looked up or run. A name here is how the
// form is written, so `[ ]` and `+` are the same in both languages.
export const syntaxForms = [
  {
    id: 'variable',
    group: 'variables',
    names: { en: [':name'], hu: [':név'] },
    doc: {
      en: 'A colon before a name stands for the value of the variable with that name. Give it one with make.',
      hu: 'A név előtti kettőspont annak a változónak az értékét jelenti, amelynek ez a neve. Értéket a legyen ad neki.',
    },
    example: {
      en: 'make "side 60 repeat 4 [fd :side rt 90]',
      hu: 'legyen "oldal 60 ismételd 4 [előre :oldal jobbra 90]',
    },
  },
  {
    id: 'quotedWord',
    group: 'variables',
    names: { en: ['"word'], hu: ['"szó'] },
    doc: {
      en: 'A quote mark before a word makes it a word, not a command: a colour, or the name of a variable. It ends at a space or a bracket.',
      hu: 'A szó előtti idézőjeltől a szó csak szó lesz, nem parancs: egy szín, vagy egy változó neve. A szóköznél vagy egy zárójelnél ér véget.',
    },
    example: { en: 'setpc "blue fd 100', hu: 'tollszín "kék előre 100' },
  },
  {
    id: 'list',
    group: 'control',
    names: { en: ['[ ]'], hu: ['[ ]'] },
    doc: {
      en: 'Square brackets hold a list of instructions for repeat, if and ifelse to run.',
      hu: 'A szögletes zárójelek közé írt utasításokat az ismételd, a ha és a hakülönben hajtja végre.',
    },
    example: { en: 'repeat 3 [fd 80 rt 120]', hu: 'ismételd 3 [előre 80 jobbra 120]' },
  },
  {
    id: 'arithmetic',
    group: 'other',
    names: { en: ['+', '-', '*', '/'], hu: ['+', '-', '*', '/'] },
    doc: {
      en: 'Adds, subtracts, multiplies and divides numbers. * and / are worked out before + and -.',
      hu: 'Összead, kivon, szoroz és oszt. A * és a / előbb számolódik ki, mint a + és a -.',
    },
    example: { en: 'fd 20 * 3 + 10 rt 180 / 2 fd 100 - 30', hu: 'előre 20 * 3 + 10 jobbra 180 / 2 előre 100 - 30' },
  },
  {
    id: 'comparison',
    group: 'control',
    names: { en: ['=', '<', '>'], hu: ['=', '<', '>'] },
    doc: {
      en: 'Compares two things. = tells if they are equal: words, numbers or lists. < and > tell which number is smaller or bigger: they only take numbers. The answer is true or false, for if and ifelse.',
      hu: 'Összehasonlít két dolgot. Az = megmondja, egyenlők-e: szavak, számok vagy listák. A < és a > megmondja, melyik szám kisebb vagy nagyobb: ezek csak számot kapnak. A válasz igaz (true) vagy hamis (false), a ha és a hakülönben számára.',
    },
    example: {
      en: 'make "n 7 ifelse :n > 5 [fd 100] [fd 20] print 2 = 3',
      hu: 'legyen "n 7 hakülönben :n > 5 [előre 100] [előre 20] kiír 2 = 3',
    },
  },
  {
    id: 'parentheses',
    group: 'other',
    names: { en: ['( )'], hu: ['( )'] },
    doc: {
      en: 'What is in round brackets is worked out first.',
      hu: 'Ami kerek zárójelben van, az számolódik ki először.',
    },
    example: { en: 'print (2 + 3) * 4 fd (10 + 20) * 3', hu: 'kiír (2 + 3) * 4 előre (10 + 20) * 3' },
  },
  {
    id: 'comment',
    group: 'other',
    names: { en: [';'], hu: [';'] },
    doc: {
      en: 'Everything after a semicolon, up to the end of the line, is a note for people: the turtle skips it.',
      hu: 'A pontosvessző után a sor végéig minden megjegyzés az embereknek: a teknőc átugorja.',
    },
    example: { en: 'fd 100 ; a line upwards', hu: 'előre 100 ; egy vonal felfelé' },
  },
];

// The words a condition is made of: comparisons report them, and if and ifelse take them,
// in any case ("TRUE works too), as in UCBLogo.
export const trueWord = 'true';
export const falseWord = 'false';
export const isBoolean = (value) =>
  typeof value === 'string' && [trueWord, falseWord].includes(value.toLowerCase());
const isTrue = (value) => value.toLowerCase() === trueWord;

// How a number or word is printed: a word as it is, without its quote, and a number as
// UCBLogo prints it, to 15 significant digits without trailing zeros, so 0.1 + 0.2 prints
// 0.3 and 1e21 prints 1e+21. Only the printed text is rounded, the value is not, and the
// text is never turned back into a number: the biggest number would round up to Infinity.
function printed(value) {
  if (typeof value === 'string') return value;
  if (!Number.isFinite(value)) throw new LogoError('numberTooBig');
  const [digits, exponent = ''] = value.toPrecision(15).split('e');
  const trimmed = digits.includes('.') ? digits.replace(/\.?0+$/, '') : digits;
  return exponent ? `${trimmed}e${exponent}` : trimmed;
}

// Names match case- and accent-insensitively: ELŐRE, elöre and elore are all előre.
export function foldName(name) {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

const byName = new Map();
for (const command of commands) {
  for (const name of [...command.names.en, ...command.names.hu]) {
    byName.set(foldName(name), command);
  }
}

// Colour names match like command names: PIROS and zold are piros and zöld.
const colorByName = new Map();
for (const color of colors) {
  for (const name of Object.values(color.names)) colorByName.set(foldName(name), color);
}
// The valid names in each language, for the unknownColor error to list: new lists for each
// error, so changing one error's params cannot change another's.
const colorNames = () => ({
  en: colors.map((color) => color.names.en),
  hu: colors.map((color) => color.names.hu),
});

export function lookup(name) {
  return byName.get(foldName(name)) ?? null;
}

// Every name of every primitive, as the table writes it, with its folded code points and
// the languages it is a name in.
const spelled = (name, languages = []) => ({ name, chars: [...foldName(name)], languages });
const primitiveNames = commands.flatMap((command) => {
  const all = [...new Set([...command.names.en, ...command.names.hu])];
  return all.map((name) => spelled(name, ['en', 'hu'].filter((lang) => command.names[lang].includes(name))));
});
const languagesByName = new Map(primitiveNames.map(({ chars, languages }) => [chars.join(''), languages]));

// The language a word is a primitive's name in, 'en' or 'hu', or null if it is no
// primitive's name or one in both languages.
export function nameLanguage(word) {
  const languages = languagesByName.get(foldName(word));
  return languages?.length === 1 ? languages[0] : null;
}

// How many mistakes turn the code points `a` into `b`, if at most `limit`, else limit + 1: a
// letter added, dropped, changed, or two neighbours swapped each count one (optimal string
// alignment distance). Only the cells within `limit` of the diagonal can be that close, so
// each row computes just those, and a row with none that close ends the search: the time
// grows with the length times the limit, not the product of the lengths.
function distance(a, b, limit) {
  const n = a.length;
  const m = b.length;
  if (Math.abs(n - m) > limit) return limit + 1;
  const far = limit + 1;
  // Rows i - 2, i - 1 and i of the table, reused; a cell outside the band is `far`.
  let before = new Array(m + 1).fill(far);
  let previous = new Array(m + 1).fill(far);
  let row = new Array(m + 1).fill(far);
  for (let j = 0; j <= Math.min(m, limit); j++) previous[j] = j;
  for (let i = 1; i <= n; i++) {
    const low = Math.max(1, i - limit);
    const high = Math.min(m, i + limit);
    row[low - 1] = low === 1 ? i : far;
    if (high < m) row[high + 1] = far;
    let best = row[low - 1];
    for (let j = low; j <= high; j++) {
      let d = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2] + 1);
      row[j] = Math.min(d, far);
      if (row[j] < best) best = row[j];
    }
    if (best > limit) return far;
    [before, previous, row] = [previous, row, before];
  }
  return Math.min(previous[m], far);
}

// The primitive or procedure name closest to an unknown `name`, as it is written in the
// table or the definition, or null if none is close enough: a word of 3 to 5 letters may
// have one mistake, a longer one two, a shorter one none. Names are compared folded, so an
// accent or case variant is never a mistake. Every name of both languages is a candidate.
// Of equally close names, primitives come before procedures and the first in the table
// wins, but only among names of one language: when the closest primitive names are in
// both, those of `language` (the one the program uses, or null) are kept, and with no
// `language` to choose there is no suggestion.
export function closestName(name, procedureNames = [], language = null) {
  const chars = [...foldName(name)];
  const allowed = chars.length < 3 ? 0 : chars.length <= 5 ? 1 : 2;
  let closest = [];
  let bestDistance = allowed;
  for (const candidate of [...primitiveNames, ...[...procedureNames].map((name) => spelled(name))]) {
    if (Math.abs(candidate.chars.length - chars.length) > bestDistance) continue;
    const d = distance(chars, candidate.chars, bestDistance);
    if (d > bestDistance) continue;
    if (d < bestDistance) closest = [];
    bestDistance = d;
    closest.push(candidate);
  }
  const primitives = closest.filter((candidate) => candidate.languages.length > 0);
  if (primitives.length === 0) return closest[0]?.name ?? null;
  const inLanguage = primitives.filter((candidate) => candidate.languages.includes(language));
  const kept = inLanguage.length > 0 ? inLanguage : primitives;
  // One language all the kept names are in, or none.
  const shared = ['en', 'hu'].find((lang) => kept.every((candidate) => candidate.languages.includes(lang)));
  return shared ? kept[0].name : null;
}
