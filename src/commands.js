// The single source of truth for primitives. The parser, the reference docs and the
// language switch all read this table; no command name is hard-coded anywhere else.
//
// Each entry:
//   id       stable identifier (the main English name)
//   names    { en: [...], hu: [...] }, the first name of each list is the main one
//   inputs   [{ name: { en, hu }, type }], type is 'number' or 'list'; a literal list
//            given to a 'list' input is an instruction list (see parser.js)
//   outputs  true if the command reports a value (can be used as an input)
//   doc      { en, hu }, one line each
//   example  { en, hu }, a short program in each language that runs without errors
//   run      (ctx, args) => value, ctx is { turtle, segments, bounds, repcounts, runList }

import { LogoError } from './errors.js';
import { back, clearScreen, forward, home, left, turn } from './turtle.js';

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
];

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

export function lookup(name) {
  return byName.get(foldName(name)) ?? null;
}
