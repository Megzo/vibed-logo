// run(source, { bounds }) executes a whole program from a clean state and returns
// { turtle, segments, error }. It never throws for user mistakes: a LogoError comes back
// in `error`. `bounds` ({ width, height } in steps, centred on the origin) is the fence:
// the visible canvas, which the turtle cannot leave. Without it the turtle is not fenced.
// `maxSteps` is the step budget: a program that makes more primitive calls than this stops
// with a tooLong error, keeping what it drew, so an endless loop cannot freeze the page.
//
// Values: numbers are JS numbers, quoted words strings without their quote, lists are
// arrays of their items (nested lists are arrays too; a quoted word in a list keeps its
// quote, as in UCBLogo). A command runs an instruction list it was given with
// ctx.runList(list).

import { LogoError } from './errors.js';
import { tokenize } from './lexer.js';
import { parse } from './parser.js';
import { createTurtle } from './turtle.js';

// Each input type: how to recognise a value of it, and the error code for one that is not.
const inputTypes = {
  number: { check: (value) => typeof value === 'number', code: 'wrongInputType' },
  word: { check: (value) => typeof value === 'string', code: 'wrongInputType' },
  list: { check: (value) => Array.isArray(value), code: 'notAList' },
};

// A value as the user would write it: a word with its quote, a list in [ ].
function formatValue(value) {
  return typeof value === 'string' ? `"${value}` : formatItem(value);
}
function formatItem(value) {
  if (Array.isArray(value)) return `[${value.map(formatItem).join(' ')}]`;
  return String(value);
}

function evaluate(node, ctx) {
  switch (node.type) {
    case 'number':
    case 'quoted':
      return node.value;
    case 'list': {
      // A list is built once per run and the same value reused each time it is reached, so
      // a loop that hands a big list on does not copy it every round. Lists are never
      // changed, so sharing the value is safe.
      let value = ctx.lists.get(node);
      if (!value) {
        value = node.items.map((item) => {
          if (item.type === 'list') return evaluate(item, ctx);
          return item.type === 'quoted' ? `"${item.value}` : item.value;
        });
        if (node.body) ctx.bodies.set(value, node.body);
        ctx.lists.set(node, value);
      }
      return value;
    }
    case 'call': {
      // Every primitive call is a step; a program over its budget is stopped here.
      if (++ctx.steps > ctx.maxSteps) throw new LogoError('tooLong', {}, node.line, node.col);
      const args = node.args.map((arg, i) => {
        const value = evaluate(arg, ctx);
        const expected = node.command.inputs[i].type;
        const { check, code } = inputTypes[expected];
        if (!check(value)) {
          throw new LogoError(
            code,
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
        // A command reports its own mistakes without a position: they belong to the call,
        // and get its position and its name as written.
        if (err instanceof LogoError && err.line === null) {
          throw new LogoError(err.code, { name: node.name, ...err.params }, node.line, node.col);
        }
        throw err;
      }
    }
  }
}

export const defaultMaxSteps = 1_000_000;

export function run(source, { bounds = null, maxSteps = defaultMaxSteps } = {}) {
  const ctx = {
    turtle: createTurtle(),
    segments: [],
    bounds,
    // The primitive calls made so far, and how many the program may make.
    steps: 0,
    maxSteps,
    // The counts of the repeats being run, innermost last.
    repcounts: [],
    // The value of each list node, built the first time it is reached.
    lists: new Map(),
    // The parsed instructions of each instruction list value, for runList().
    bodies: new WeakMap(),
    runList(list) {
      for (const instruction of ctx.bodies.get(list)) evaluate(instruction, ctx);
    },
  };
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
