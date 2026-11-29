// The single source of truth for primitives. The parser, the reference docs and the
// language switch all read this table; no command name is hard-coded anywhere else.
//
// Each entry:
//   id       stable identifier (the main English name)
//   names    { en: [...], hu: [...] }, the first name of each list is the main one
//   inputs   [{ name: { en, hu }, type }], type is 'number' for now
//   outputs  true if the command reports a value (can be used as an input)
//   doc      { en, hu }, one line each
//   example  { en, hu }, a short program in each language that runs without errors
//   run      (ctx, args) => value, ctx is { turtle, segments }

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
