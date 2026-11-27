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

import { forward } from './turtle.js';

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
