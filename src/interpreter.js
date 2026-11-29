// run(source, { bounds, maxSteps, maxOutput }) executes a whole program from a clean state
// and returns { turtle, segments, output, error }: `output` is the lines the program
// printed, as strings. It never throws for user mistakes: a LogoError comes back in
// `error`. `bounds` ({ width, height } in steps, centred on the origin) is the fence:
// the visible canvas, which the turtle cannot leave. Without it the turtle is not fenced.
// `maxSteps` is the step budget: a program that makes more steps (primitive calls,
// arithmetic operations and negations) than this stops with a tooLong error, keeping what
// it drew, so an endless loop or a huge sum in a long loop cannot freeze the page.
// `maxOutput` is the output budget: the characters the program may print, each line
// counting one more for its line break. The print over it is a tooMuchOutput error, keeping
// the lines before it, so the page never has to show more than that. Procedure calls and
// the instruction lists they run nest at most `maxRunDepth` deep (tooDeep), so runaway
// recursion never overflows the JavaScript stack.
//
// Values: numbers are JS numbers, quoted words strings without their quote, lists are
// arrays of their items (nested lists are arrays too; a quoted word in a list keeps its
// quote, as in UCBLogo). A command runs an instruction list it was given with
// ctx.runList(list), a procedure runs through ctx.runProcedure(), and `stop` ends the
// procedure it is in with ctx.stop(). Variables are kept in ctx.variables, by their folded name (see
// foldName() in commands.js), so :SZÁM, :szam and :szám are one variable.

import { foldName } from './commands.js';
import { LogoError } from './errors.js';
import { tokenize } from './lexer.js';
import { parse } from './parser.js';
import { createTurtle } from './turtle.js';

// Each input type: how to recognise a value of it, and the error code for one that is not.
const inputTypes = {
  // A procedure's input: any value.
  any: { check: () => true, code: 'wrongInputType' },
  number: { check: (value) => typeof value === 'number', code: 'wrongInputType' },
  word: { check: (value) => typeof value === 'string', code: 'wrongInputType' },
  // An instruction list: a list from the source with a parsed body (see parser.js). The
  // parser gives one to every list that can reach a list input, so this is a safety net.
  list: { check: (value, ctx) => ctx.bodies.has(value), code: 'notAList' },
  numberOrWord: {
    check: (value) => typeof value === 'number' || typeof value === 'string',
    code: 'wrongInputType',
  },
};

const arithmetic = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
};

// The value of an operand of the operator `name`, which must be a (finite) number.
function numberOperand(node, name, ctx) {
  const value = evaluate(node, ctx);
  if (typeof value !== 'number') {
    throw new LogoError(
      'wrongInputType',
      { name, value: formatValue(value), expected: 'number' },
      node.line,
      node.col,
    );
  }
  // A literal too big to be a number is Infinity: computing with it would hide that.
  if (!Number.isFinite(value)) throw new LogoError('numberTooBig', {}, node.line, node.col);
  return value;
}

// A value as the user would write it: a word with its quote, a list in [ ].
function formatValue(value) {
  return typeof value === 'string' ? `"${value}` : formatItem(value);
}
function formatItem(value) {
  if (Array.isArray(value)) return `[${value.map(formatItem).join(' ')}]`;
  return String(value);
}

// The text of a word or number token as an item of a list value.
const itemPrefix = { quoted: '"', variable: ':' };

// Every primitive call, arithmetic operation and negation is a step; a program over its
// budget is stopped at the step that goes over it.
function step(ctx, line, col) {
  if (++ctx.steps > ctx.maxSteps) throw new LogoError('tooLong', {}, line, col);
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
          return item.type in itemPrefix ? `${itemPrefix[item.type]}${item.value}` : item.value;
        });
        if (node.body) ctx.bodies.set(value, node.body);
        ctx.lists.set(node, value);
      }
      return value;
    }
    case 'variable': {
      const key = foldName(node.name);
      if (!ctx.variables.has(key)) {
        throw new LogoError('unsetVariable', { name: node.name }, node.line, node.col);
      }
      return ctx.variables.get(key);
    }
    case 'negate': {
      const value = numberOperand(node.operand, '-', ctx);
      step(ctx, node.line, node.col);
      return node.count % 2 === 1 ? -value : value;
    }
    case 'infix': {
      let value = numberOperand(node.first, node.rest[0].op, ctx);
      for (const { op, operand, line, col } of node.rest) {
        const right = numberOperand(operand, op, ctx);
        step(ctx, line, col);
        if (op === '/' && right === 0) throw new LogoError('divideByZero', { name: op }, line, col);
        value = arithmetic[op](value, right);
        if (!Number.isFinite(value)) throw new LogoError('numberTooBig', {}, line, col);
      }
      return value;
    }
    case 'call': {
      step(ctx, node.line, node.col);
      const args = node.args.map((arg, i) => {
        const value = evaluate(arg, ctx);
        const expected = node.command.inputs[i].type;
        const { check, code } = inputTypes[expected];
        if (!check(value, ctx)) {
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
        return node.command.run(ctx, args, node);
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

// Thrown by `stop` and caught by the procedure it stops. It is not an Error: it never
// leaves run(), because stop outside a procedure is a notInProcedure error.
const stopSignal = Object.freeze({ stop: true });

// How many procedure calls and instruction lists may run inside each other. Each one
// recurses in JavaScript, so a deeper run (runaway recursion) is a tooDeep error well
// before the JavaScript stack overflows. An engine whose stack is too small even for that
// overflows first: run() turns that into tooDeep too (see isStackOverflow()).
export const maxRunDepth = 500;

// Whether `err` is the engine's stack overflow: a RangeError in V8 and JavaScriptCore, an
// InternalError in SpiderMonkey. Other RangeErrors are bugs and are not caught.
function isStackOverflow(err) {
  return (
    (err instanceof RangeError || err?.name === 'InternalError') &&
    /call stack|too much recursion/i.test(err.message)
  );
}

export const defaultMaxSteps = 1_000_000;
export const defaultMaxOutput = 1_000_000;

export function run(source, { bounds = null, maxSteps = defaultMaxSteps, maxOutput = defaultMaxOutput } = {}) {
  const ctx = {
    turtle: createTurtle(),
    segments: [],
    // The lines printed so far, how many characters they take (each with its line break),
    // and how many they may take.
    output: [],
    outputSize: 0,
    maxOutput,
    // Prints a line, or stops the program when it would go over the output budget.
    print(line) {
      if (ctx.outputSize + line.length + 1 > ctx.maxOutput) throw new LogoError('tooMuchOutput');
      ctx.outputSize += line.length + 1;
      ctx.output.push(line);
    },
    // The value of each variable, by its folded name.
    variables: new Map(),
    bounds,
    // The steps made so far, and how many the program may make.
    steps: 0,
    maxSteps,
    // The counts of the repeats being run, innermost last.
    repcounts: [],
    // The value of each list node, built the first time it is reached.
    lists: new Map(),
    // The parsed instructions of each instruction list value, for runList().
    bodies: new WeakMap(),
    // How many procedure calls and instruction lists are running inside each other, and
    // how many of them are procedure calls.
    depth: 0,
    procedureDepth: 0,
    runList(list) {
      enter();
      try {
        for (const instruction of ctx.bodies.get(list)) evaluate(instruction, ctx);
      } finally {
        ctx.depth--;
      }
    },
    // The innermost procedure call an error came out of, the position for a stack overflow.
    errorCall: null,
    // Runs a procedure with its inputs bound to `args`, for the call node `call`. Scope is
    // dynamic, as in UCBLogo: an input is a variable while the procedure runs, also for the
    // procedures it calls, and the variable gets back the value it had (or has none again)
    // when it ends.
    runProcedure(procedure, args, call) {
      enter();
      ctx.procedureDepth++;
      const { variables } = ctx;
      const saved = procedure.inputs.map(({ name }, i) => {
        const key = foldName(name);
        const had = variables.has(key);
        const old = variables.get(key);
        variables.set(key, args[i]);
        return { key, had, old };
      });
      try {
        for (const instruction of procedure.body) evaluate(instruction, ctx);
      } catch (err) {
        if (err === stopSignal) return;
        // Only an assignment: near a stack overflow, a function call here could overflow too.
        ctx.errorCall ??= call;
        throw err;
      } finally {
        for (const { key, had, old } of saved.reverse()) {
          if (had) variables.set(key, old);
          else variables.delete(key);
        }
        ctx.procedureDepth--;
        ctx.depth--;
      }
    },
    stop() {
      if (ctx.procedureDepth === 0) throw new LogoError('notInProcedure');
      throw stopSignal;
    },
  };
  // One level deeper into procedure calls and instruction lists.
  function enter() {
    if (ctx.depth === maxRunDepth) throw new LogoError('tooDeep');
    ctx.depth++;
  }
  let error = null;
  try {
    // A syntax error means nothing runs; a runtime error keeps what was drawn before it.
    const program = parse(tokenize(source));
    for (const instruction of program) evaluate(instruction, ctx);
  } catch (err) {
    if (err instanceof LogoError) error = err;
    else if (isStackOverflow(err)) {
      // The stack was too small for maxRunDepth: tooDeep at the procedure call that was
      // running, keeping what was drawn and printed.
      const call = ctx.errorCall;
      error = new LogoError('tooDeep', call ? { name: call.name } : {}, call?.line ?? null, call?.col ?? null);
    } else throw err;
  }
  return { turtle: ctx.turtle, segments: ctx.segments, output: ctx.output, error };
}
