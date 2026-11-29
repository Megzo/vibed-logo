// Turns tokens into a list of instructions, using the command table for the number of
// inputs each command takes. Syntax errors are thrown as LogoErrors before anything runs.
//
// Nodes:
//   { type: 'call', command, name, args: [node], line, col }
//   { type: 'number', value, line, col }
//   { type: 'quoted', value, line, col }, a quoted word ("red), its value without the quote
//   { type: 'list', items: [token | list node], body?: [node], line, col }
//
// A list's items are its word, quoted word and number tokens and its nested lists. A list
// written as the input of a `list`-typed input (`repeat 4 [fd 10]`) is an instruction list:
// its items are also parsed into `body`, the instructions it runs, so a mistake inside it
// is a syntax error too.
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
  return String(node.value);
}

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

  // Reads the list starting at the [ at `pos` in the program's tokens.
  function parseList() {
    const open = tokens[pos++];
    if (depth === maxDepth) throw new LogoError('tooDeep', {}, open.line, open.col);
    depth++;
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
    list.body = parseInstructions();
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
      if (pos >= items.length) {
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
    return parseExpression();
  }

  function parseExpression() {
    const token = items[pos];
    switch (token.type) {
      case 'number':
      case 'quoted':
        pos++;
        return { type: token.type, value: token.value, line: token.line, col: token.col };
      case '[':
      case 'list':
        return takeList();
      case ']':
        throw new LogoError('unmatchedBracket', { bracket: ']' }, token.line, token.col);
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

  function parseInstruction() {
    const token = items[pos];
    if (token.type === 'word') {
      const command = lookupCommand(token);
      if (!command.outputs) return parseCall(command);
    }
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
