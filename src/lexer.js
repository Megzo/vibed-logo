// Turns source text into tokens: numbers, words and brackets, each with its line and
// column (1-based). Comments run from `;` to the end of the line. LF, CRLF and CR all end
// a line.
//
// A word is read whole and only then classified: it is a number if all of it is one
// (`10`, `2.5`, `.5`, `2.`), so `10fd` is a word, not 10 followed by fd. A `-` at the
// start of a token, directly followed by a number, makes it negative (`-10`, `-.5`).
//
// The source is scanned by Unicode code point, not UTF-16 unit: an emoji is one
// character, in error messages and in columns.

import { LogoError } from './errors.js';

const WORD_CHAR = /[\p{L}\p{M}\p{N}_.?]/u;
const NUMBER = /^-?([0-9]+(\.[0-9]*)?|\.[0-9]+)$/;
const SIGNED_NUMBER_START = /^-\.?[0-9]/;

export function tokenize(source) {
  const tokens = [];
  let i = 0;
  let line = 1;
  let col = 1;

  // A minus sign is part of a number only where a new token can start.
  const atTokenStart = () => i === 0 || /[\s[\]]/.test(source[i - 1]);

  // The whole code point at index `at` (one or two UTF-16 units).
  const charAt = (at) => String.fromCodePoint(source.codePointAt(at));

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
    const signed = ch === '-' && atTokenStart() && SIGNED_NUMBER_START.test(source.slice(i, i + 3));
    if (signed || WORD_CHAR.test(ch)) {
      let text = signed ? '-' : '';
      let j = i + text.length;
      let length = text.length;
      while (j < source.length && WORD_CHAR.test(charAt(j))) {
        const next = charAt(j);
        text += next;
        j += next.length;
        length++;
      }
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
