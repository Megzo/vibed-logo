// Turns source text into tokens: numbers, words, quoted words, variables, infix operators,
// brackets and parentheses, each with its line and column (1-based). Comments run from `;`
// to the end of the line. LF, CRLF and CR all end a line.
//
// A word is read whole and only then classified: it is a number if all of it is one
// (`10`, `2.5`, `.5`, `2.`), so `10fd` is a word, not 10 followed by fd. A `-` at the
// start of a token, directly followed by a number, makes it negative (`-10`, `-.5`).
// A `"` where a token can start (at the start, after white space, a bracket or an operator) starts a
// quoted word (`"red`): a `quoted` token whose value is the word after the quote, without
// it (`"` alone is the empty word). As in UCBLogo, it runs up to a space, a bracket, a
// parenthesis or a `;` comment, so `"light-blue` is one word. A `"` inside a word is part
// of it, as in UCBLogo: `setpc"red` is one word, not setpc followed by "red.
// `:name` is a `variable` token whose value is the name without the colon. As in UCBLogo,
// the name runs up to what ends a quoted word or an infix operator character
// (`+ - * / = < >`), so `:my:side` is the variable my:side and `:a"b` the variable a"b,
// while `:side*2` is :side, * and 2.
//
// `+ - * /` and the comparisons `= < >` are `operator` tokens, one character each, and
// `(` `)` tokens of their own, so `3-1` is 3, - and 1, and `:n<5` is :n, < and 5.
// A minus sign follows UCBLogo: one that starts a token (at the start, after white space,
// a `[` or a `(`) directly followed by a number is part of the number (`-10`);
// one that starts a token and is followed by anything but white space is marked `unary`
// (`-:x`), so the parser never reads it as a difference. `3 -1` is therefore 3 and -1, two
// values, while `3 - 1`, `3-1` and `3- 1` are differences, and so are `(2 + 3)-4` and
// `:x-1`: a minus right after a `)` or `]` does not start a token. Whether any other minus
// is a difference or a negation is up to the parser: a difference after a complete expression,
// a negation where a value is expected (`fd - 10` is fd -10).
//
// The source is scanned by Unicode code point, not UTF-16 unit: an emoji is one
// character, in error messages and in columns.

import { LogoError } from './errors.js';

const WORD_CHAR = /[\p{L}\p{M}\p{N}_.?]/u;
const NUMBER = /^-?([0-9]+(\.[0-9]*)?|\.[0-9]+)$/;
const SIGNED_NUMBER_START = /^-\.?[0-9]/;
const QUOTED_END = /[\s[\]();]/u;
// A variable name ends where a quoted word does, and also at an infix operator character.
const VARIABLE_END = /[\s[\]();+\-*/=<>]/u;
const OPERATORS = '+-*/=<>';
const isWordPart = (c) => c === '"' || WORD_CHAR.test(c);

// The number a word is, written as a number is in the source (`10`, `-2.5`, `.5`), or
// null: as in UCBLogo, a comparison takes a word that looks like a number as that number.
export const wordNumber = (text) => (NUMBER.test(text) ? Number(text) : null);

export function tokenize(source) {
  const tokens = [];
  let i = 0;
  let line = 1;
  let col = 1;

  // A minus sign is part of a number, and a quote starts a quoted word, only where a new
  // token can start.
  const atTokenStart = () => i === 0 || /[\s[\]()]/.test(source[i - 1]);
  // A quote also starts a quoted word right after an operator (`(1<2)="true`): no word,
  // number or variable runs on over an operator character, so the operator ended a token.
  const quoteStartsWord = () => atTokenStart() || OPERATORS.includes(source[i - 1]);
  // A minus sign right after a ) or ] (or a word, a number or a variable) ends nothing:
  // it follows a complete value, so it is a difference, as in UCBLogo (`(2 + 3)-4` is 1).
  const minusAtTokenStart = () => i === 0 || /[\s[(]/.test(source[i - 1]);

  // The whole code point at index `at` (one or two UTF-16 units).
  const charAt = (at) => String.fromCodePoint(source.codePointAt(at));

  // The word characters from index `at` on, after `text`; `length` counts code points.
  const readWord = (at, text, isPart = isWordPart) => {
    let end = at;
    let length = text.length;
    while (end < source.length && isPart(charAt(end))) {
      const next = charAt(end);
      text += next;
      end += next.length;
      length++;
    }
    return { text, end, length };
  };

  while (i < source.length) {
    const ch = charAt(i);

    if (ch === '\r' || ch === '\n') {
      i += ch === '\r' && source[i + 1] === '\n' ? 2 : 1;
      line++;
      col = 1;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      col++;
      continue;
    }
    if (ch === ';') {
      while (i < source.length && source[i] !== '\n' && source[i] !== '\r') {
        i += charAt(i).length;
        col++;
      }
      continue;
    }
    if (ch === '[' || ch === ']' || ch === '(' || ch === ')') {
      tokens.push({ type: ch, value: ch, line, col });
      i++;
      col++;
      continue;
    }
    if (ch === '"' && quoteStartsWord()) {
      const { text, end, length } = readWord(i + 1, '', (c) => !QUOTED_END.test(c));
      tokens.push({ type: 'quoted', value: text, line, col });
      i = end;
      col += 1 + length;
      continue;
    }
    if (ch === ':') {
      const { text, end, length } = readWord(i + 1, '', (c) => !VARIABLE_END.test(c));
      if (text === '') throw new LogoError('unexpectedChar', { char: ch }, line, col);
      tokens.push({ type: 'variable', value: text, line, col });
      i = end;
      col += 1 + length;
      continue;
    }
    const signed = ch === '-' && minusAtTokenStart() && SIGNED_NUMBER_START.test(source.slice(i, i + 3));
    if (signed || WORD_CHAR.test(ch)) {
      const { text, end: j, length } = readWord(signed ? i + 1 : i, signed ? '-' : '');
      const token = NUMBER.test(text)
        ? { type: 'number', value: Number(text), line, col }
        : { type: 'word', value: text, line, col };
      tokens.push(token);
      i = j;
      col += length;
      continue;
    }
    if (OPERATORS.includes(ch)) {
      const token = { type: 'operator', value: ch, line, col };
      if (ch === '-' && minusAtTokenStart() && i + 1 < source.length && !/\s/.test(source[i + 1])) {
        token.unary = true;
      }
      tokens.push(token);
      i++;
      col++;
      continue;
    }
    throw new LogoError('unexpectedChar', { char: ch }, line, col);
  }

  return tokens;
}
