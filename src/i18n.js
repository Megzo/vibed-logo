// Every UI string, keyed, in both languages. index.html marks where each one goes
// (`data-i18n`, `data-i18n-aria-label`, `data-i18n-title`) and app.js fills them in, so no
// UI text is written into the page or the wiring. Command names (commands.js) are not here.
//
// Every LogoError code has an `error<Code>` string, said by errorMessage(); a code whose
// message depends on its params has one string per variant, `error<Code><Variant>` (see
// errorVariants). An error message names a command by its `name` param, as the program
// wrote it, never by a name of its own. Every word or value filled into an error message is
// directly in the quote marks of its language („…” in Hungarian, “…” in English), so the
// sentence's punctuation never looks like part of it; a variable is quoted with its colon
// („:{name}”), as the program writes it. Only the list of colour names ({colors}) is not.
//
// `languageCode` and `languageName` label the switch button of their own language, so each
// language is offered in its own words. `defaultName` names a saved program until a
// file is opened (Save adds `.logo`). `{name}` in a string is filled in by translate().

export const languages = ['hu', 'en'];
export const defaultLanguage = 'hu';

export const strings = {
  hu: {
    pageTitle: 'vibed-logo – Logo gyerekeknek',
    brand: 'vibed-logo',
    run: 'Futtatás',
    runShortcut: 'Ctrl+Enter',
    editorTitle: 'Program',
    outputTitle: 'Kimenet',
    canvasTitle: 'Rajz',
    canvasLabel: 'A teknőc rajza',
    hint: 'Írj egy programot, majd nyomd meg a Futtatás gombot!',
    done: 'Kész.',
    errorAt: '{line}. sor: ',
    selectErrorHint: 'Kattints ide, és megmutatom a programban a hibás sort.',
    languageSwitch: 'Nyelv',
    languageCode: 'HU',
    languageName: 'Magyar',
    fileActions: 'Fájl',
    open: 'Megnyitás',
    openHint: 'Egy program megnyitása fájlból (.logo vagy .txt)',
    save: 'Mentés',
    saveHint: 'A program mentése .logo fájlba',
    defaultName: 'programom',
    opened: 'Megnyitottam ezt a fájlt: „{name}”.',
    openWrongType: 'Csak .logo vagy .txt fájlt tudok megnyitni, ez pedig nem az: „{name}”.',
    openFailed: 'Nem tudtam megnyitni ezt a fájlt: „{name}”.',
    autosaveFailed: 'A böngésző most nem tudja megőrizni a programodat. Mentsd el .logo fájlba a Mentés gombbal, hogy meglegyen!',
    openReplace: 'Ha megnyitom ezt a fájlt: „{name}”, a mostani programod eltűnik. Ha nem mentetted el fájlba, elveszik. Megnyissam?',
    openReplaceStored: 'Ha megnyitom ezt a fájlt: „{name}”, a mostani programod eltűnik, és azt a programodat is lecserélem, amelyet korábban ebben a böngészőben őriztem meg. Ha nem mentetted el őket fájlba, elvesznek. Megnyissam?',
    openNotText: 'Ebben a fájlban nem UTF-8 szöveg van, ezért nem nyitottam meg: „{name}”.',
    share: 'Megosztás',
    shareHint: 'Egy link másolása, amely ezzel a programmal nyitja meg az oldalt',
    shareCopied: 'Kimásoltam a linket. Illeszd be oda, ahová küldeni szeretnéd!',
    shareCopyPrompt: 'Nem tudtam kimásolni a linket. Innen kimásolhatod:',
    shareNotCopied: 'Nem tudtam kimásolni a linket, ezért megmutattam: onnan másold ki!',
    shareTooLong: 'Ez a program túl hosszú egy linkhez. Mentsd el .logo fájlba a Mentés gombbal, és a fájlt küldd el!',
    shareNotText: 'Ebben a programban van egy láthatatlan jel, amely nem fér bele egy linkbe, ezért nem tudom megosztani. Keresd meg és töröld ki, aztán próbáld újra!',
    sharedLoaded: 'Megnyitottam a linkben kapott programot.',
    sharedReplace: 'Ha megnyitom a linkben kapott programot, a mostani programod eltűnik. Ha nem mentetted el fájlba, elveszhet. Megnyissam?',
    sharedBroken: 'Ez a link sérült, ezért nem tudtam megnyitni a programját. Kérj egy új linket!',
    sharedTooLong: 'Ez a link túl hosszú, ezért nem nyitottam meg a programját. Kérd el inkább .logo fájlban!',
    exportActions: 'A rajz letöltése',
    exportPng: 'PNG',
    exportPngHint: 'A rajz letöltése PNG képként, fehér háttéren',
    exportSvg: 'SVG',
    exportSvgHint: 'A rajz letöltése SVG képként, amely nagyítva is éles marad',
    exportPngFailed: 'Nem tudtam elkészíteni a PNG képet. Próbáld meg az SVG gombbal!',
    speed: 'Sebesség',
    speedInstant: 'Azonnal',
    speedInstantHint: 'A teknőc egyszerre megrajzolja az egészet',
    speedFast: 'Gyorsan',
    speedFastHint: 'A teknőc gyorsan rajzol: láthatod, merre jár',
    speedSlow: 'Lassan',
    speedSlowHint: 'A teknőc lassan rajzol, lépésről lépésre',
    gallery: 'Példák',
    galleryHint: 'Kész rajzok, amelyeket kipróbálhatsz és megváltoztathatsz',
    galleryTitle: 'Példák',
    galleryClose: 'Bezárás',
    reference: 'Parancsok',
    referenceHint: 'Az összes parancs, példákkal',
    referenceTitle: 'Parancsok',
    referenceClose: 'Bezárás',
    referenceTry: 'Kipróbálom',
    referenceTryLabel: 'A példa kipróbálása: {name}',
    tryReplace: 'Ha kipróbálom ezt a példát, a mostani programod eltűnik. Ha nem mentetted el fájlba, elveszik. Kipróbáljam?',
    tryReplaceStored: 'Ha kipróbálom ezt a példát, a mostani programod eltűnik, és azt a programodat is lecserélem, amelyet korábban ebben a böngészőben őriztem meg. Ha nem mentetted el őket fájlba, elvesznek. Kipróbáljam?',
    referenceNamesHu: 'Magyarul:',
    referenceNamesEn: 'Angolul:',
    referenceGroupMovement: 'Mozgás',
    referenceGroupPen: 'Toll',
    referenceGroupControl: 'Vezérlés',
    referenceGroupVariables: 'Változók',
    referenceGroupProcedures: 'Eljárások',
    referenceGroupOther: 'Egyéb',
    errorUnexpectedChar: 'Nem értem ezt a jelet: „{char}”.',
    errorUnknownCommand: 'Nem ismerem ezt a parancsot: „{name}”.',
    errorUnknownCommandSuggestion: 'Nem ismerem ezt a parancsot: „{name}”. Erre gondoltál: „{suggestion}”?',
    errorNotEnoughInputs: 'Ehhez még nem adtál meg minden adatot: „{name}”.',
    errorNoCommand: 'Ezt adtad meg: „{value}”, de nem mondtad meg, mit csináljak vele.',
    errorNotAReporter: 'Az itt megadott „{name}” utasítás nem ad vissza értéket, ezért nem állhat itt.',
    errorWrongInputTypeNumber: 'Számot vártam itt („{name}”), de „{value}” került ide.',
    errorWrongInputTypeWord: 'Szót vártam itt („{name}”), de „{value}” került ide.',
    errorWrongInputTypeNumberOrWord: 'Számot vagy szót vártam itt („{name}”), de „{value}” került ide.',
    errorNumberTooBig: 'Ez a szám túl nagy nekem.',
    errorNotPositive: '„{name}” 0-nál nagyobb számot vár bemenetnek, de ezt kapta: „{value}”.',
    errorUnknownColor: 'Nem ismerem ezt a színt: „{color}”. Ezeket a színeket ismerem: {colors}.',
    errorNotAList: '„{name}” [ ] közé írt listát vár bemenetnek, de ezt kapta: „{value}”.',
    errorNotInRepeat: '„{name}” csak egy ismétlésen belül működik.',
    errorTooLong: 'Ez a program túl sokáig fut, ezért leállítottam.',
    errorTooMuchOutput: 'Ez a program túl sokat ír ki, ezért leállítottam.',
    errorTooDeepParentheses: 'Itt túl sok ( ) van egymásba téve.',
    errorTooDeepBrackets: 'Itt túl sok [ ] van egymásba téve.',
    errorTooDeepInputs: 'Túl sok parancsot írtál egymásba. Próbáld kisebb lépésekre bontani!',
    errorTooDeepRunning:
      'Leállítottam a programot, mert túl sok utasítás futott egymásba ágyazva. ' +
      'Nézd meg a [ ] közötti részeket, és azt, hogy valamelyik eljárás újra és újra meghívja-e önmagát!',
    errorUnmatchedBracketOpenBracket: 'Ezt a [ jelet nem zárja be egy ].',
    errorUnmatchedBracketCloseBracket: 'Ennek a ] jelnek nincs párja: nincs előtte [.',
    errorUnmatchedBracketOpenParenthesis: 'Ezt a ( jelet nem zárja be egy ).',
    errorUnmatchedBracketCloseParenthesis: 'Ennek a ) jelnek nincs párja: nincs előtte (.',
    errorEmptyParentheses: 'Üresen maradt a zárójelpár ( ). Írj valamit a két jel közé!',
    errorTooMuchInParentheses: 'A zárójelek közé csak egy parancsot vagy egy értéket írhatsz.',
    errorUnsetVariable: 'Ennek a változónak még nincs értéke: „:{name}”.',
    errorDivideByZero: 'Nullával nem tudok osztani.',
    errorMissingEnd: 'Írd az eljárás („{name}”) végére ezt a szót: „{closer}”.',
    errorNoProcedureName: 'Írd az új eljárás nevét ugyanabba a sorba, rögtön ez után: „{name}”.',
    errorPrimitiveRedefined: '„{name}” már egy ismert parancs, ezért nem taníthatod meg újra.',
    errorAlreadyDefined: 'Ezen a néven („{name}”) már van eljárás. Adj az újnak másik nevet!',
    errorToInsideList: '„{name}” nem lehet [ ] között: egy eljárást külön kell megadni.',
    errorEndWithoutTo: '„{name}” csak egy eljárás megadásának a végén működik.',
    errorNotInProcedure: '„{name}” csak egy eljáráson belül működik.',
    errorNotABoolean: '„{name}” igaz vagy hamis értéket vár. Próbáld így: „"true” vagy „"false”. Ezt adtad meg: „{value}”.',
    errorNotPositiveWhole: '„{name}” 0-nál nagyobb egész számot vár bemenetnek, de ezt kapta: „{value}”.',
  },
  en: {
    pageTitle: 'vibed-logo – Logo for children',
    brand: 'vibed-logo',
    run: 'Run',
    runShortcut: 'Ctrl+Enter',
    editorTitle: 'Program',
    outputTitle: 'Output',
    canvasTitle: 'Drawing',
    canvasLabel: "The turtle's drawing",
    hint: 'Write a program, then press Run!',
    done: 'Done.',
    errorAt: 'Line {line}: ',
    selectErrorHint: 'Click here to see the line with the mistake in the program.',
    languageSwitch: 'Language',
    languageCode: 'EN',
    languageName: 'English',
    fileActions: 'File',
    open: 'Open',
    openHint: 'Open a program from a file (.logo or .txt)',
    save: 'Save',
    saveHint: 'Save the program to a .logo file',
    defaultName: 'my-program',
    opened: 'I opened the file “{name}”.',
    openWrongType: 'I can only open .logo or .txt files, and “{name}” is not one.',
    openFailed: 'I couldn’t open the file “{name}”.',
    autosaveFailed: 'Your browser can’t keep your program right now. Use Save to keep a .logo copy of it!',
    openReplace: 'Opening the file “{name}” replaces your program. If you haven’t saved it to a file, it will be lost. Open it anyway?',
    openReplaceStored: 'Opening the file “{name}” replaces your program, and the program saved earlier in this browser will be replaced too. If you haven’t saved them to a file, they will be lost. Open it anyway?',
    openNotText: 'I didn’t open the file “{name}”: it is not UTF-8 text.',
    share: 'Share',
    shareHint: 'Copy a link that opens the page with this program',
    shareCopied: 'I copied the link. Paste it wherever you want to send it!',
    shareCopyPrompt: 'I couldn’t copy the link. You can copy it from here:',
    shareNotCopied: 'I couldn’t copy the link, so I showed it to you: copy it from there!',
    shareTooLong: 'This program is too long for a link. Use Save to keep it in a .logo file, and send the file instead!',
    shareNotText: 'This program has an invisible character that can’t go in a link, so I can’t share it. Find it and delete it, then try again!',
    sharedLoaded: 'I opened the program from the link.',
    sharedReplace: 'Opening the program from the link replaces your program. If you haven’t saved it to a file, it may be lost. Open it anyway?',
    sharedBroken: 'This link is broken, so I couldn’t open its program. Ask for a new link!',
    sharedTooLong: 'This link is too long, so I didn’t open its program. Ask for it as a .logo file instead!',
    exportActions: 'Download the drawing',
    exportPng: 'PNG',
    exportPngHint: 'Download the drawing as a PNG picture, on white',
    exportSvg: 'SVG',
    exportSvgHint: 'Download the drawing as an SVG picture, which stays sharp when enlarged',
    exportPngFailed: 'I couldn’t make the PNG picture. Try the SVG button instead!',
    speed: 'Speed',
    speedInstant: 'Instant',
    speedInstantHint: 'The turtle draws the whole drawing at once',
    speedFast: 'Fast',
    speedFastHint: 'The turtle draws quickly: you can see where it goes',
    speedSlow: 'Slow',
    speedSlowHint: 'The turtle draws slowly, step by step',
    gallery: 'Examples',
    galleryHint: 'Ready-made drawings to try and change',
    galleryTitle: 'Examples',
    galleryClose: 'Close',
    reference: 'Commands',
    referenceHint: 'Every command, with examples',
    referenceTitle: 'Commands',
    referenceClose: 'Close',
    referenceTry: 'Try it',
    referenceTryLabel: 'Try the example: {name}',
    tryReplace: 'Trying this example replaces your program. If you haven’t saved it to a file, it will be lost. Try it anyway?',
    tryReplaceStored: 'Trying this example replaces your program, and the program saved earlier in this browser will be replaced too. If you haven’t saved them to a file, they will be lost. Try it anyway?',
    referenceNamesHu: 'In Hungarian:',
    referenceNamesEn: 'In English:',
    referenceGroupMovement: 'Movement',
    referenceGroupPen: 'Pen',
    referenceGroupControl: 'Control',
    referenceGroupVariables: 'Variables',
    referenceGroupProcedures: 'Procedures',
    referenceGroupOther: 'Other',
    errorUnexpectedChar: 'I don’t understand the character “{char}”.',
    errorUnknownCommand: 'I don’t know the command “{name}”.',
    errorUnknownCommandSuggestion: 'I don’t know the command “{name}”. Did you mean “{suggestion}”?',
    errorNotEnoughInputs: '“{name}” needs more input.',
    errorNoCommand: 'You gave me “{value}”, but you didn’t say what to do with it.',
    errorNotAReporter: 'The instruction “{name}” doesn’t give back a value, so it can’t go here.',
    errorWrongInputTypeNumber: '“{name}” needs a number here. You entered “{value}”.',
    errorWrongInputTypeWord: '“{name}” needs a word here. You entered “{value}”.',
    errorWrongInputTypeNumberOrWord: '“{name}” needs a number or a word here. You entered “{value}”.',
    errorNumberTooBig: 'That number is too big for me.',
    errorNotPositive: '“{name}” needs a number bigger than 0, but got “{value}”.',
    errorUnknownColor: 'I don’t know the colour “{color}”. I know these colours: {colors}.',
    errorNotAList: '“{name}” needs a list in [ ] as input, but got “{value}”.',
    errorNotInRepeat: '“{name}” only works inside a loop.',
    errorTooLong: 'This program runs too long, so I stopped it.',
    errorTooMuchOutput: 'This program prints too much, so I stopped it.',
    errorTooDeepParentheses: 'There are too many ( ) inside each other here.',
    errorTooDeepBrackets: 'There are too many [ ] inside each other here.',
    errorTooDeepInputs: 'Too many commands are nested inside one another. Try splitting this into smaller steps.',
    errorTooDeepRunning:
      'I stopped the program because too many instructions were running inside one another. ' +
      'Check for nested [ ] blocks or a procedure that keeps calling itself.',
    errorUnmatchedBracketOpenBracket: 'This [ is never closed with a ].',
    errorUnmatchedBracketCloseBracket: 'This ] has no [ to close.',
    errorUnmatchedBracketOpenParenthesis: 'This ( is never closed with a ).',
    errorUnmatchedBracketCloseParenthesis: 'This ) has no ( to close.',
    errorEmptyParentheses: 'These parentheses ( ) are empty. Put something between them.',
    errorTooMuchInParentheses: 'Use just one command or one value inside these parentheses.',
    errorUnsetVariable: 'The variable “:{name}” has no value yet.',
    errorDivideByZero: 'I can’t divide by zero.',
    errorMissingEnd: 'Add “{closer}” at the end of the procedure “{name}”.',
    errorNoProcedureName: 'Put the new procedure name right after “{name}”, on the same line.',
    errorPrimitiveRedefined: '“{name}” is already a command I know, so you can’t teach it again.',
    errorAlreadyDefined: 'A procedure already has the name “{name}”. Give the new one a different name.',
    errorToInsideList: '“{name}” can’t be inside [ ]: define a procedure on its own.',
    errorEndWithoutTo: '“{name}” only works at the end of a procedure definition.',
    errorNotInProcedure: '“{name}” only works inside a procedure.',
    errorNotABoolean: '“{name}” needs a true or false condition. Try “"true” or “"false”. You entered “{value}”.',
    errorNotPositiveWhole: '“{name}” needs a whole number bigger than 0, but got “{value}”.',
  },
};

// The string `key` in `lang`, with each `{name}` replaced by `params.name`.
export function translate(lang, key, params = {}) {
  return strings[lang][key].replace(/\{(\w+)\}/g, (_, name) => String(params[name]));
}

// The codes said by one of several strings, chosen by the error's params: the variant
// endings of their keys, and the one an error's params pick.
const errorVariants = {
  // With the closest known name, when there is one close enough (see parser.js).
  unknownCommand: { endings: ['', 'Suggestion'], pick: ({ suggestion }) => (suggestion ? 'Suggestion' : '') },
  // By the type of input that was expected.
  wrongInputType: {
    endings: ['Number', 'Word', 'NumberOrWord'],
    pick: ({ expected }) => ({ number: 'Number', word: 'Word', numberOrWord: 'NumberOrWord' })[expected],
  },
  // A syntax error (a `bracket` too many, or reporter calls in each other's `inputs`) or,
  // at run time, instruction lists and procedure calls running inside each other too deep.
  tooDeep: {
    endings: ['Parentheses', 'Brackets', 'Inputs', 'Running'],
    pick: ({ bracket, inputs }) =>
      ({ '(': 'Parentheses', '[': 'Brackets' })[bracket] ?? (inputs ? 'Inputs' : 'Running'),
  },
  unmatchedBracket: {
    endings: ['OpenBracket', 'CloseBracket', 'OpenParenthesis', 'CloseParenthesis'],
    pick: ({ bracket }) =>
      ({ '[': 'OpenBracket', ']': 'CloseBracket', '(': 'OpenParenthesis', ')': 'CloseParenthesis' })[bracket],
  },
};

const errorKeyOf = (code, ending = '') => `error${code[0].toUpperCase()}${code.slice(1)}${ending}`;

// The keys of every string that may say an error with this code.
export function errorKeys(code) {
  return (errorVariants[code]?.endings ?? ['']).map((ending) => errorKeyOf(code, ending));
}

// The key of the string that says this error ({ code, params }).
export function errorKey({ code, params = {} }) {
  return errorKeyOf(code, errorVariants[code]?.pick(params) ?? '');
}

// The message of a LogoError (or of its `code` and `params`) in `lang`, its params filled
// in. A param given in each language ({ en, hu }) is said in `lang`, and a list of names is
// joined with commas. A code with no string (a bug) is said as the code itself.
export function errorMessage(lang, error) {
  const key = errorKey(error);
  if (!(key in strings[lang])) return error.code;
  const params = {};
  for (const [name, value] of Object.entries(error.params ?? {})) {
    const said = value !== null && typeof value === 'object' && lang in value ? value[lang] : value;
    params[name] = Array.isArray(said) ? said.join(', ') : said;
  }
  return translate(lang, key, params);
}
