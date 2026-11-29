// Turns source text into tokens: numbers, words, quoted words and brackets, each with its
// line and column (1-based). Comments run from `;` to the end of the line. LF, CRLF and CR
// all end a line.
//
// A word is read whole and only then classified: it is a number if all of it is one
// (`10`, `2.5`, `.5`, `2.`), so `10fd` is a word, not 10 followed by fd. A `-` at the
// start of a token, directly followed by a number, makes it negative (`-10`, `-.5`).
// A `"` where a token can start (at the start, after white space or a bracket) starts a
// quoted word (`"red`): a `quoted` token whose value is the word after the quote, without
// it (`"` alone is the empty word). As in UCBLogo, it runs up to a space, a bracket, a
// parenthesis or a `;` comment, so `"light-blue` is one word. A `"` inside a word is part
// of it, as in UCBLogo: `setpc"red` is one word, not setpc followed by "red.
//
// The source is scanned by Unicode code point, not UTF-16 unit: an emoji is one
// character, in error messages and in columns.

import { LogoError } from './errors.js';

const WORD_CHAR = /[\p{L}\p{M}\p{N}_.?]/u;
const NUMBER = /^-?([0-9]+(\.[0-9]*)?|\.[0-9]+)$/;
const SIGNED_NUMBER_START = /^-\.?[0-9]/;
const QUOTED_END = /[\s[\]();]/u;
const isWordPart = (c) => c === '"' || WORD_CHAR.test(c);

export function tokenize(source) {
  const tokens = [];
  let i = 0;
  let line = 1;
  let col = 1;

  // A minus sign is part of a number, and a quote starts a quoted word, only where a new
  // token can start.
  const atTokenStart = () => i === 0 || /[\s[\]]/.test(source[i - 1]);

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
    if (ch === '[' || ch === ']') {
      tokens.push({ type: ch, value: ch, line, col });
      i++;
      col++;
      continue;
    }
    if (ch === '"' && atTokenStart()) {
      const { text, end, length } = readWord(i + 1, '', (c) => !QUOTED_END.test(c));
      tokens.push({ type: 'quoted', value: text, line, col });
      i = end;
      col += 1 + length;
      continue;
    }
    const signed = ch === '-' && atTokenStart() && SIGNED_NUMBER_START.test(source.slice(i, i + 3));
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
    throw new LogoError('unexpectedChar', { char: ch }, line, col);
  }

  return tokens;
}
