// UI wiring: runs the editor's program and shows the result on the canvas, in the output
// panel and in the status line, and fills in the UI strings in the chosen language. `init(document, window)`
// is called by index.html; the smoke test calls it with a fake DOM, and may pass
// `{ newSeed }`, the function giving the seed of each Run's random numbers: an unsigned
// 32-bit integer (not a fraction like Math.random() gives, which seededRandom() makes 0).

import { commands } from './commands.js';
import { defaultLanguage, errorMessage, languages, translate } from './i18n.js';
import { run } from './interpreter.js';
import { seededRandom } from './random.js';
import { render } from './render.js';

// Where the UI language choice is kept in localStorage.
const languageKey = 'vibedLogo.language';

// A new seed for a Run's random numbers: a whole number from 0 up to 2^32 - 1.
const randomSeed = () => Math.floor(Math.random() * 2 ** 32);

export function init(document, window, { newSeed = randomSeed } = {}) {
  const editor = document.getElementById('editor');
  const runButton = document.getElementById('run');
  const canvas = document.getElementById('canvas');
  const status = document.getElementById('status');
  const output = document.getElementById('output');
  const languageButtons = [...document.querySelectorAll('[data-lang]')];

  // The UI language is the stored choice, else Hungarian. localStorage may be missing or
  // refuse access (private mode, blocked storage); then a choice lasts until the reload.
  let language = defaultLanguage;
  try {
    const stored = window.localStorage?.getItem(languageKey);
    if (languages.includes(stored)) language = stored;
  } catch {
    // Keep the default.
  }
  const text = (key, params) => translate(language, key, params);

  // The starter program is the example of the first command in the table, in the UI
  // language.
  if (editor.value.trim() === '') editor.value = commands[0].example[language];

  // The fence is the visible canvas: its CSS size is the run's bounds, in Logo steps.
  // When the size changes, the program that was run is run again inside the new fence.
  // The size is the exact, possibly fractional one (clientWidth and clientHeight round it),
  // and the same size is used for the drawing. The canvas has no border or padding, so
  // its bounding box is its content box.
  function cssSize() {
    const { width, height } = canvas.getBoundingClientRect();
    return { width, height };
  }
  let source = '';
  let bounds;
  let result;
  // Each Run picks the seed of its random numbers, and a rerun for a resize uses it again,
  // so a program using random keeps its drawing when the canvas changes size.
  let seed = 0;
  // The output panel shows the lines the last run printed, one per line.
  function execute() {
    bounds = cssSize();
    result = run(source, { bounds, random: seededRandom(seed) });
    output.textContent = result.output.join('\n');
  }
  function draw() {
    const size = cssSize();
    if (size.width !== bounds.width || size.height !== bounds.height) execute();
    render(canvas, result, bounds, window.devicePixelRatio || 1);
  }
  execute();

  // The status line keeps how to say its message, so a language switch can say it again,
  // and the line of the error it shows, if it has one: clicking the message (or Enter on
  // it) selects that line in the editor.
  let message = () => text('hint');
  let isError = false;
  let errorLine = null;
  function showStatus(newMessage = message, newIsError = isError, newErrorLine = errorLine) {
    message = newMessage;
    isError = newIsError;
    errorLine = newErrorLine;
    status.textContent = message();
    status.classList.toggle('error', isError);
    if (errorLine) {
      status.setAttribute('tabindex', '0');
      status.setAttribute('title', text('selectErrorHint'));
    } else {
      status.removeAttribute('tabindex');
      status.removeAttribute('title');
    }
  }

  // Selects the line of the error in the editor, counting lines as the lexer does (LF,
  // CRLF and CR each end one). The editor may have changed since the run: a line it no
  // longer has selects nothing.
  function selectErrorLine() {
    if (!errorLine) return;
    const breaks = /\r\n|\r|\n/g;
    const text = editor.value;
    let start = 0;
    for (let line = 1; ; line++) {
      const found = breaks.exec(text);
      if (line === errorLine) {
        editor.focus();
        editor.setSelectionRange(start, found ? found.index : text.length);
        return;
      }
      if (!found) return;
      start = breaks.lastIndex;
    }
  }
  // An edit may move the lines, so the line of the last run's error is no longer known:
  // the message stays, but no longer selects a line until the next Run.
  editor.addEventListener('input', () => {
    if (errorLine) showStatus(message, isError, null);
  });
  status.addEventListener('click', selectErrorLine);
  status.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      selectErrorLine();
    }
  });

  function runProgram() {
    source = editor.value;
    seed = newSeed();
    execute();
    draw();
    const { error } = result;
    if (error) {
      showStatus(
        () => (error.line ? text('errorAt', { line: error.line }) : '') + errorMessage(language, error),
        true,
        error.line,
      );
    } else {
      showStatus(() => text('done'), false, null);
    }
  }

  // Every marked element gets its UI string; each switch button is labelled in its own
  // language and pressed when it is the UI language.
  function showLanguage() {
    document.documentElement.lang = language;
    for (const element of document.querySelectorAll('[data-i18n]')) {
      element.textContent = text(element.getAttribute('data-i18n'));
    }
    for (const attribute of ['aria-label', 'title']) {
      for (const element of document.querySelectorAll(`[data-i18n-${attribute}]`)) {
        element.setAttribute(attribute, text(element.getAttribute(`data-i18n-${attribute}`)));
      }
    }
    for (const button of languageButtons) {
      const own = button.getAttribute('data-lang');
      button.textContent = translate(own, 'languageCode');
      button.setAttribute('lang', own);
      button.setAttribute('title', translate(own, 'languageName'));
      button.setAttribute('aria-label', translate(own, 'languageName'));
      button.setAttribute('aria-pressed', String(own === language));
    }
    showStatus();
  }

  for (const button of languageButtons) {
    button.addEventListener('click', () => {
      language = button.getAttribute('data-lang');
      try {
        window.localStorage?.setItem(languageKey, language);
      } catch {
        // Not stored: the choice lasts until the reload.
      }
      showLanguage();
    });
  }
  showLanguage();

  runButton.addEventListener('click', runProgram);
  // On the document, so Ctrl+Enter works whatever has the focus.
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      runProgram();
    }
  });

  new window.ResizeObserver(draw).observe(canvas);

  // A pixel ratio change (browser zoom, moving to another monitor) may keep the CSS size,
  // so the ResizeObserver does not fire. A resolution query matches only the current
  // ratio; when it stops matching, redraw and watch the new ratio instead.
  function watchPixelRatio() {
    const query = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    query.addEventListener(
      'change',
      () => {
        draw();
        watchPixelRatio();
      },
      { once: true },
    );
  }
  watchPixelRatio();

  draw();
}
