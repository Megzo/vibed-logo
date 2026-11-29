// Turns tokens into a list of instructions, using the command table for the number of
// inputs each command takes. Syntax errors are thrown as LogoErrors before anything runs.
//
// Nodes:
//   { type: 'call', command, name, args: [node], line, col }
//   { type: 'number', value, line, col }
//   { type: 'quoted', value, line, col }, a quoted word ("red), its value without the quote
//   { type: 'list', items: [token | list node], body?: [node], line, col }
//   { type: 'variable', name, line, col }, :name, its name without the colon
//   { type: 'negate', operand, count, line, col }, `count` minus signs in front of a value
//   { type: 'infix', first, rest: [{ op, operand, line, col }], line, col }, a chain of
//     operators of one precedence, left to right: `1 - 2 + 3` is one node, so a long sum
//     is evaluated in a loop, not by recursion
//
// Expressions follow UCBLogo: `*` and `/` bind tighter than `+` and `-`, which bind tighter
// than the comparisons `= < >`, all of them tighter than a reporter's inputs (`fd :side * 2`
// is fd (:side * 2)), and parentheses group. A minus sign where a value is expected is a
// negation, bound to that one value (`- 3 + 4` is (-3) + 4); after a complete expression it is a difference, unless the lexer marked it
// `unary` (`3 -:x` is two values, see lexer.js). Parentheses and the inputs of a reporter
// call count towards `maxDepth` like lists, and minus signs are counted in a loop, so no
// expression overflows the stack.
//
// A list's items are its word, quoted word and number tokens and its nested lists. A list
// written as the input of a `list`-typed input (`repeat 4 [fd 10]`) is an instruction list:
// its items are also parsed into `body`, the instructions it runs, so a mistake inside it
// is a syntax error too.
//
// An instruction is a command call, also in parentheses (`(print 14)`), and parentheses
// around an instruction list keep it one (`repeat 2 ([fd 10])`).
//
// Instructions are parsed from a sequence: the tokens of the program, or the items of an
// instruction list. A list's tokens are read once, into its node and the nodes of the
// lists inside it; its body is then parsed from those items, reusing the nested nodes, so
// parsing stays linear in the size of the program however deep the lists are nested.
//
// Procedures: `to name :input ... end` at the top level of the program (not inside [ ])
// defines a procedure; its name and inputs are on the line of its `to`, as in
// UCBLogo, so the body starts on the next line at the latest. All definitions are collected
// before anything is parsed, so a procedure can be called above its definition, and a call
// to it parses by its number of inputs like a primitive's. A definition is cut out of the program's tokens: the program is
// the stretches of instructions between the definitions, each parsed on its own, so a call
// cannot take its inputs from across a definition. A procedure is a command object like the
// primitives' (see commands.js), with `procedure: true`, inputs of type 'any' named after
// its input variables, and `body`, its parsed instructions; it outputs nothing (`output` is
// later work). Its name is matched through foldName(), and may not be a primitive's.

import { closestName, commands, foldName, lookup, nameLanguage } from './commands.js';
import { LogoError } from './errors.js';

function nodeText(node) {
  if (node.type === 'list') return `[${node.items.map(nodeText).join(' ')}]`;
  if (node.type === 'call') return [node.name, ...node.args.map(nodeText)].join(' ');
  if (node.type === 'quoted') return `"${node.value}`;
  if (node.type === 'variable') return `:${node.name ?? node.value}`;
  if (node.type === 'negate') return '-'.repeat(node.count) + operandText(node.operand);
  if (node.type === 'infix') {
    return [operandText(node.first), ...node.rest.flatMap(({ op, operand }) => [op, operandText(operand)])].join(' ');
  }
  return String(node.value);
}
// An operand of an operator, in parentheses when it is a chain of operators itself.
const operandText = (node) => (node.type === 'infix' ? `(${nodeText(node)})` : nodeText(node));

// Which operators bind tighter: a chain of level 1 is made of chains of level 2, and so
// on. The comparisons bind loosest, so `:n * 2 < 10 + 1` compares two results.
const precedence = { '=': 1, '<': 1, '>': 1, '+': 2, '-': 2, '*': 3, '/': 3 };
const tightest = 3;

// How deep lists may be nested in each other. Parsing and running recurse once per level,
// so a deeper program is a tooDeep error rather than a stack overflow.
export const maxDepth = 100;

const isKeyword = (token, id) => token.type === 'word' && lookup(token.value)?.id === id;

// Splits the program's tokens into the stretches of instructions ({ start, end }, token
// indexes) and the procedure definitions between them (with `to`, the definition's first
// token), in order. A `to` inside [ ] does not start one: the parser reports it.
function splitDefinitions(tokens) {
  const parts = [];
  let start = 0;
  let depth = 0;
  for (let at = 0; at < tokens.length; at++) {
    const token = tokens[at];
    if (token.type === '[') depth++;
    else if (token.type === ']') depth = Math.max(0, depth - 1);
    else if (depth === 0 && isKeyword(token, 'to')) {
      parts.push({ start, end: at });
      const definition = readDefinition(tokens, at);
      parts.push(definition);
      at = definition.end;
      start = at + 1;
    }
  }
  parts.push({ start, end: tokens.length });
  return parts;
}

// The definition starting at the `to` at `at`: its name token, its input tokens, and where
// its body starts and its `end` is (token indexes). The `end` is the first one outside the
// body's [ ]; a `to` before it means this definition was never ended.
function readDefinition(tokens, at) {
  const to = tokens[at];
  const nameToken = tokens[at + 1];
  // The name is on the line of the `to`, like the inputs after it.
  if (nameToken?.type !== 'word' || nameToken.line !== to.line) throw new LogoError('noProcedureName', { name: to.value }, to.line, to.col);
  let pos = at + 2;
  const inputs = [];
  // The header ends with its line, as in UCBLogo: a variable on the next line is the body's.
  while (pos < tokens.length && tokens[pos].type === 'variable' && tokens[pos].line === nameToken.line) {
    inputs.push(tokens[pos++]);
  }
  const bodyStart = pos;
  // The positions of the [ of the body not closed yet, innermost last.
  const open = [];
  for (; pos < tokens.length; pos++) {
    const token = tokens[pos];
    if (token.type === '[') open.push(pos);
    else if (token.type === ']') open.pop();
    else if (open.length === 0 && isKeyword(token, 'end')) return { to, nameToken, inputs, bodyStart, end: pos };
    else if (open.length === 0 && isKeyword(token, 'to')) break;
  }
  // A [ never closed that hides an end after it is the mistake; with no end at all, the
  // missing end is.
  if (pos === tokens.length && open.length > 0) {
    const hidesEnd = tokens.slice(open[0]).some((token) => isKeyword(token, 'end'));
    const unclosed = tokens[open.at(-1)];
    if (hidesEnd) throw new LogoError('unmatchedBracket', { bracket: '[' }, unclosed.line, unclosed.col);
  }
  throw new LogoError('missingEnd', { name: nameToken.value, closer: closerOf(to) }, to.line, to.col);
}

// The word that ends a definition, in the language of the `to` that started it.
const endCommand = commands.find((command) => command.id === 'end');
const closerOf = (to) => endCommand.names[nameLanguage(to.value) ?? 'en'][0];

// The procedure a definition makes, without its body yet.
function makeProcedure({ nameToken, inputs }) {
  const procedure = {
    procedure: true,
    name: nameToken.value,
    inputs: inputs.map((token) => ({ name: token.value, type: 'any' })),
    outputs: false,
    body: null,
    run: (ctx, args, call) => ctx.runProcedure(procedure, args, call),
  };
  return procedure;
}

export function parse(tokens) {
  const parts = splitDefinitions(tokens);
  // The procedures the program defines, by their folded names.
  const procedures = new Map();
  for (const part of parts) {
    if (!part.to) continue;
    const { nameToken } = part;
    if (lookup(nameToken.value)) {
      throw new LogoError('primitiveRedefined', { name: nameToken.value }, nameToken.line, nameToken.col);
    }
    const key = foldName(nameToken.value);
    if (procedures.has(key)) {
      throw new LogoError('alreadyDefined', { name: nameToken.value }, nameToken.line, nameToken.col);
    }
    part.procedure = makeProcedure(part);
    procedures.set(key, part.procedure);
  }
  const find = (name) => lookup(name) ?? procedures.get(foldName(name)) ?? null;

  // The sequence instructions are parsed from, and the position in it: the program's
  // tokens, or the items of the instruction list being parsed. A call's inputs cannot
  // reach past the end of it.
  let items = tokens;
  let pos = 0;
  // How many lists, parentheses and reporter inputs the one being read is inside.
  let depth = 0;

  // One level deeper into a list or parentheses opened by `token`, or into the inputs of
  // the reporter call `token` (`params` say which, for the tooDeep message).
  function enter(token, params = { bracket: token.type }) {
    if (depth === maxDepth) throw new LogoError('tooDeep', params, token.line, token.col);
    depth++;
  }

  // Reads the list starting at the [ at `pos`, in a stretch of the program's tokens (only
  // those have [ and ] tokens; an instruction list's items have list nodes instead).
  function parseList() {
    const open = items[pos++];
    enter(open);
    const listItems = [];
    while (pos < items.length) {
      const token = items[pos];
      if (token.type === ']') {
        pos++;
        depth--;
        return { type: 'list', items: listItems, line: open.line, col: open.col };
      }
      if (token.type === '[') {
        listItems.push(parseList());
      } else {
        listItems.push(token);
        pos++;
      }
    }
    throw new LogoError('unmatchedBracket', { bracket: '[' }, open.line, open.col);
  }

  // The list at `pos`: read from the tokens at a [, or already read as an item.
  function takeList() {
    if (items[pos].type === '[') return parseList();
    return items[pos++];
  }

  // A list whose items are also parsed as instructions, into `body`.
  function parseInstructionList() {
    const list = takeList();
    const outerItems = items;
    const outerPos = pos;
    items = list.items;
    pos = 0;
    enter({ ...list, type: '[' });
    list.body = parseInstructions();
    depth--;
    items = outerItems;
    pos = outerPos;
    return list;
  }

  function lookupCommand(token) {
    const command = find(token.value);
    if (!command) {
      // While counting, an unknown word is a reporter with no inputs, so the rest is read.
      if (counts) return unknownCommand;
      throw new LogoError('unknownCommand', { name: token.value }, token.line, token.col);
    }
    // A `to` or `end` left here is not one that starts or ends a definition.
    if (command.id === 'to') throw new LogoError('toInsideList', { name: token.value }, token.line, token.col);
    if (command.id === 'end') throw new LogoError('endWithoutTo', { name: token.value }, token.line, token.col);
    return command;
  }

  function parseCall(command) {
    const token = items[pos++];
    const language = counts && nameLanguage(token.value);
    if (language) counts[language]++;
    const args = command.inputs.map((input) => {
      if (atEnd()) {
        throw new LogoError('notEnoughInputs', { name: token.value }, token.line, token.col);
      }
      return input.type === 'list' ? parseListInput(token) : parseExpression();
    });
    return { type: 'call', command, name: token.value, args, line: token.line, col: token.col };
  }

  // The input of a `list`-typed input. A list is an instruction list; a command that gives
  // back nothing (`repeat 4 fd 10`) is a missing list, not a misused command.
  function parseListInput(callToken) {
    const token = items[pos];
    if (token.type === '[' || token.type === 'list') return parseInstructionList();
    if (token.type === 'word' && find(token.value)?.outputs === false) {
      throw new LogoError('notAList', { name: callToken.value, value: token.value }, token.line, token.col);
    }
    // `repeat 2 ([fd 10])`: parentheses keep the list an instruction list.
    if (token.type === '(') return parseParenthesised(() => parseInfix(1, parseListInput(callToken)));
    return parseExpression();
  }

  // What `parseInner` reads between the ( at `pos` and its ).
  function parseParenthesised(parseInner) {
    const open = items[pos++];
    enter(open);
    if (pos >= items.length) throw new LogoError('unmatchedBracket', { bracket: '(' }, open.line, open.col);
    if (items[pos].type === ')') throw new LogoError('emptyParentheses', {}, open.line, open.col);
    const inner = parseInner();
    if (pos >= items.length || items[pos].type !== ')') {
      // `(2 3)`: one value too many before the ), or no ) at all.
      if (isClosedLater()) throw new LogoError('tooMuchInParentheses', {}, items[pos].line, items[pos].col);
      throw new LogoError('unmatchedBracket', { bracket: '(' }, open.line, open.col);
    }
    pos++;
    depth--;
    return inner;
  }

  // Whether a ) further on in the sequence closes the parentheses being read. Lists are
  // skipped (in the program's tokens they are still [ and ] tokens), and a ( cannot be
  // closed across the end of the list it is in. Only called just before a syntax error.
  function isClosedLater() {
    let parentheses = 0;
    let brackets = 0;
    for (let at = pos; at < items.length; at++) {
      const { type } = items[at];
      if (type === '[') brackets++;
      else if (type === ']' && --brackets < 0) return false;
      else if (brackets > 0) continue;
      else if (type === '(') parentheses++;
      else if (type === ')' && parentheses-- === 0) return true;
    }
    return false;
  }

  // Whether the sequence, or the parenthesised expression being read, has ended.
  const atEnd = () => pos >= items.length || items[pos].type === ')';

  // The operand an operator needs after it: a missing one is like a missing input.
  function requireOperand(operator) {
    if (atEnd()) {
      throw new LogoError('notEnoughInputs', { name: operator.value }, operator.line, operator.col);
    }
  }

  function parseExpression() {
    return parseInfix(1);
  }

  // A chain of operators of precedence `level`, kept flat (see the node types above),
  // starting with `start` if its first value has already been read.
  function parseInfix(level, start = null) {
    const operand = () => (level < tightest ? parseInfix(level + 1) : parseNegation());
    const first = level < tightest ? parseInfix(level + 1, start) : (start ?? operand());
    const rest = [];
    while (pos < items.length) {
      const token = items[pos];
      if (token.type !== 'operator' || token.unary || precedence[token.value] !== level) break;
      pos++;
      requireOperand(token);
      rest.push({ op: token.value, operand: operand(), line: token.line, col: token.col });
    }
    if (rest.length === 0) return first;
    return { type: 'infix', first, rest, line: first.line, col: first.col };
  }

  // A value with any number of minus signs in front of it, counted in a loop.
  function parseNegation() {
    const start = items[pos];
    let count = 0;
    while (items[pos].type === 'operator' && items[pos].value === '-') {
      requireOperand(items[pos++]);
      count++;
    }
    const operand = parsePrimary();
    if (count === 0) return operand;
    return { type: 'negate', operand, count, line: start.line, col: start.col };
  }

  function parsePrimary() {
    const token = items[pos];
    switch (token.type) {
      case 'number':
      case 'quoted':
        pos++;
        return { type: token.type, value: token.value, line: token.line, col: token.col };
      case 'variable':
        pos++;
        return { type: 'variable', name: token.value, line: token.line, col: token.col };
      case '[':
      case 'list':
        return takeList();
      case ']':
        throw new LogoError('unmatchedBracket', { bracket: ']' }, token.line, token.col);
      case '(':
        return parseParenthesised(parseExpression);
      case ')':
        throw new LogoError('unmatchedBracket', { bracket: ')' }, token.line, token.col);
      case 'operator':
        // `* 3`: an operator with nothing before it.
        throw new LogoError('notEnoughInputs', { name: token.value }, token.line, token.col);
      default: {
        // Checked before the inputs are parsed, so `fd fd fd ...` stops at the first one.
        const command = lookupCommand(token);
        if (!command.outputs) {
          throw new LogoError('notAReporter', { name: token.value }, token.line, token.col);
        }
        // The inputs of a reporter are parsed by recursion (`random random random 10`), so
        // they nest at most maxDepth deep too, counted with the lists and parentheses.
        if (command.inputs.length === 0) return parseCall(command);
        enter(token, { name: token.value, inputs: true });
        const call = parseCall(command);
        depth--;
        return call;
      }
    }
  }

  // Whether the parentheses at `pos` hold a command, as in UCBLogo's `(print 14)`. More
  // than maxDepth of them are tooDeep anyway, so no more are looked at.
  function isParenthesisedCommand() {
    let at = pos;
    while (at < items.length && at - pos <= maxDepth && items[at].type === '(') at++;
    const token = items[at];
    return token?.type === 'word' && find(token.value)?.outputs === false;
  }

  function parseInstruction() {
    const token = items[pos];
    if (token.type === 'word') {
      const command = lookupCommand(token);
      if (!command.outputs) return parseCall(command);
    }
    if (token.type === '(' && isParenthesisedCommand()) return parseParenthesised(parseInstruction);
    if (token.type === ']') {
      throw new LogoError('unmatchedBracket', { bracket: ']' }, token.line, token.col);
    }
    // A number, a list or a reporter's value would be thrown away: an instruction must
    // do something, at the top level and in an instruction list alike.
    const value = parseExpression();
    if (counts) return value;
    throw new LogoError('noCommand', { value: nodeText(value) }, token.line, token.col);
  }

  function parseInstructions() {
    const instructions = [];
    while (pos < items.length) instructions.push(parseInstruction());
    return instructions;
  }

  // The instructions of a part: a stretch between definitions, or a definition's body.
  function parsePart(part) {
    items = part.to ? tokens.slice(part.bodyStart, part.end) : tokens.slice(part.start, part.end);
    pos = 0;
    depth = 0;
    return parseInstructions();
  }

  // How many primitive names of each language the program calls, while they are counted
  // (null when not): only the calls the parser reads, at the top level, in instruction
  // lists and procedure bodies, and as inputs, not the words of a data list or quoted words.
  let counts = null;
  const unknownCommand = { id: null, inputs: [], outputs: true };

  // The language whose primitive names the program calls more often, 'en' or 'hu', or null
  // if it calls as many of each (none at all, too). A name of both languages counts for
  // none. The whole program is read again, counting: an unknown command is read as a value,
  // an instruction that is only a value is let be, and a part with another mistake counts
  // up to that mistake.
  function programLanguage() {
    counts = { en: 0, hu: 0 };
    for (const part of parts) {
      try {
        parsePart(part);
      } catch (error) {
        if (!(error instanceof LogoError)) throw error;
      }
    }
    const { en, hu } = counts;
    counts = null;
    if (en === hu) return null;
    return en > hu ? 'en' : 'hu';
  }

  // The stretches of instructions, each on its own, and the body of each definition.
  const program = [];
  try {
    for (const part of parts) {
      const instructions = parsePart(part);
      if (part.to) part.procedure.body = instructions;
      // Appended one by one: spreading a huge array into push() goes over the engine's
      // limit on the number of arguments.
      else for (const instruction of instructions) program.push(instruction);
    }
  } catch (error) {
    if (error.code !== 'unknownCommand') throw error;
    // The closest name the program could have meant, if one is close enough.
    const { name } = error.params;
    const procedureNames = [...procedures.values()].map((procedure) => procedure.name);
    const suggestion = closestName(name, procedureNames, programLanguage());
    if (!suggestion) throw error;
    throw new LogoError('unknownCommand', { name, suggestion }, error.line, error.col);
  }
  return program;
}
