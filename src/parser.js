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
// Expressions follow UCBLogo: `*` and `/` bind tighter than `+` and `-`, both tighter than
// a reporter's inputs (`fd :side * 2` is fd (:side * 2)), and parentheses group. A minus
// sign where a value is expected is a negation, bound to that one value (`- 3 + 4` is
// (-3) + 4); after a complete expression it is a difference, unless the lexer marked it
// `unary` (`3 -:x` is two values, see lexer.js). Parentheses count towards `maxDepth` like
// lists, and minus signs are counted in a loop, so no expression overflows the stack.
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

import { lookup } from './commands.js';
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

// Which operators bind tighter: a chain of level 1 is made of chains of level 2.
const precedence = { '+': 1, '-': 1, '*': 2, '/': 2 };

// How deep lists may be nested in each other. Parsing and running recurse once per level,
// so a deeper program is a tooDeep error rather than a stack overflow.
export const maxDepth = 100;

export function parse(tokens) {
  // The sequence instructions are parsed from, and the position in it: the program's
  // tokens, or the items of the instruction list being parsed. A call's inputs cannot
  // reach past the end of it.
  let items = tokens;
  let pos = 0;
  // How many lists the one being read is inside.
  let depth = 0;

  // One level deeper into a list or parentheses, opened by `token`.
  function enter(token) {
    if (depth === maxDepth) throw new LogoError('tooDeep', { bracket: token.type }, token.line, token.col);
    depth++;
  }

  // Reads the list starting at the [ at `pos` in the program's tokens.
  function parseList() {
    const open = tokens[pos++];
    enter(open);
    const items = [];
    while (pos < tokens.length) {
      const token = tokens[pos];
      if (token.type === ']') {
        pos++;
        depth--;
        return { type: 'list', items, line: open.line, col: open.col };
      }
      if (token.type === '[') {
        items.push(parseList());
      } else {
        items.push(token);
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
    const command = lookup(token.value);
    if (!command) throw new LogoError('unknownCommand', { name: token.value }, token.line, token.col);
    return command;
  }

  function parseCall(command) {
    const token = items[pos++];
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
    if (token.type === 'word' && lookup(token.value)?.outputs === false) {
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
    const operand = () => (level === 1 ? parseInfix(2) : parseNegation());
    const first = level === 1 ? parseInfix(2, start) : (start ?? operand());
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
        return parseCall(command);
      }
    }
  }

  // Whether the parentheses at `pos` hold a command, as in UCBLogo's `(print 14)`. More
  // than maxDepth of them are tooDeep anyway, so no more are looked at.
  function isParenthesisedCommand() {
    let at = pos;
    while (at < items.length && at - pos <= maxDepth && items[at].type === '(') at++;
    const token = items[at];
    return token?.type === 'word' && lookup(token.value)?.outputs === false;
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
    throw new LogoError('noCommand', { value: nodeText(value) }, token.line, token.col);
  }

  function parseInstructions() {
    const instructions = [];
    while (pos < items.length) instructions.push(parseInstruction());
    return instructions;
  }

  return parseInstructions();
}
