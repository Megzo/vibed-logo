// run(source, { bounds }) executes a whole program from a clean state and returns
// { turtle, segments, error }. It never throws for user mistakes: a LogoError comes back
// in `error`. `bounds` ({ width, height } in steps, centred on the origin) is the fence:
// the visible canvas, which the turtle cannot leave. Without it the turtle is not fenced.
//
// Values: numbers are JS numbers, lists are arrays of their items.

import { LogoError } from './errors.js';
import { tokenize } from './lexer.js';
import { parse } from './parser.js';
import { createTurtle } from './turtle.js';

const typeChecks = {
  number: (value) => typeof value === 'number',
};

function formatValue(value) {
  if (Array.isArray(value)) return `[${value.map(formatValue).join(' ')}]`;
  return String(value);
}

function evaluate(node, ctx) {
  switch (node.type) {
    case 'number':
      return node.value;
    case 'list':
      return node.items.map((token) => token.value);
    case 'call': {
      const args = node.args.map((arg, i) => {
        const value = evaluate(arg, ctx);
        const expected = node.command.inputs[i].type;
        if (!typeChecks[expected](value)) {
          throw new LogoError(
            'wrongInputType',
            { name: node.name, value: formatValue(value), expected },
            arg.line,
            arg.col,
          );
        }
        return value;
      });
      try {
        return node.command.run(ctx, args);
      } catch (err) {
        // A command reports its own mistakes without a position: they belong to the call.
        if (err instanceof LogoError && err.line === null) {
          err.line = node.line;
          err.col = node.col;
        }
        throw err;
      }
    }
  }
}

export function run(source, { bounds = null } = {}) {
  const ctx = { turtle: createTurtle(), segments: [], bounds };
  let error = null;
  try {
    // A syntax error means nothing runs; a runtime error keeps what was drawn before it.
    const program = parse(tokenize(source));
    for (const instruction of program) evaluate(instruction, ctx);
  } catch (err) {
    if (!(err instanceof LogoError)) throw err;
    error = err;
  }
  return { turtle: ctx.turtle, segments: ctx.segments, error };
}
