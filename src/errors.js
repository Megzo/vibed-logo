// User mistakes are LogoErrors: a stable `code`, the `params` the message needs, and the
// position (`line`, `col`, both 1-based) of the token that caused them.

// How an input type is said in a message.
const typeNames = { numberOrWord: 'number or word' };

const messages = {
  unexpectedChar: ({ char }) => `I don't understand the character "${char}".`,
  unknownCommand: ({ name }) => `I don't know how to ${name}.`,
  notEnoughInputs: ({ name }) => `${name} needs more inputs.`,
  noCommand: ({ value }) => `You gave me ${value}, but you didn't say what to do with it.`,
  notAReporter: ({ name }) => `${name} doesn't give back a value, so it can't be an input.`,
  wrongInputType: ({ name, value, expected }) =>
    `${name} needs a ${typeNames[expected] ?? expected} as input, but got ${value}.`,
  numberTooBig: () => 'That number is too big for me.',
  notPositive: ({ name, value }) => `${name} needs a number bigger than 0, but got ${value}.`,
  unknownColor: ({ color, colors }) =>
    `I don't know the colour "${color}". I know these colours: ${colors.en.join(', ')}.`,
  notAList: ({ name, value }) => `${name} needs a list in [ ] as input, but got ${value}.`,
  notInRepeat: ({ name }) => `${name} only works inside a loop.`,
  tooLong: () => 'This program runs too long, so I stopped it.',
  tooMuchOutput: () => 'This program prints too much, so I stopped it.',
  tooDeep: ({ bracket }) =>
    bracket === '(' ? 'There are too many ( ) inside each other here.' : 'There are too many [ ] inside each other here.',
  unmatchedBracket: ({ bracket }) =>
    ({
      '[': 'This [ is never closed with a ].',
      ']': 'This ] has no [ to close.',
      '(': 'This ( is never closed with a ).',
      ')': 'This ) has no ( to close.',
    })[bracket],
  emptyParentheses: () => 'There is nothing inside these ( ), but I need a value there.',
  tooMuchInParentheses: () => 'There is too much inside these ( ): only one value fits.',
  unsetVariable: ({ name }) => `The variable :${name} has no value yet.`,
  divideByZero: () => "I can't divide by zero.",
};

export class LogoError extends Error {
  constructor(code, params = {}, line = null, col = null) {
    const message = messages[code] ? messages[code](params) : code;
    super(message);
    this.name = 'LogoError';
    this.code = code;
    this.params = params;
    this.line = line;
    this.col = col;
  }
}
