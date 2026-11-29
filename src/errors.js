// User mistakes are LogoErrors: a stable `code`, the `params` the message needs, and the
// position (`line`, `col`, both 1-based) of the token that caused them. The messages are in
// src/i18n.js, in both languages: an error's own `message` is the English one.

import { errorMessage } from './i18n.js';

export class LogoError extends Error {
  constructor(code, params = {}, line = null, col = null) {
    super(errorMessage('en', { code, params }));
    this.name = 'LogoError';
    this.code = code;
    this.params = params;
    this.line = line;
    this.col = col;
  }
}
