// The single source of truth for primitives. The parser, the reference docs and the
// language switch all read this table; no command name is hard-coded anywhere else.
//
// Each entry:
//   id       stable identifier (the main English name)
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
    names: { en: ['home'], hu: ['haza'] },
    inputs: [],
    outputs: false,
    doc: {
      en: 'Sends the turtle back to the middle, facing up, drawing a line on its way.',
      hu: 'A teknőc visszamegy középre, felfelé fordul, és közben vonalat húz.',
    },
    example: { en: 'rt 90 fd 100 home', hu: 'jobbra 90 előre 100 haza' },
    run: (ctx) => home(ctx),
  },
  {
    id: 'clearscreen',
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
