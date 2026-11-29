// Every UI string, keyed, in both languages. index.html marks where each one goes
// (`data-i18n`, `data-i18n-aria-label`, `data-i18n-title`) and app.js fills them in, so no
// UI text is written into the page or the wiring. Command names (commands.js) are not here,
// and neither are most error messages yet (#10): an error whose code has an
// `error<Code>` string here is said by errorMessage() in the UI language, the others in
// the English of src/errors.js.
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
    outputTitle: 'Kimenet',
    canvasTitle: 'Rajz',
    canvasLabel: 'A teknőc rajza',
    hint: 'Írj egy programot, majd nyomd meg a Futtatás gombot!',
    done: 'Kész.',
    errorAt: '{line}. sor: ',
    languageSwitch: 'Nyelv',
    languageCode: 'HU',
    languageName: 'Magyar',
    errorUnknownColor: 'Nem ismerem ezt a színt: "{color}". Ezeket a színeket ismerem: {colors}.',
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
    languageSwitch: 'Language',
    languageCode: 'EN',
    languageName: 'English',
    errorUnknownColor: 'I don\'t know the colour "{color}". I know these colours: {colors}.',
  },
};

// The string `key` in `lang`, with each `{name}` replaced by `params.name`.
export function translate(lang, key, params = {}) {
  return strings[lang][key].replace(/\{(\w+)\}/g, (_, name) => String(params[name]));
}

// The message of a LogoError in `lang`: its `error<Code>` string, if there is one, else the
// English message it was made with. A param given in each language ({ en, hu }) is said in
// `lang`, and a list of names is joined with commas.
export function errorMessage(lang, error) {
  const key = `error${error.code[0].toUpperCase()}${error.code.slice(1)}`;
  if (!(key in strings[lang])) return error.message;
  const params = {};
  for (const [name, value] of Object.entries(error.params)) {
    const said = value !== null && typeof value === 'object' && lang in value ? value[lang] : value;
    params[name] = Array.isArray(said) ? said.join(', ') : said;
  }
  return translate(lang, key, params);
}
