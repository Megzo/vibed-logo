// run(source, { bounds, maxSteps, maxOutput, random }) executes a whole program from a clean state
// and returns { turtle, segments, output, error, states }: `output` is the lines the program
// printed, as strings, and `states` the turtle after each change the drawing shows, to
// replay it (states.js). It never throws for user mistakes: a LogoError comes back in
// `error`. `bounds` ({ width, height } in steps, centred on the origin) is the fence:
// the visible canvas, which the turtle cannot leave. Without it the turtle is not fenced.
// `maxSteps` is the step budget: a program that makes more steps (primitive calls,
// arithmetic operations and negations) than this stops with a tooLong error, keeping what
// it drew, so an endless loop or a huge sum in a long loop cannot freeze the page.
// `maxOutput` is the output budget: the characters the program may print, each line
// counting one more for its line break. The print over it is a tooMuchOutput error, keeping
// the lines before it, so the page never has to show more than that. Procedure calls and
// the instruction lists they run nest at most `maxRunDepth` deep (tooDeep), so runaway
// recursion never overflows the JavaScript stack. `random` is where `random` gets its
// numbers: a function like Math.random (the default), so a test, or a rerun of the same
// drawing, can give it a seeded one (see seededRandom() in random.js).
//
// Values: numbers are JS numbers, quoted words strings without their quote, lists are
// arrays of their items (nested lists are arrays too; a quoted word in a list keeps its
// quote, as in UCBLogo). A command runs an instruction list it was given with
// ctx.runList(list), a procedure runs through ctx.runProcedure(), and `stop` ends the
// procedure it is in with ctx.stop(). Variables are kept in ctx.variables, by their folded name (see
// foldName() in commands.js), so :SZÁM, :szam and :szám are one variable.

import { falseWord, foldName, isBoolean, trueWord } from './commands.js';
import { LogoError } from './errors.js';
import { tokenize, wordNumber } from './lexer.js';
import { parse } from './parser.js';
import { createStates } from './states.js';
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
  // A condition: the word true or false, in any case.
  boolean: { check: (value) => isBoolean(value), code: 'notABoolean' },
  numberOrWord: {
    check: (value) => typeof value === 'number' || typeof value === 'string',
    code: 'wrongInputType',
  },
};

// The infix operators: what each takes on both sides, and what it gives back. Arithmetic
// takes numbers. The comparisons report the word true or false and, as in UCBLogo, take a
// word that looks like a number as that number (`"1.0 = 1`): `< >` take numbers, `=` any
// two values (see equal()).
const operators = {
  '+': { operands: 'number', apply: (a, b) => a + b },
  '-': { operands: 'number', apply: (a, b) => a - b },
  '*': { operands: 'number', apply: (a, b) => a * b },
  '/': { operands: 'number', apply: (a, b) => a / b },
  '<': { operands: 'numeric', apply: (a, b) => logoWord(a < b) },
  '>': { operands: 'numeric', apply: (a, b) => logoWord(a > b) },
  '=': { operands: 'any', apply: (a, b, ctx, line, col) => logoWord(equal(a, b, ctx, line, col)) },
};
const logoWord = (truth) => (truth ? trueWord : falseWord);

// The number a value is: a number, or a word that looks like one; else null.
function numberOf(value) {
  if (typeof value === 'number') return value;
  return typeof value === 'string' ? wordNumber(value) : null;
}

// Whether two values are equal, as UCBLogo's `=` says: two numbers (or words that look like
// numbers) by value, two other words case-insensitively (accents count: "kék is not "kek),
// two lists member by member, and nothing else. A number in a list must be finite, as an
// operand must (see operand()). Lists are walked one pair of members at a time, in a loop
// over a stack of (list, list, index) frames rather than by recursion, stopping at the first
// pair that differs. Each pair is a step, charged before it is looked at, so comparing big
// lists over and over is stopped by the step budget at the `=` (`line`/`col`).
function equal(a, b, ctx, line, col) {
  const frames = [];
  // Whether x and y are equal as far as can be told without looking inside lists; two lists
  // of the same length get a frame, to compare their members.
  // A word or number is checked before anything is decided, so one paired with a list is
  // numberTooBig just as at top level.
  const same = (x, y) => {
    const [xNumber, yNumber] = [numberOf(x), numberOf(y)];
    for (const number of [xNumber, yNumber]) {
      if (number !== null && !Number.isFinite(number)) throw new LogoError('numberTooBig', {}, line, col);
    }
    if (Array.isArray(x) || Array.isArray(y)) {
      if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) return false;
      if (x.length > 0) frames.push({ x, y, index: 0 });
      return true;
    }
    if (xNumber !== null || yNumber !== null) return xNumber === yNumber;
    return x.normalize('NFC').toLowerCase() === y.normalize('NFC').toLowerCase();
  };
  // The `=` itself is one step (charged by the caller), each pair of members one more.
  if (!same(a, b)) return false;
  while (frames.length > 0) {
    const frame = frames[frames.length - 1];
    if (frame.index === frame.x.length) {
      frames.pop();
      continue;
    }
    step(ctx, line, col);
    const i = frame.index++;
    if (!same(frame.x[i], frame.y[i])) return false;
  }
  return true;
}

// `value`, an operand of the operator `name` found at `line`/`col`, if it is of the type
// the operator takes; for `< >` the number it is. A number must be finite: a literal too
// big to be a number is Infinity, and computing with it would hide that.
function operand(value, name, line, col) {
  const { operands } = operators[name];
  const number = operands === 'number' ? (typeof value === 'number' ? value : null) : numberOf(value);
  if (operands !== 'any' && number === null) {
    throw new LogoError('wrongInputType', { name, value: formatValue(value), expected: 'number' }, line, col);
  }
  if (number !== null && !Number.isFinite(number)) throw new LogoError('numberTooBig', {}, line, col);
  return operands === 'any' ? value : number;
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
      const value = operand(evaluate(node.operand, ctx), '-', node.operand.line, node.operand.col);
      step(ctx, node.line, node.col);
      return node.count % 2 === 1 ? -value : value;
    }
    case 'infix': {
      // The left operand is the first value, then what the operator before gave back: in
      // `1 < 2 < 3` the second < gets the word true, a mistake at the first <.
      let value = evaluate(node.first, ctx);
      let at = node.first;
      for (const { op, operand: right, line, col } of node.rest) {
        operand(value, op, at.line, at.col);
        const rightValue = operand(evaluate(right, ctx), op, right.line, right.col);
        step(ctx, line, col);
        if (op === '/' && rightValue === 0) throw new LogoError('divideByZero', { name: op }, line, col);
        value = operators[op].apply(value, rightValue, ctx, line, col);
        if (typeof value === 'number' && !Number.isFinite(value)) throw new LogoError('numberTooBig', {}, line, col);
        at = { line, col };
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

export function run(
  source,
  { bounds = null, maxSteps = defaultMaxSteps, maxOutput = defaultMaxOutput, random = Math.random } = {},
) {
  const segments = [];
  const ctx = {
    // Where random numbers come from: a function giving a number from 0 up to 1, as
    // Math.random does.
    random,
    turtle: createTurtle(),
    segments,
    // The turtle after each change the drawing shows, to replay it (states.js).
    states: createStates(segments),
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
  return { turtle: ctx.turtle, segments, output: ctx.output, error, states: ctx.states };
}
