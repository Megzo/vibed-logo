// Turns tokens into a list of instructions, using the command table for the number of
// inputs each command takes. Syntax errors are thrown as LogoErrors before anything runs.
//
// Nodes:
//   { type: 'call', command, name, args: [node], line, col }
//   { type: 'number', value, line, col }
//   { type: 'list', items: [token], line, col }   raw tokens between [ and ]

import { lookup } from './commands.js';
import { LogoError } from './errors.js';

function nodeText(node) {
  if (node.type === 'list') return `[${node.items.map((t) => t.value).join(' ')}]`;
  return String(node.value);
}

export function parse(tokens) {
  let pos = 0;

  function parseList() {
    const open = tokens[pos++];
    const items = [];
    let depth = 1;
    while (pos < tokens.length) {
      const token = tokens[pos++];
      if (token.type === '[') depth++;
      if (token.type === ']' && --depth === 0) {
        return { type: 'list', items, line: open.line, col: open.col };
      }
      items.push(token);
    }
    throw new LogoError('unmatchedBracket', { bracket: '[' }, open.line, open.col);
  }

  function lookupCommand(token) {
    const command = lookup(token.value);
    if (!command) throw new LogoError('unknownCommand', { name: token.value }, token.line, token.col);
    return command;
  }

  function parseCall(command) {
    const token = tokens[pos++];
    const args = command.inputs.map(() => {
      if (pos >= tokens.length) {
        throw new LogoError('notEnoughInputs', { name: token.value }, token.line, token.col);
      }
      return parseExpression();
    });
    return { type: 'call', command, name: token.value, args, line: token.line, col: token.col };
  }

  function parseExpression() {
    const token = tokens[pos];
    switch (token.type) {
      case 'number':
        pos++;
        return { type: 'number', value: token.value, line: token.line, col: token.col };
      case '[':
        return parseList();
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
    const token = tokens[pos];
    if (token.type === 'word') return parseCall(lookupCommand(token));
    if (token.type === ']') {
      throw new LogoError('unmatchedBracket', { bracket: ']' }, token.line, token.col);
    }
    const value = parseExpression();
    throw new LogoError('noCommand', { value: nodeText(value) }, token.line, token.col);
  }

  const program = [];
  while (pos < tokens.length) program.push(parseInstruction());
  return program;
}
