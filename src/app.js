// UI wiring: runs the editor's program and shows the result on the canvas, in the output
// panel and in the status line, and fills in the UI strings in the chosen language. `init(document, window)`
// is called by index.html; the smoke test calls it with a fake DOM, and may pass
// `{ newSeed }`, the function giving the seed of each Run's random numbers: an unsigned
// 32-bit integer (not a fraction like Math.random() gives, which seededRandom() makes 0),
// and `{ requestAnimationFrame, cancelAnimationFrame }`, the repaints the turtle draws on
// at slow and fast speed (by default the window's own), and `{ now }`, the clock their
// times are on (by default `window.performance.now()`).

import { commands } from './commands.js';
import { examples } from './examples.js';
import { defaultLanguage, errorMessage, languages, translate } from './i18n.js';
import { run } from './interpreter.js';
import { seededRandom } from './random.js';
import { reference } from './reference.js';
import { render } from './render.js';
import {
  autosaver,
  baseName,
  isProgramFile,
  loadProgram,
  logoFileName,
  programFromFile,
  programKey,
  readItem,
  writeItem,
} from './storage.js';
import { canShare, maxLinkLength, programFromLink, shareLink } from './share.js';
import { toSVG } from './svg.js';

// Where the UI language choice is kept in localStorage.
const languageKey = 'vibedLogo.language';

// How long the typing must pause before the program is saved, in milliseconds.
const saveDelay = 500;

// How long a saved file's blob URL is kept after its download starts, in milliseconds: a
// browser may still be reading it a while after the click.
const downloadKeep = 40000;

// The background of a PNG picture: the canvas itself is transparent over the page's white.
const pictureBackground = '#ffffff';

// A new seed for a Run's random numbers: a whole number from 0 up to 2^32 - 1.
const randomSeed = () => Math.floor(Math.random() * 2 ** 32);

// How fast the turtle draws, as the speed switch says, kept in localStorage: at instant
// speed a Run shows the whole drawing at once; at fast and slow speed it replays the run's
// states (states.js), this many a second, the turtle drawn at each. Fast is one state a
// repaint on a usual 60 Hz screen. The pace is by the clock, not one state a repaint, on
// purpose: a drawing takes as long on any screen. A slow screen may skip a state between
// two repaints, but each frame has every line drawn so far, so only a turtle pose is
// skipped, never a line.
const speeds = ['instant', 'fast', 'slow'];
const speedKey = 'vibedLogo.speed';
// The whole time between two repaints counts while the page is visible, however long; a
// hidden tab gets no repaints, and the time it was hidden does not count: its drawing goes
// on where it was when the tab is back.
const statesPerSecond = { fast: 60, slow: 4 };

export function init(
  document,
  window,
  {
    newSeed = randomSeed,
    requestAnimationFrame = (callback) => window.requestAnimationFrame(callback),
    cancelAnimationFrame = (id) => window.cancelAnimationFrame(id),
    now = () => window.performance.now(),
  } = {},
) {
  const editor = document.getElementById('editor');
  const runButton = document.getElementById('run');
  const canvas = document.getElementById('canvas');
  const status = document.getElementById('status');
  const output = document.getElementById('output');
  const languageButtons = [...document.querySelectorAll('[data-lang]')];
  const speedButtons = [...document.querySelectorAll('[data-speed]')];
  const openButton = document.getElementById('open');
  const saveButton = document.getElementById('save');
  const fileInput = document.getElementById('open-file');
  const shareButton = document.getElementById('share');
  const pngButton = document.getElementById('export-png');
  const svgButton = document.getElementById('export-svg');
  const referenceButton = document.getElementById('reference-open');
  const referenceDialog = document.getElementById('reference');
  const referenceClose = document.getElementById('reference-close');
  const referenceList = document.getElementById('reference-list');
  const galleryButton = document.getElementById('gallery-open');
  const galleryDialog = document.getElementById('gallery');
  const galleryClose = document.getElementById('gallery-close');
  const galleryList = document.getElementById('gallery-list');

  // localStorage may be missing or refuse access (private mode, blocked storage): then the
  // language choice and the program last until the reload. Reading the property may throw
  // too.
  let storage = null;
  try {
    storage = window.localStorage;
  } catch {
    // Nothing is kept.
  }

  // The UI language is the stored choice, else Hungarian.
  const storedLanguage = readItem(storage, languageKey);
  let language = languages.includes(storedLanguage) ? storedLanguage : defaultLanguage;
  const text = (key, params) => translate(language, key, params);

  // A program the browser kept in the editor stays; else the saved program, else the
  // welcome example: the example of the first command in the table, in the UI language.
  // Only an edit saves the program, so an unedited welcome example is in the UI language of
  // the next load too, and a language switch, which never changes the editor, saves nothing.
  if (editor.value.trim() === '') editor.value = loadProgram(storage, commands[0].example[language]);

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
  // The result for the canvas as it is now: rerun first if its size changed since.
  function current() {
    const size = cssSize();
    if (size.width !== bounds.width || size.height !== bounds.height) execute();
    return result;
  }

  // The speed chosen last, else instant.
  const storedSpeed = readItem(storage, speedKey);
  let speed = speeds.includes(storedSpeed) ? storedSpeed : speeds[0];
  // The turtle drawing the last run at slow or fast speed, if it is: the states shown so far
  // (`shown`, from 0, the turtle at home on an empty canvas), how far it has got towards the
  // next ones (`progress`, in states), the time of the last repaint and the one asked for.
  // A resize reruns the program, and the drawing goes on with the states of the rerun.
  let playing = null;
  // What the canvas shows: the frame of the drawing going on, else the whole result.
  function picture() {
    const shown = current();
    return playing ? shown.states.frame(playing.shown) : shown;
  }
  function draw() {
    render(canvas, picture(), bounds, window.devicePixelRatio || 1);
  }
  // Shows the result of the run just made: at once at instant speed, or when it has no
  // states to replay; else from the start, a state at a time, on the repaints.
  function play() {
    stopPlaying();
    if (speed !== 'instant' && result.states.length > 0) {
      const animation = { shown: 0, progress: 0, last: null, request: null };
      const tick = (time) => {
        if (playing !== animation) return;
        if (animation.last !== null) {
          const gap = Math.max(time - animation.last, 0);
          animation.progress += (gap * statesPerSecond[speed]) / 1000;
        }
        animation.last = time;
        // Repaint times have float noise: a state due within a hair of now is due now.
        const shown = Math.floor(animation.progress + 1e-6);
        if (shown >= current().states.length) {
          playing = null;
          draw();
          return;
        }
        animation.request = requestAnimationFrame(tick);
        if (shown !== animation.shown) {
          animation.shown = shown;
          draw();
        }
      };
      playing = animation;
      animation.request = requestAnimationFrame(tick);
    }
    draw();
  }
  // Counts the time since the last repaint of the drawing going on at the speed it had, up
  // to now, before the speed changes: each speed paces only its own time.
  function settle() {
    if (!playing || playing.last === null) return;
    const time = now();
    playing.progress += (Math.max(time - playing.last, 0) * statesPerSecond[speed]) / 1000;
    playing.last = time;
  }
  // Stops the drawing going on, if it is, without drawing anything.
  function stopPlaying() {
    if (!playing) return;
    cancelAnimationFrame(playing.request);
    playing = null;
  }
  // Stops the drawing going on, if it is, and shows the whole drawing at once: an edit, an
  // Open or a shared link changes the program it was drawing.
  function finish() {
    if (!playing) return;
    stopPlaying();
    draw();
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
  // Every edit is saved once the typing pauses, and at once when the page is left or
  // hidden (a closed tab or a phone switching apps may never run the timer).
  // A save that fails (no storage, or a full or refusing one) would bring an older program
  // back on the next load: the child is told to save a file, once until a save works again.
  // A save that works then takes the warning away, unless another message has replaced it.
  let saveFailed = false;
  const saveFailedMessage = () => text('autosaveFailed');
  const saver = autosaver(storage, {
    delay: saveDelay,
    setTimeout: (callback, delay) => window.setTimeout(callback, delay),
    clearTimeout: (id) => window.clearTimeout(id),
    saved(ok) {
      if (!ok && !saveFailed) showStatus(saveFailedMessage, true, null);
      if (ok && message === saveFailedMessage) showStatus(() => text('hint'), false, null);
      saveFailed = !ok;
    },
  });
  // Each edit and each file chosen counts one more, so a file read that was started before
  // one knows it came too late (see Open).
  let readCount = 0;
  editor.addEventListener('input', () => {
    finish();
    readCount++;
    if (errorLine) showStatus(message, isError, null);
    saver.save(editor.value);
  });
  window.addEventListener('pagehide', saver.flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saver.flush();
    // The first repaint after the page is shown again only sets the time the drawing goes
    // on from.
    if (document.visibilityState === 'visible' && playing) playing.last = null;
  });

  // Save downloads the program as a UTF-8 text file, named after the file last opened, else
  // by the default name in the UI language. A browser never says whether the download was
  // made or cancelled, so a Save does not count as a copy kept in a file: only `opened`,
  // the program as the editor holds it after the last Open, is known to be in one.
  let fileName = null;
  let opened = null;
  // The name of a file of the program as it is now, with `ending`.
  const downloadName = (ending) => logoFileName(fileName ?? text('defaultName'), text('defaultName'), ending);
  // Downloads `blob` as the file `name`.
  function download(blob, name) {
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    window.setTimeout(() => window.URL.revokeObjectURL(url), downloadKeep);
  }
  saveButton.addEventListener('click', () => {
    download(new window.Blob([editor.value], { type: 'text/plain;charset=utf-8' }), downloadName('.logo'));
  });

  // PNG and SVG download the drawing of the last run, as the canvas shows it, without the
  // turtle. PNG is the canvas at its size and pixel ratio, drawn again on a canvas of its own
  // over white; a browser that cannot make it (no 2D context for a new canvas, or a canvas
  // too big for it, which gives no blob) downloads nothing, and the child is told. The
  // browser makes the PNG after the click, so its name is taken at the click: a file opened
  // meanwhile does not rename it. SVG is the lines as vectors, cropped to the drawing (toSVG).
  const pngFailed = () => showStatus(() => text('exportPngFailed'), true, null);
  pngButton.addEventListener('click', () => {
    const name = downloadName('.png');
    const picture = document.createElement('canvas');
    if (!picture.getContext('2d')) {
      pngFailed();
      return;
    }
    render(picture, current(), bounds, window.devicePixelRatio || 1, { background: pictureBackground, showTurtle: false });
    picture.toBlob((blob) => {
      if (blob) download(blob, name);
      else pngFailed();
    }, 'image/png');
  });
  svgButton.addEventListener('click', () => {
    download(new window.Blob([toSVG(current())], { type: 'image/svg+xml' }), downloadName('.svg'));
  });

  // Whether replacing the editor's program by `incoming` (from Open, a shared link, Try it
  // or the gallery) may lose work: the program in the editor, or the one saved in
  // localStorage (a draft a shared program hides until it is edited), is worth keeping and
  // kept nowhere else. A program is not when it is empty, an example of the reference (the
  // welcome example is the first one) or of the gallery in either language, unedited, the
  // same as `incoming`, or the program of the last file opened as the editor holds it
  // (`opened`); a shared program is never in a file.
  const lf = (program) => program.replace(/\r\n?/g, '\n');
  const isExample = (program) =>
    languages.some(
      (lang) =>
        reference(lang).some(({ entries }) => entries.some(({ example }) => example === program)) ||
        examples.some((example) => example.program[lang] === program),
    );
  const mayLose = (program, incoming) =>
    typeof program === 'string' &&
    program.trim() !== '' &&
    !isExample(program) &&
    lf(program) !== lf(incoming) &&
    lf(program) !== opened;
  const losesWork = (incoming) => mayLose(editor.value, incoming) || mayLose(readItem(storage, programKey), incoming);
  // Whether `incoming` may replace the editor's program, and so the saved one, at once: yes
  // when no work may be lost, else the child is asked `question`, or `storedQuestion` when
  // the saved program differs from the editor's and may be lost too (hidden behind a shared
  // program, or behind a program the browser put back in the editor). A typing save still
  // waiting is stored first, so the saved program is the editor's when it is a draft of it.
  function mayReplace(incoming, question, storedQuestion, params) {
    saver.flush();
    const saved = readItem(storage, programKey);
    const hidden = typeof saved === 'string' && lf(saved) !== lf(editor.value) && mayLose(saved, incoming);
    return !losesWork(incoming) || window.confirm(text(hidden ? storedQuestion : question, params));
  }

  // Open asks for a file; a .logo or .txt file replaces the program in the editor and is
  // saved at once. Another kind of file, one that cannot be read, or one that is not text in
  // UTF-8 (or UTF-16 with a byte order mark) changes nothing; so does a file whose reading
  // ends after an edit or after another file was chosen, or one the child says not to open
  // over a program that may not be kept in a file.
  openButton.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const [file] = fileInput.files;
    // Cleared, so choosing the same file again is a change too.
    fileInput.value = '';
    if (!file) return;
    const read = ++readCount;
    const { name } = file;
    if (!isProgramFile(name)) {
      showStatus(() => text('openWrongType', { name }), true, null);
      return;
    }
    let program;
    try {
      program = programFromFile(await file.arrayBuffer());
    } catch {
      program = undefined;
    }
    // A slow read must not replace what the child typed, or a file opened, meanwhile.
    if (read !== readCount) return;
    if (program === undefined) {
      showStatus(() => text('openFailed', { name }), true, null);
      return;
    }
    if (program === null) {
      showStatus(() => text('openNotText', { name }), true, null);
      return;
    }
    // Open saves the file's program at once, so the editor's program and the saved one would
    // both be lost: the child says whether to open the file over either. No keeps both.
    if (!mayReplace(program, 'openReplace', 'openReplaceStored', { name })) return;
    finish();
    editor.value = program;
    opened = editor.value;
    fileName = baseName(name);
    showStatus(() => text('opened', { name }), false, null);
    // Saved at once, as the editor holds it, after the typing save stored above, so the old
    // program never overwrites it. A failing save then says so instead.
    saver.save(editor.value);
    saver.flush();
  });
  // Share copies a link to this page, wherever it is served, with the program in its
  // fragment. A link longer than maxLinkLength is not made: such a program is better sent as
  // a file. Nor is one for a program with a NUL character, which no link or file opens, or
  // half of a surrogate pair, which is no text (`canShare`): the child is asked to delete
  // that invisible character. Without a clipboard (an insecure
  // page) or when it refuses, the link is shown in a prompt to copy by hand.
  shareButton.addEventListener('click', async () => {
    if (!canShare(editor.value)) {
      showStatus(() => text('shareNotText'), true, null);
      return;
    }
    const link = shareLink(window.location.href, editor.value);
    if (link.length > maxLinkLength) {
      showStatus(() => text('shareTooLong'), true, null);
      return;
    }
    try {
      await window.navigator.clipboard.writeText(link);
    } catch {
      showStatus(() => text('shareNotCopied'), false, null);
      window.prompt(text('shareCopyPrompt'), link);
      return;
    }
    showStatus(() => text('shareCopied'), false, null);
  });
  // A shared link (`#code=` in the page's fragment) opens its program in the editor, in
  // place of the saved one, which stays in localStorage until the child edits the shared
  // program. Like Open, it asks first when the editor's program or the saved one may be lost
  // (`losesWork`); a link with the editor's own program replaces nothing and asks nothing.
  // A broken or too long link changes nothing and says so. The fragment is then taken off
  // the address, so a reload brings back what is saved instead of asking again. A link
  // pasted into an open tab is a hashchange, and opens the same way.
  function openSharedLink() {
    const shared = programFromLink(window.location?.href);
    if (!shared) return;
    // The whole address without its fragment: a path alone that starts with `//` would be
    // read as another host.
    try {
      window.history.replaceState(null, '', window.location.href.split('#')[0]);
    } catch {
      // The fragment stays; a reload opens the link again.
    }
    if (shared.problem) {
      const key = shared.problem === 'tooLong' ? 'sharedTooLong' : 'sharedBroken';
      showStatus(() => text(key), true, null);
      return;
    }
    const same = lf(editor.value) === lf(shared.program);
    if (!same && losesWork(shared.program) && !window.confirm(text('sharedReplace'))) return;
    readCount++;
    // A shared program is in no file of the child's: it never becomes `opened`, so Open over
    // it asks.
    if (!same) {
      finish();
      editor.value = shared.program;
      fileName = null;
    }
    showStatus(() => text('sharedLoaded'), false, null);
  }
  openSharedLink();
  // A link pasted into this tab changes only the fragment: the page is not loaded again.
  window.addEventListener('hashchange', openSharedLink);

  status.addEventListener('click', selectErrorLine);
  status.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      selectErrorLine();
    }
  });

  // The command reference, a dialog: the list is made from the command table in the UI
  // language (reference.js), again on every language switch, so it never shows a name or
  // doc of its own. Each entry has its names in both languages, the names of its inputs, its
  // doc and its example, with a Try it button.
  function element(tag, className, content) {
    const made = document.createElement(tag);
    if (className) made.setAttribute('class', className);
    if (content !== undefined) made.textContent = content;
    return made;
  }
  function referenceEntry({ id, names, usage, doc, example }) {
    const entry = element('article', 'reference-entry');
    entry.setAttribute('data-entry', id);
    for (const line of names) {
      // Only the names are marked with their language: the label is in the UI language.
      const shown = element('p', 'reference-names');
      const held = line.lang ? element('span', 'reference-name-list') : shown;
      if (line.lang) {
        held.setAttribute('lang', line.lang);
        shown.append(element('span', 'reference-label', line.label), held);
      }
      for (const name of line.names) held.append(element('code', 'reference-name', name));
      entry.append(shown);
    }
    if (usage) {
      const shown = element('p', 'reference-usage');
      shown.append(element('code', 'reference-name', usage.name));
      for (const input of usage.inputs) shown.append(element('var', 'reference-input', input));
      entry.append(shown);
    }
    entry.append(element('p', 'reference-doc', doc));
    const tryButton = element('button', 'reference-try', text('referenceTry'));
    tryButton.setAttribute('type', 'button');
    tryButton.setAttribute('aria-label', text('referenceTryLabel', { name: names[0].names[0] }));
    tryButton.addEventListener('click', () => tryExample(example));
    const shown = element('div', 'reference-example-row');
    shown.append(element('pre', 'reference-example', example), tryButton);
    entry.append(shown);
    return entry;
  }
  function showReference() {
    const sections = [];
    for (const { title, entries } of reference(language)) {
      const section = element('section', 'reference-group');
      section.append(element('h3', 'reference-group-title', title));
      for (const entry of entries) section.append(referenceEntry(entry));
      sections.push(section);
    }
    referenceList.replaceChildren(...sections);
  }
  referenceButton.addEventListener('click', () => referenceDialog.showModal());
  referenceClose.addEventListener('click', () => referenceDialog.close());
  // A click on the dialog itself, not on its content, is on the backdrop around it.
  referenceDialog.addEventListener('click', (event) => {
    if (event.target === referenceDialog) referenceDialog.close();
  });

  // The example gallery, a dialog like the reference: a button for each example of
  // examples.js, with its title in the UI language and a picture of its drawing (the same
  // in both languages, a fixed seed for any random numbers), made again on every language
  // switch. A click loads the example's program in the UI language, as Try it does.
  function galleryItem({ id, title, program }) {
    const item = element('button', 'gallery-item');
    item.setAttribute('type', 'button');
    item.setAttribute('data-example', id);
    const picture = element('img', 'gallery-preview');
    // Decoration: the title names the button.
    picture.setAttribute('alt', '');
    const drawing = toSVG(run(program[language], { random: seededRandom(1) }));
    picture.setAttribute('src', `data:image/svg+xml,${encodeURIComponent(drawing)}`);
    item.append(picture, element('span', 'gallery-title', title[language]));
    item.addEventListener('click', () => tryExample(program[language], galleryDialog));
    return item;
  }
  function showGallery() {
    galleryList.replaceChildren(...examples.map(galleryItem));
  }
  galleryButton.addEventListener('click', () => galleryDialog.showModal());
  galleryClose.addEventListener('click', () => galleryDialog.close());
  galleryDialog.addEventListener('click', (event) => {
    if (event.target === galleryDialog) galleryDialog.close();
  });

  // Try it, or an example picked in the gallery, puts an example into the editor and runs
  // it, closing the dialog it was picked in. Like Open, it asks first when the editor's
  // program or the saved one may be lost, and saves the example at once, so the next
  // example tried asks nothing. The example is in no file: Save names it by default. A
  // file still being read no longer replaces it.
  function tryExample(example, dialog = referenceDialog) {
    if (!mayReplace(example, 'tryReplace', 'tryReplaceStored')) return;
    readCount++;
    editor.value = example;
    fileName = null;
    dialog.close();
    runProgram();
    // After the run, so a failing save says so instead of its status.
    saver.save(editor.value);
    saver.flush();
  }

  function runProgram() {
    source = editor.value;
    seed = newSeed();
    execute();
    play();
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
    showReference();
    showGallery();
    showStatus();
  }

  // The speed switch: the pressed button is the speed. Instant stops the drawing going on
  // and shows it whole; slow and fast go on with it at their own speed.
  function showSpeed() {
    for (const button of speedButtons) button.setAttribute('aria-pressed', String(button.getAttribute('data-speed') === speed));
  }
  for (const button of speedButtons) {
    button.addEventListener('click', () => {
      settle();
      speed = button.getAttribute('data-speed');
      writeItem(storage, speedKey, speed);
      showSpeed();
      if (speed === 'instant') finish();
    });
  }
  showSpeed();

  for (const button of languageButtons) {
    button.addEventListener('click', () => {
      language = button.getAttribute('data-lang');
      writeItem(storage, languageKey, language);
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
