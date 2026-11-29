// Every UI string, keyed, in both languages. index.html marks where each one goes
// (`data-i18n`, `data-i18n-aria-label`, `data-i18n-title`) and app.js fills them in, so no
// UI text is written into the page or the wiring. Error messages (#10) and command names
// (commands.js) are not here.
//
// `languageCode` and `languageName` label the switch button of their own language, so each
// language is offered in its own words. `{name}` in a string is filled in by translate().

export const languages = ['hu', 'en'];
export const defaultLanguage = 'hu';

export const strings = {
  hu: {
    pageTitle: 'vibed-logo – Logo gyerekeknek',
    brand: 'vibed-logo',
    run: 'Futtatás',
    runShortcut: 'Ctrl+Enter',
    editorTitle: 'Program',
    canvasTitle: 'Rajz',
    canvasLabel: 'A teknőc rajza',
    hint: 'Írj egy programot, majd nyomd meg a Futtatás gombot!',
    done: 'Kész.',
    errorAt: '{line}. sor: ',
    languageSwitch: 'Nyelv',
    languageCode: 'HU',
    languageName: 'Magyar',
  },
  en: {
    pageTitle: 'vibed-logo – Logo for children',
    brand: 'vibed-logo',
    run: 'Run',
    runShortcut: 'Ctrl+Enter',
    editorTitle: 'Program',
    canvasTitle: 'Drawing',
    canvasLabel: "The turtle's drawing",
    hint: 'Write a program, then press Run!',
    done: 'Done.',
    errorAt: 'Line {line}: ',
    languageSwitch: 'Language',
    languageCode: 'EN',
    languageName: 'English',
  },
};

// The string `key` in `lang`, with each `{name}` replaced by `params.name`.
export function translate(lang, key, params = {}) {
  return strings[lang][key].replace(/\{(\w+)\}/g, (_, name) => String(params[name]));
}
