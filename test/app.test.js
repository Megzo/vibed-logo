// Smoke test of the page wiring: src/app.js on a hand-made fake DOM and canvas (no jsdom,
// no browser), asserting on the editor, the status line and the canvas drawing calls.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { init } from '../src/app.js';
import { commands } from '../src/commands.js';
import { languages, strings, translate } from '../src/i18n.js';
import { run } from '../src/interpreter.js';
import { seededRandom } from '../src/random.js';

function fakeContext(calls) {
  // Records every method call as [name, ...args] and every property set as ['set', name, value].
  return new Proxy(
    {},
    {
      get: (_, name) => (...args) => calls.push([name, ...args]),
      set: (_, name, value) => {
        calls.push(['set', name, value]);
        return true;
      },
    },
  );
}

const pageUrl = new URL('../index.html', import.meta.url);
const shippedHtml = () => activeMarkup(readFileSync(pageUrl, 'utf8'));

// Every start tag of a page, with its closing tag when the element is empty in the markup.
const startTags = /<([a-zA-Z][\w-]*)\b([^>]*)>(<\/\1>)?/g;

// Whether the fake page makes an element for a start tag with these attributes: it has an
// id, or it is marked for a UI string or a language.
const isWired = (attrs) => 'id' in attrs || Object.keys(attrs).some((name) => /^data-(i18n|lang)\b/.test(name));

// A localStorage, kept across page loads when the same one is passed to fakePage() again.
function fakeStorage(items = {}) {
  return {
    items,
    getItem: (key) => (key in items ? items[key] : null),
    setItem: (key, value) => {
      items[key] = String(value);
    },
  };
}

// Timers that run only when the test says so: `advance(ms)` runs every timer due by then.
function fakeTimers() {
  let now = 0;
  let next = 1;
  const pending = new Map();
  return {
    pending,
    setTimeout(callback, delay = 0) {
      pending.set(next, { callback, at: now + delay });
      return next++;
    },
    clearTimeout(id) {
      pending.delete(id);
    },
    advance(ms) {
      now += ms;
      for (const [id, { callback, at }] of [...pending]) {
        if (at <= now) {
          pending.delete(id);
          callback();
        }
      }
    },
  };
}

// The shipped index.html as a fake DOM: an element for every start tag with an id or a
// UI-string or language marker, with its attributes, in markup order.
function fakePage({ editorText = '', dpr = 2, width = 300, height = 200, storage = fakeStorage(), rawLineEndings = false } = {}) {
  const html = shippedHtml();
  const calls = [];
  const document = {
    listeners: {},
    addEventListener(type, listener) {
      (this.listeners[type] ??= []).push(listener);
    },
  };

  function element(props) {
    return {
      listeners: {},
      attrs: {},
      textContent: '',
      getAttribute(name) {
        return name in this.attrs ? this.attrs[name] : null;
      },
      setAttribute(name, value) {
        this.attrs[name] = String(value);
      },
      removeAttribute(name) {
        delete this.attrs[name];
      },
      addEventListener(type, listener) {
        (this.listeners[type] ??= []).push(listener);
      },
      // Bubbles from the element up to the document, like a real DOM event.
      dispatch(type, init = {}) {
        const event = {
          type,
          target: this,
          defaultPrevented: false,
          preventDefault() {
            this.defaultPrevented = true;
          },
          ...init,
        };
        // What the listeners returned: a test may await the promises of async ones.
        event.results = [];
        for (const listener of this.listeners[type] ?? []) event.results.push(listener(event));
        for (const listener of document.listeners[type] ?? []) event.results.push(listener(event));
        return event;
      },
      ...props,
    };
  }

  // One entry per start tag of the markup: its element, or null if it is not wired.
  const tags = [...html.matchAll(startTags)].map(([, tag, rest]) => {
    const attrs = attributes(`<${tag}${rest}>`);
    return isWired(attrs) ? element({ tag: tag.toLowerCase(), attrs }) : null;
  });
  const wired = tags.filter(Boolean);
  const byId = Object.fromEntries(wired.filter((el) => 'id' in el.attrs).map((el) => [el.attrs.id, el]));

  const classes = new Set();
  if (byId.editor) {
    // Like a browser's textarea, the value keeps every line ending as LF: a CRLF or a CR
    // set into it reads back as LF. With `rawLineEndings` it keeps them as set, so a test
    // can check that the page itself handles CRLF and CR.
    let value = '';
    Object.defineProperty(byId.editor, 'value', {
      get: () => value,
      set: (text) => {
        value = rawLineEndings ? String(text) : String(text).replace(/\r\n?/g, '\n');
      },
    });
    byId.editor.value = editorText;
    Object.assign(byId.editor, {
      selectionStart: 0,
      selectionEnd: 0,
      setSelectionRange(start, end) {
        this.selectionStart = start;
        this.selectionEnd = end;
      },
      focus() {
        document.activeElement = this;
      },
    });
  }
  if (byId.canvas) fakeCanvas(byId.canvas, { width, height }, calls);
  if (byId.status) {
    byId.status.textContent = 'Írj egy programot!';
    byId.status.classList = {
      toggle: (name, force) => (force ? classes.add(name) : classes.delete(name)),
      contains: (name) => classes.has(name),
    };
  }
  const body = element({});
  document.body = body;
  document.documentElement = { lang: attributes(html.match(/<html\b[^>]*>/i)[0]).lang };
  document.getElementById = (id) => byId[id] ?? null;
  // Only attribute selectors such as '[data-i18n], [data-lang]'.
  document.querySelectorAll = (selectors) => {
    const names = selectors.split(',').map((selector) => {
      const name = selector.trim().match(/^\[([\w-]+)\]$/)?.[1];
      assert.ok(name, `the fake page supports the selector ${selector}`);
      return name;
    });
    return wired.filter((el) => names.some((name) => name in el.attrs));
  };

  // The page's timers only run when a test calls timers.advance(ms).
  const timers = fakeTimers();
  // Every link the page made with document.createElement('a'), and the object URLs it made
  // and revoked: a Save clicks a link to a blob.
  const links = [];
  const blobs = new Map();
  let nextBlob = 1;
  document.visibilityState = 'visible';
  document.createElement = (tag) => {
    assert.equal(tag, 'a', 'the page only makes links');
    const link = element({ tag, clicks: 0, href: '', download: '' });
    link.click = function click() {
      this.clicks++;
    };
    links.push(link);
    return link;
  };
  if (byId['open-file']) {
    Object.assign(byId['open-file'], {
      value: '',
      files: [],
      clicks: 0,
      click() {
        this.clicks++;
      },
    });
  }

  const observers = [];
  // Every media query asked for, with its 'change' listeners and whether they are once-only.
  const mediaQueries = [];
  const window = {
    devicePixelRatio: dpr,
    localStorage: storage,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    // Every question the page asked with confirm(), answered with `confirmAnswer`.
    confirms: [],
    confirmAnswer: true,
    confirm(message) {
      this.confirms.push(message);
      return this.confirmAnswer;
    },
    listeners: {},
    addEventListener(type, listener) {
      (this.listeners[type] ??= []).push(listener);
    },
    dispatch(type, init = {}) {
      for (const listener of this.listeners[type] ?? []) listener({ type, ...init });
    },
    Blob,
    URL: {
      createObjectURL(blob) {
        const url = `blob:fake/${nextBlob++}`;
        blobs.set(url, blob);
        return url;
      },
      revokeObjectURL(url) {
        blobs.delete(url);
      },
    },
    matchMedia(query) {
      const mql = {
        media: query,
        listeners: [],
        addEventListener(type, listener, options) {
          this.listeners.push({ type, listener, once: options?.once === true });
        },
        removeEventListener(type, listener) {
          this.listeners = this.listeners.filter((l) => l.type !== type || l.listener !== listener);
        },
        // Fires 'change', dropping once-only listeners as a real MediaQueryList does.
        change() {
          const fired = this.listeners.filter((l) => l.type === 'change');
          this.listeners = this.listeners.filter((l) => l.type !== 'change' || !l.once);
          for (const { listener } of fired) listener({ media: query });
        },
      };
      mediaQueries.push(mql);
      return mql;
    },
    ResizeObserver: class {
      constructor(callback) {
        this.callback = callback;
        observers.push(this);
      }
      observe(target) {
        this.target = target;
      }
    },
  };

  return { document, window, body, ...byId, html, tags, wired, storage, calls, observers, mediaQueries, timers, links, blobs };
}

// The markup as the page shows it now: every wired element with its current attributes,
// and the current text of each one that is empty in index.html.
function shownMarkup(page) {
  const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  let i = 0;
  return page.html.replace(startTags, (match, tag, _, close) => {
    const el = page.tags[i++];
    if (!el) return match;
    const attrs = Object.entries(el.attrs).map(([name, value]) => ` ${name}="${escape(value)}"`);
    return `<${tag}${attrs.join('')}>${close ? escape(el.textContent) + close : ''}`;
  });
}

// A canvas whose CSS size is `size` ({ width, height }, possibly fractional; tests change it
// to resize the canvas). Like a real one, clientWidth and clientHeight are that size
// rounded to whole pixels, and getBoundingClientRect() has the exact size (the canvas has
// no border or padding).
function fakeCanvas(canvas, size, calls) {
  return Object.defineProperties(
    Object.assign(canvas, {
      size,
      width: 300,
      height: 150,
      getContext: (kind) => (kind === '2d' ? fakeContext(calls) : null),
      getBoundingClientRect() {
        return { x: 0, y: 0, top: 0, left: 0, ...size, right: size.width, bottom: size.height };
      },
    }),
    {
      clientWidth: { get: () => Math.round(size.width) },
      clientHeight: { get: () => Math.round(size.height) },
    },
  );
}

const ctrlEnter = { key: 'Enter', ctrlKey: true, metaKey: false };

test('on load the editor gets the Hungarian example and the canvas is sized for DPR 2', () => {
  const page = fakePage();
  init(page.document, page.window);
  assert.equal(page.editor.value, commands[0].example.hu);
  assert.equal(page.canvas.width, 600);
  assert.equal(page.canvas.height, 400);
  assert.ok(page.calls.some(([name]) => name === 'fill'), 'the turtle is drawn');
});

test('the starter program is read from the command table, not written into the page', () => {
  // Another Hungarian example in the table must show up in the editor as it is.
  const { example } = commands[0];
  const original = example.hu;
  example.hu = 'előre 37\nelőre 5';
  try {
    const page = fakePage();
    init(page.document, page.window);
    assert.equal(page.editor.value, 'előre 37\nelőre 5');
  } finally {
    example.hu = original;
  }
});

test('a program already in the editor is kept on load', () => {
  const page = fakePage({ editorText: 'fd 5' });
  init(page.document, page.window);
  assert.equal(page.editor.value, 'fd 5');
});

test('the Run button draws the program at DPR 2 and says it is done', () => {
  const page = fakePage();
  init(page.document, page.window);
  page.editor.value = 'előre 100';
  page.calls.length = 0;
  page.run.dispatch('click');

  assert.equal(page.status.textContent, 'Kész.');
  assert.equal(page.status.classList.contains('error'), false);
  assert.deepEqual(page.calls[0], ['setTransform', 1, 0, 0, 1, 0, 0]);
  assert.deepEqual(page.calls[1], ['clearRect', 0, 0, 600, 400]);
  // Logo origin in the centre, y up, one step = one CSS pixel = two device pixels.
  assert.deepEqual(page.calls[2], ['setTransform', 2, 0, 0, -2, 300, 200]);
  const moveTo = page.calls.findIndex(([name]) => name === 'moveTo');
  assert.deepEqual(page.calls.slice(moveTo, moveTo + 3), [
    ['moveTo', 0, 0],
    ['lineTo', 0, 100],
    ['stroke'],
  ]);
  // The turtle arrow is drawn at the end of the line, pointing north (heading 0).
  const arrow = turtleArrow(page.calls);
  assert.deepEqual(arrow.origin, [0, 100]);
  const [tipX, tipY] = arrow.tip;
  assert.ok(Math.abs(tipX) < 1e-9, `the tip is straight above the turtle, x is ${tipX}`);
  assert.ok(tipY > 100, `the tip is north of the turtle, y is ${tipY}`);
  for (const [x, y] of arrow.points) assert.ok(y <= tipY, `(${x}, ${y}) is not above the tip`);
});

test('each line is drawn with the colour and width of the pen it was drawn with', () => {
  const page = fakePage();
  init(page.document, page.window);
  page.editor.value = 'e 10 tsz "piros tv 5 e 10 tf e 10 tl tsz "KÉK e 10';
  page.calls.length = 0;
  page.run.dispatch('click');
  assert.equal(page.status.textContent, 'Kész.');
  // Each stroke of a line, before the turtle is drawn: the path it paints (everything since
  // the last beginPath) and the pen in effect.
  const strokes = [];
  let pen = {};
  let path = [];
  for (const [name, ...args] of page.calls.slice(0, page.calls.findIndex(([n]) => n === 'translate'))) {
    if (name === 'set' && (args[0] === 'strokeStyle' || args[0] === 'lineWidth')) pen = { ...pen, [args[0]]: args[1] };
    if (name === 'beginPath') path = [];
    if (name === 'moveTo' || name === 'lineTo') path.push([name, ...args]);
    if (name === 'stroke') strokes.push({ path, ...pen });
  }
  // Written out, not taken from the colour table: black, then red, then blue, and the width
  // set by `tv 5` stays 5 when the colour changes again.
  assert.deepEqual(strokes, [
    { path: [['moveTo', 0, 0], ['lineTo', 0, 10]], strokeStyle: '#2b2d42', lineWidth: 2 },
    { path: [['moveTo', 0, 10], ['lineTo', 0, 20]], strokeStyle: '#e63946', lineWidth: 5 },
    { path: [['moveTo', 0, 30], ['lineTo', 0, 40]], strokeStyle: '#1d4ed8', lineWidth: 5 },
  ]);
});

// The turtle arrow in Logo coordinates (y up), from the drawing calls: the canvas is
// already in Logo coordinates when the turtle is drawn (checked by the setTransform
// assertion), then translate() and rotate() place the path. `tip` is the path point
// farthest from the turtle's position.
function turtleArrow(calls) {
  const start = calls.findIndex(([name]) => name === 'translate');
  assert.ok(start >= 0, 'the turtle is drawn');
  const end = calls.findIndex(([name], i) => i > start && name === 'restore');
  let [tx, ty] = calls[start].slice(1);
  let angle = 0;
  const points = [];
  for (const [name, ...args] of calls.slice(start + 1, end)) {
    if (name === 'translate') [tx, ty] = [tx + args[0], ty + args[1]];
    if (name === 'rotate') angle += args[0];
    if (name === 'moveTo' || name === 'lineTo') {
      const [px, py] = args;
      points.push([
        tx + px * Math.cos(angle) - py * Math.sin(angle),
        ty + px * Math.sin(angle) + py * Math.cos(angle),
      ]);
    }
  }
  assert.ok(points.length >= 3, 'the arrow is a path');
  const origin = calls[start].slice(1);
  const away = ([x, y]) => Math.hypot(x - origin[0], y - origin[1]);
  const tip = points.reduce((best, p) => (away(p) > away(best) ? p : best));
  return { origin, tip, points };
}

test('an error is shown in the status line with its line number, and cleared by the next run', () => {
  const page = fakePage();
  init(page.document, page.window);
  page.editor.value = 'fd 10\nfoo 5';
  page.run.dispatch('click');
  assert.equal(page.status.textContent, '2. sor: Nem ismerem ezt a parancsot: „foo”.');
  assert.equal(page.status.classList.contains('error'), true);

  page.editor.value = 'fd 10';
  page.run.dispatch('click');
  assert.equal(page.status.textContent, 'Kész.');
  assert.equal(page.status.classList.contains('error'), false);
});

test('clicking an error, or Enter on it, selects its line in the editor', () => {
  // The editor keeps CRLF and CR as set, so the selection must count them itself.
  const page = fakePage({ rawLineEndings: true });
  init(page.document, page.window);
  const selected = () => page.editor.value.slice(page.editor.selectionStart, page.editor.selectionEnd);
  // Lines end with LF, CRLF or CR, as the lexer counts them.
  for (const program of ['fd 10\nfoo 5\nfd 20', 'fd 10\r\nfoo 5\r\nfd 20', 'fd 10\rfoo 5\rfd 20', 'fd 10\n\nfd [1']) {
    page.editor.value = program;
    page.run.dispatch('click');
    assert.equal(page.status.classList.contains('error'), true, program);
    assert.equal(page.status.getAttribute('tabindex'), '0', 'the error can be reached with the keyboard');
    assert.equal(page.status.getAttribute('title'), strings.hu.selectErrorHint);
    page.document.activeElement = null;
    page.status.dispatch('click');
    assert.equal(page.document.activeElement, page.editor, program);
    assert.equal(page.editor.value, program, 'the line endings are kept as set');
    assert.equal(selected(), program.endsWith('[1') ? 'fd [1' : 'foo 5', JSON.stringify(program));
  }
  // The last line, and Enter on the status line.
  page.editor.value = 'fd 10\nfd 20\nbar';
  page.run.dispatch('click');
  page.editor.setSelectionRange(0, 0);
  page.status.dispatch('keydown', { key: 'Enter', ctrlKey: false, metaKey: false });
  assert.equal(selected(), 'bar');

  // A message without a line selects nothing and is not offered as a link.
  page.editor.value = 'fd 10';
  page.run.dispatch('click');
  assert.equal(page.status.textContent, 'Kész.');
  assert.equal(page.status.getAttribute('tabindex'), null);
  assert.equal(page.status.getAttribute('title'), null);
  page.editor.setSelectionRange(1, 1);
  page.status.dispatch('click');
  assert.deepEqual([page.editor.selectionStart, page.editor.selectionEnd], [1, 1]);
});

test('after an edit, the error of the last run no longer selects a line', () => {
  const page = fakePage();
  init(page.document, page.window);
  page.editor.value = 'fd 10\nfoo 5';
  page.run.dispatch('click');
  assert.equal(page.status.getAttribute('tabindex'), '0');
  // A line inserted above the mistake: line 2 is now another one.
  page.editor.value = 'rt 90\nfd 10\nfoo 5';
  page.editor.dispatch('input');
  assert.equal(page.status.textContent, '2. sor: Nem ismerem ezt a parancsot: „foo”.', 'the message stays');
  assert.equal(page.status.classList.contains('error'), true);
  assert.equal(page.status.getAttribute('tabindex'), null);
  assert.equal(page.status.getAttribute('title'), null);
  page.editor.setSelectionRange(1, 1);
  page.status.dispatch('click');
  page.status.dispatch('keydown', { key: 'Enter', ctrlKey: false, metaKey: false });
  assert.deepEqual([page.editor.selectionStart, page.editor.selectionEnd], [1, 1]);
  // The next Run makes the new error clickable again.
  page.run.dispatch('click');
  page.status.dispatch('click');
  assert.equal(page.editor.value.slice(page.editor.selectionStart, page.editor.selectionEnd), 'foo 5');
});

test('the output panel under the editor shows the lines printed by the last run', () => {
  const page = fakePage();
  init(page.document, page.window);
  assert.equal(page.output.textContent, '');
  page.editor.value = 'kiír 2 + 3 * 4\nprint "hello';
  page.run.dispatch('click');
  assert.equal(page.status.textContent, 'Kész.');
  assert.equal(page.output.textContent, '14\nhello');
  // A runtime error keeps the lines printed before it.
  page.editor.value = 'print 1\nprint 1 / 0';
  page.run.dispatch('click');
  assert.equal(page.status.classList.contains('error'), true);
  assert.equal(page.output.textContent, '1');
  // A run that prints nothing empties it, and a rerun for a resize keeps the lines.
  page.editor.value = 'fd 10';
  page.run.dispatch('click');
  assert.equal(page.output.textContent, '');
  page.editor.value = 'print 3';
  page.run.dispatch('click');
  page.canvas.size.width = 400;
  for (const observer of page.observers) observer.callback([]);
  assert.equal(page.output.textContent, '3');

  // In the markup it comes after the editor, inside the editor's pane.
  const pane = page.html.match(/<section\b[^>]*\beditor-pane\b[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? '';
  assert.ok(pane.indexOf('id="output"') > pane.indexOf('id="editor"'), 'the output is under the editor');
});

test('a rerun for a resize draws with the random numbers of the run, a new run picks new ones', () => {
  const page = fakePage({ width: 300, height: 200 });
  // The seeds the page picks for its Runs, one each, in order.
  const seeds = [111, 222];
  init(page.document, page.window, { newSeed: () => seeds.shift() });
  const program = 'repeat 3 [print random 1000000] rt random 360 fd 1000';
  const printedWith = (seed) => run(program, { random: seededRandom(seed) }).output.join('\n');
  assert.notEqual(printedWith(111), printedWith(222));
  page.editor.value = program;
  page.calls.length = 0;
  page.run.dispatch('click');
  assert.equal(page.status.textContent, 'Kész.');
  assert.equal(page.output.textContent, printedWith(111));
  // A bigger canvas: the same numbers, so the same line, only fenced in differently.
  const direction = ([, x, y]) => Math.atan2(y, x);
  const line = drawnLine(page.calls).find((call) => call[0] === 'lineTo');
  page.canvas.size.width = 600;
  page.canvas.size.height = 400;
  page.calls.length = 0;
  for (const observer of page.observers) observer.callback([]);
  assert.equal(page.output.textContent, printedWith(111));
  const rerun = drawnLine(page.calls).find((call) => call[0] === 'lineTo');
  assert.ok(Math.abs(direction(rerun) - direction(line)) < 1e-9, JSON.stringify([line, rerun]));
  // Pressing Run again is a new run, with the next seed.
  page.run.dispatch('click');
  assert.equal(page.output.textContent, printedWith(222));
  assert.deepEqual(seeds, []);
});

test('a program that prints too much shows the lines kept and the tooMuchOutput error', () => {
  const page = fakePage();
  init(page.document, page.window);
  const word = 'a'.repeat(600);
  page.editor.value = 'print 1';
  page.run.dispatch('click');
  page.editor.value = `make "w "${word} repeat 900000 [print :w]`;
  page.run.dispatch('click');
  assert.equal(page.status.classList.contains('error'), true);
  assert.equal(page.status.textContent.endsWith('Ez a program túl sokat ír ki, ezért leállítottam.'), true);
  const lines = page.output.textContent.split('\n');
  assert.ok(lines.length > 1000, 'the lines printed before the error are shown');
  assert.ok(lines.every((line) => line === word));
});

// The line drawn by the program: the moveTo, lineTo and stroke of its first segment.
function drawnLine(calls) {
  const moveTo = calls.findIndex(([name]) => name === 'moveTo');
  return calls.slice(moveTo, moveTo + 3);
}

test('Ctrl+Enter and Cmd+Enter run the program in the editor whatever has the focus', () => {
  const page = fakePage();
  init(page.document, page.window);
  // A different program for each case, so each run must draw its own line.
  const cases = [
    ['body', ctrlEnter, 'fd 11'],
    ['run', ctrlEnter, 'fd 22'],
    ['editor', ctrlEnter, 'fd 33'],
    ['editor', { key: 'Enter', ctrlKey: false, metaKey: true }, 'fd 44'],
  ];
  for (const [target, keys, program] of cases) {
    const label = `${program} from ${target}`;
    page.editor.value = program;
    page.status.textContent = '';
    page.calls.length = 0;
    const event = page[target].dispatch('keydown', keys);
    assert.equal(page.status.textContent, 'Kész.', label);
    assert.deepEqual(
      drawnLine(page.calls),
      [['moveTo', 0, 0], ['lineTo', 0, Number(program.slice(3))], ['stroke']],
      label,
    );
    assert.equal(event.defaultPrevented, true, label);
  }
});

test('Enter without Ctrl does not run and stays a new line', () => {
  const page = fakePage();
  init(page.document, page.window);
  page.status.textContent = '';
  const event = page.editor.dispatch('keydown', { key: 'Enter', ctrlKey: false, metaKey: false });
  assert.equal(page.status.textContent, '');
  assert.equal(event.defaultPrevented, false);
});

test('resizing the canvas redraws it at the new size', () => {
  const page = fakePage();
  init(page.document, page.window);
  const [observer] = page.observers;
  assert.equal(observer.target, page.canvas);
  page.canvas.size.width = 400;
  observer.callback();
  assert.equal(page.canvas.width, 800);
  assert.equal(page.canvas.height, 400);
});

test('the program is fenced in by the canvas size, and rerun with the new size on resize', () => {
  const page = fakePage({ width: 300, height: 200 });
  init(page.document, page.window);
  page.editor.value = 'fd 1000';
  page.calls.length = 0;
  page.run.dispatch('click');
  assert.equal(page.status.textContent, 'Kész.');
  assert.deepEqual(drawnLine(page.calls), [['moveTo', 0, 0], ['lineTo', 0, 100], ['stroke']]);
  assert.ok(page.calls.some((call) => call[0] === 'translate' && call[1] === 0 && call[2] === 100));

  // A taller canvas reruns the program that was run, not what is in the editor now.
  page.editor.value = 'fd 5';
  page.canvas.size.height = 400;
  page.calls.length = 0;
  page.observers[0].callback();
  assert.deepEqual(drawnLine(page.calls), [['moveTo', 0, 0], ['lineTo', 0, 200], ['stroke']]);
});

test('a fractional canvas size is used exactly, for the fence and for the drawing', () => {
  const page = fakePage({ dpr: 2, width: 300, height: 200.5 });
  init(page.document, page.window);
  page.editor.value = 'fd 1000';
  page.calls.length = 0;
  page.run.dispatch('click');
  assert.equal(page.canvas.height, 401);
  // The origin is in the exact centre, and the fence is half the exact height away.
  assert.deepEqual(page.calls[2], ['setTransform', 2, 0, 0, -2, 300, 200.5]);
  assert.deepEqual(drawnLine(page.calls), [['moveTo', 0, 0], ['lineTo', 0, 100.25], ['stroke']]);

  // A resize to another fractional size reruns the program inside the new fence.
  page.canvas.size.height = 300.5;
  page.calls.length = 0;
  page.observers[0].callback();
  assert.deepEqual(page.calls[2], ['setTransform', 2, 0, 0, -2, 300, 300.5]);
  assert.deepEqual(drawnLine(page.calls), [['moveTo', 0, 0], ['lineTo', 0, 150.25], ['stroke']]);
});

test('the fence lands on the edges of the backing buffer when the size times DPR is not whole', () => {
  // 301 x 201 CSS px at DPR 1.5 is 451.5 x 301.5 device px, rounded to a 452 x 302 buffer.
  const page = fakePage({ dpr: 1.5, width: 301, height: 201 });
  init(page.document, page.window);
  page.editor.value = 'fd -1000';
  page.calls.length = 0;
  page.run.dispatch('click');
  assert.equal(page.canvas.width, 452);
  assert.equal(page.canvas.height, 302);

  // Logo (x, y) to device pixels, through the transform the drawing is made with.
  const [name, a, b, c, d, e, f] = page.calls[2];
  assert.equal(name, 'setTransform');
  assert.deepEqual([b, c], [0, 0]);
  const device = ([x, y]) => [a * x + e, d * y + f];
  const near = ([x, y], [wantX, wantY], label) =>
    assert.ok(Math.abs(x - wantX) < 1e-9 && Math.abs(y - wantY) < 1e-9, `${label}: (${x}, ${y})`);
  // Each edge of the fence is an edge of the buffer.
  near(device([-150.5, 100.5]), [0, 0], 'top left corner');
  near(device([150.5, -100.5]), [452, 302], 'bottom right corner');
  // The line run down into the bottom fence ends on the bottom edge of the buffer.
  const [, [, ...end]] = drawnLine(page.calls);
  assert.deepEqual(end, [0, -100.5]);
  near(device(end), [226, 302], 'end of the line');
});

test('a device pixel ratio change redraws the current result sharp at the new ratio', () => {
  const page = fakePage({ dpr: 2 });
  init(page.document, page.window);
  page.editor.value = 'fd 50';
  page.run.dispatch('click');

  // The CSS size stays the same; only the pixel ratio changes (zoom, another monitor).
  const watching = (dppx) =>
    page.mediaQueries.filter(
      (mql) => mql.media === `(resolution: ${dppx}dppx)` && mql.listeners.some((l) => l.type === 'change'),
    );
  assert.equal(watching(2).length, 1, 'watches the starting ratio');
  page.window.devicePixelRatio = 3;
  page.calls.length = 0;
  watching(2)[0].change();

  assert.equal(page.canvas.width, 900);
  assert.equal(page.canvas.height, 600);
  assert.deepEqual(page.calls[2], ['setTransform', 3, 0, 0, -3, 450, 300]);
  assert.deepEqual(drawnLine(page.calls), [['moveTo', 0, 0], ['lineTo', 0, 50], ['stroke']]);

  // Re-armed for the new ratio, and no longer listening for the old one.
  assert.equal(watching(2).length, 0, 'stops watching the old ratio');
  assert.equal(watching(3).length, 1, 'watches the new ratio');
  page.window.devicePixelRatio = 1;
  watching(3)[0].change();
  assert.equal(page.canvas.width, 300);
  assert.equal(page.canvas.height, 200);
  assert.equal(watching(1).length, 1);
});

// The markup the browser acts on: HTML comments removed.
function activeMarkup(html) {
  return html.replace(/<!--[\s\S]*?-->/g, '');
}

// The attributes of a start tag such as '<link rel="stylesheet" href="style.css">', as an
// object with lower-case names; an attribute without a value is ''.
function attributes(tag) {
  const attrs = {};
  const inside = tag.replace(/^<[a-zA-Z][\w-]*/, '').replace(/\/?>$/, '');
  for (const [, name, ...values] of inside.matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    attrs[name.toLowerCase()] = values.find((value) => value !== undefined) ?? '';
  }
  return attrs;
}

// The text inside the first element matching `startTag` (a regex source for its start
// tag), tags removed and white space collapsed, or null.
function textOf(html, startTag) {
  const match = html.match(new RegExp(`<([a-zA-Z][\\w-]*)\\b${startTag}[^>]*>([\\s\\S]*?)</\\1>`));
  return match ? match[2].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : null;
}

// The tag name of the element with the given id, or null.
function tagWithId(html, id) {
  return html.match(new RegExp(`<([a-zA-Z][\\w-]*)\\b[^>]*\\bid="${id}"`))?.[1].toLowerCase() ?? null;
}

// The rules of a stylesheet as { selectors, media, declarations }, comments removed.
// `media` is the @media condition the rule is in, or null at the top level.
function cssRules(css) {
  const rules = [];
  const open = [];
  let text = '';
  for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (ch === '{') {
      open.push(text.trim());
      text = '';
    } else if (ch === '}') {
      const prelude = open.pop();
      if (!prelude.startsWith('@')) {
        const declarations = {};
        for (const declaration of text.split(';')) {
          const colon = declaration.indexOf(':');
          if (colon > 0) declarations[declaration.slice(0, colon).trim()] = declaration.slice(colon + 1).trim();
        }
        const media = open.find((p) => p.startsWith('@media'))?.replace(/^@media\s*/, '') ?? null;
        rules.push({ selectors: prelude.split(',').map((sel) => sel.trim()), media, declarations });
      }
      text = '';
    } else {
      text += ch;
    }
  }
  return rules;
}

// The value of a property for a selector, from the last matching rule in that media context.
function cssValue(rules, selector, property, media = null) {
  const matching = rules.filter(
    (rule) => rule.selectors.includes(selector) && rule.media === media && property in rule.declarations,
  );
  return matching.at(-1)?.declarations[property];
}

// The number of tracks in a grid-template-columns value, e.g. 'minmax(260px, 2fr) 3fr' is 2.
function trackCount(value) {
  let depth = 0;
  let tracks = 0;
  let inTrack = false;
  for (const ch of value) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (depth === 0 && /\s/.test(ch)) inTrack = false;
    else if (!inTrack) {
      inTrack = true;
      tracks++;
    }
  }
  return tracks;
}

// The direct children of an element's inner HTML, as { tag, classes }.
function childElements(inner) {
  const voids = new Set(['area', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'wbr']);
  const children = [];
  let depth = 0;
  for (const [tag, closing, name] of inner.matchAll(/<(\/?)([a-zA-Z][\w-]*)\b[^>]*>/g)) {
    const lower = name.toLowerCase();
    if (closing) depth--;
    else {
      if (depth === 0) children.push({ tag: lower, classes: (attributes(tag).class ?? '').split(/\s+/).filter(Boolean) });
      if (!voids.has(lower) && !tag.endsWith('/>')) depth++;
    }
  }
  return children;
}

// Whether a selector may select the element: its last compound selector (after the last
// combinator) is checked for tag, classes and id. Pseudo-classes and attribute selectors
// are ignored, so this errs on the side of "may match".
function mayMatch(selector, { tag, classes, id = null }) {
  const last = selector.split(/\s*[\s>+~]\s*/).at(-1).replace(/::?[\w-]+(\([^)]*\))?|\[[^\]]*\]/g, '');
  const name = last.match(/^[a-zA-Z*][\w-]*/)?.[0].toLowerCase();
  if (name && name !== '*' && name !== tag) return false;
  if ([...last.matchAll(/\.([\w-]+)/g)].some(([, cls]) => !classes.includes(cls))) return false;
  return [...last.matchAll(/#([\w-]+)/g)].every(([, wanted]) => wanted === id);
}

test('the shipped index.html links files that exist and its entry script wires up the page', async () => {
  const pageUrl = new URL('../index.html', import.meta.url);
  const html = activeMarkup(readFileSync(pageUrl, 'utf8'));
  const exists = (href) => existsSync(fileURLToPath(new URL(href, pageUrl)));

  // One stylesheet, applied on screen: exactly rel="stylesheet" (not "alternate
  // stylesheet"), not disabled, and no media that leaves the screen out.
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map(([tag]) => attributes(tag));
  const stylesheets = links.filter((attrs) => /\bstylesheet\b/i.test(attrs.rel ?? ''));
  assert.equal(stylesheets.length, 1, 'one stylesheet link');
  const [stylesheet] = stylesheets;
  assert.equal(stylesheet.rel, 'stylesheet');
  assert.equal(stylesheet.href, 'style.css');
  assert.ok(exists(stylesheet.href), `stylesheet ${stylesheet.href} exists`);
  assert.ok(!('disabled' in stylesheet), 'the stylesheet is not disabled');
  assert.ok(
    !('media' in stylesheet) || /^\s*(all|screen)\s*$/i.test(stylesheet.media),
    `the stylesheet applies on screen, media is ${stylesheet.media}`,
  );

  // One entry script, run by the browser as a module: its only attribute is type="module".
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1, 'one entry script');
  const [, scriptAttributes, body] = scripts[0];
  assert.deepEqual(attributes(scriptAttributes), { type: 'module' });
  const imports = [...body.matchAll(/\bfrom\s+'([^']+)'/g)].map(([, path]) => path);
  assert.deepEqual(imports, ['./src/app.js']);
  for (const path of imports) assert.ok(exists(path), `module ${path} exists`);

  // The elements the page looks up must be in the markup, each of the right kind.
  const kinds = { editor: 'textarea', run: 'button', canvas: 'canvas', open: 'button', save: 'button', 'open-file': 'input' };
  for (const [id, tag] of Object.entries(kinds)) {
    assert.equal(tagWithId(html, id), tag, `#${id} is a <${tag}>`);
  }
  // Open's chooser is a file input, offering the files Open takes.
  const fileInput = attributes(html.match(/<input\b[^>]*\bid="open-file"[^>]*>/)[0]);
  assert.equal(fileInput.type, 'file', '#open-file is a file input');
  const accepted = (fileInput.accept ?? '').split(',').map((type) => type.trim().toLowerCase());
  for (const ending of ['.logo', '.txt']) assert.ok(accepted.includes(ending), `#open-file accepts ${ending} files`);
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => id));
  const page = fakePage();
  const lookedUp = [];
  const getElementById = page.document.getElementById;
  page.document.getElementById = (id) => {
    lookedUp.push(id);
    assert.ok(ids.has(id), `#${id} is in index.html`);
    return getElementById(id);
  };

  // Run the entry script itself, its relative imports resolved against index.html, with
  // the fake DOM as the page's globals.
  const entry = body.replace(/\bfrom\s+'([^']+)'/g, (_, path) => `from '${new URL(path, pageUrl)}'`);
  globalThis.document = page.document;
  globalThis.window = page.window;
  try {
    await import(`data:text/javascript,${encodeURIComponent(entry)}`);
  } finally {
    delete globalThis.document;
    delete globalThis.window;
  }

  assert.deepEqual([...lookedUp].sort(), ['canvas', 'editor', 'open', 'open-file', 'output', 'run', 'save', 'status']);
  assert.equal(page.editor.value, commands[0].example.hu, 'the entry script ran init');
  page.run.dispatch('click');
  assert.equal(page.status.textContent, 'Kész.');
});

// The visible strings of the page as shown, from its markup.
function visibleStrings(html) {
  const tag = (re) => html.match(re)?.[0] ?? '';
  return {
    title: html.match(/<title\b[^>]*>([^<]*)<\/title>/)?.[1].trim(),
    // The page heading: the turtle mark and the app name.
    brand: textOf(html, '[^>]*\\bclass="brand"'),
    run: textOf(html, '[^>]*\\bid="run"'),
    // The Run button's tooltip: its keyboard shortcut.
    runTitle: attributes(tag(/<button\b[^>]*\bid="run"[^>]*>/)).title,
    // The accessible name of the language switch's group.
    languageSwitchLabel: attributes(tag(/<[a-z]+\b[^>]*\brole="group"[^>]*>/))['aria-label'],
    paneTitles: [...html.matchAll(/<(\w+)\b[^>]*\bclass="[^"]*\bpane-title\b[^"]*"[^>]*>([^<]*)<\/\1>/g)].map(
      ([, , text]) => text.trim(),
    ),
    canvasLabel: attributes(tag(/<canvas\b[^>]*>/))['aria-label'],
    status: textOf(html, '[^>]*\\bid="status"'),
  };
}

test('the shipped page is in Hungarian', () => {
  const page = fakePage();
  init(page.document, page.window);
  const [htmlTag] = page.html.match(/<html\b[^>]*>/i) ?? [];
  assert.ok(htmlTag, 'index.html has an <html> tag');
  assert.equal(attributes(htmlTag).lang, 'hu');
  assert.equal(page.document.documentElement.lang, 'hu');

  const shown = visibleStrings(shownMarkup(page));
  assert.equal(shown.title, 'vibed-logo – Logo gyerekeknek');
  assert.equal(shown.brand, '▲ vibed-logo');
  // The Run button says "Futtatás", followed by its keyboard shortcut.
  assert.equal(shown.run, 'Futtatás Ctrl+Enter');
  assert.equal(shown.runTitle, 'Ctrl+Enter');
  assert.equal(shown.languageSwitchLabel, 'Nyelv');
  assert.deepEqual(shown.paneTitles, ['Program', 'Rajz']);
  assert.equal(shown.canvasLabel, 'A teknőc rajza');
  assert.equal(shown.status, 'Írj egy programot, majd nyomd meg a Futtatás gombot!');
});

// The language switch button of a language.
function switchButton(page, lang) {
  const button = page.wired.find((el) => el.attrs['data-lang'] === lang);
  assert.ok(button, `there is a switch button for ${lang}`);
  assert.equal(button.tag, 'button', `the ${lang} switch is a <button>`);
  return button;
}

// The elements inside the page's one <header>, in markup order, each as its tag name, its
// attributes and the text right after its start tag.
function headerElements(html) {
  const headers = [...html.matchAll(/<header\b[^>]*>([\s\S]*?)<\/header>/gi)];
  assert.equal(headers.length, 1, 'the page has one <header>');
  return [...headers[0][1].matchAll(/<([a-zA-Z][\w-]*)\b([^>]*)>([^<]*)/g)].map(([, tag, rest, text]) => ({
    tag: tag.toLowerCase(),
    attrs: attributes(`<${tag}${rest}>`),
    text: text.trim(),
  }));
}

test('the HU and EN switch buttons are <button>s in the page header, and nowhere else', () => {
  const page = fakePage();
  init(page.document, page.window);
  for (const current of languages) {
    switchButton(page, current).dispatch('click');
    const header = headerElements(shownMarkup(page));
    for (const lang of languages) {
      const inHeader = header.filter((el) => el.attrs['data-lang'] === lang);
      assert.deepEqual(
        inHeader.map((el) => [el.tag, el.text]),
        [['button', strings[lang].languageCode]],
        `the ${lang} switch is one <button> in the header when ${current} is on`,
      );
    }
  }
  const switches = page.wired.filter((el) => 'data-lang' in el.attrs);
  assert.deepEqual(
    switches.map((el) => el.attrs['data-lang']),
    languages,
    'the header switch buttons are the only language controls',
  );
});

test('the EN button switches every visible string to English, and HU switches back', () => {
  const page = fakePage();
  init(page.document, page.window);
  switchButton(page, 'en').dispatch('click');

  assert.equal(page.document.documentElement.lang, 'en');
  const shown = visibleStrings(shownMarkup(page));
  assert.equal(shown.title, 'vibed-logo – Logo for children');
  assert.equal(shown.brand, '▲ vibed-logo');
  assert.equal(shown.run, 'Run Ctrl+Enter');
  assert.equal(shown.runTitle, 'Ctrl+Enter');
  assert.equal(shown.languageSwitchLabel, 'Language');
  assert.deepEqual(shown.paneTitles, ['Program', 'Drawing']);
  assert.equal(shown.canvasLabel, "The turtle's drawing");
  assert.equal(shown.status, 'Write a program, then press Run!');

  switchButton(page, 'hu').dispatch('click');
  assert.equal(page.document.documentElement.lang, 'hu');
  assert.deepEqual(visibleStrings(shownMarkup(page)), {
    title: 'vibed-logo – Logo gyerekeknek',
    brand: '▲ vibed-logo',
    run: 'Futtatás Ctrl+Enter',
    runTitle: 'Ctrl+Enter',
    languageSwitchLabel: 'Nyelv',
    paneTitles: ['Program', 'Rajz'],
    canvasLabel: 'A teknőc rajza',
    status: 'Írj egy programot, majd nyomd meg a Futtatás gombot!',
  });
});

test("switching the language never replaces the child's program", () => {
  // A program of their own, the starter program they edited, in either language, and an
  // editor they cleared, which is not refilled with the starter program.
  const programs = ['fd 10\nelőre 20 ; my own', `${commands[0].example.hu}\n${commands[0].example.en}`, ''];
  for (const start of languages) {
    for (const program of programs) {
      const page = fakePage({ storage: fakeStorage({ 'vibedLogo.language': start }) });
      init(page.document, page.window);
      page.editor.value = program;
      for (const lang of [...languages.filter((l) => l !== start), start]) {
        switchButton(page, lang).dispatch('click');
        assert.equal(page.document.documentElement.lang, lang);
        assert.equal(page.editor.value, program, `the program is kept after switching to ${lang} from ${start}`);
      }
    }
  }
});

test('every marked string of the page is in the chosen language', () => {
  const page = fakePage();
  init(page.document, page.window);
  for (const lang of [...languages, ...[...languages].reverse()]) {
    switchButton(page, lang).dispatch('click');
    for (const el of page.wired) {
      const label = `<${el.tag}> in ${lang}`;
      if ('data-i18n' in el.attrs) assert.equal(el.textContent, strings[lang][el.attrs['data-i18n']], label);
      for (const attribute of ['aria-label', 'title']) {
        const key = el.attrs[`data-i18n-${attribute}`];
        if (key) assert.equal(el.attrs[attribute], strings[lang][key], `${attribute} of ${label}`);
      }
    }
  }
});

test('each switch button is labelled in its own language and pressed when its language is on', () => {
  const page = fakePage();
  init(page.document, page.window);
  for (const current of ['hu', 'en', 'hu']) {
    switchButton(page, current).dispatch('click');
    for (const lang of languages) {
      const button = switchButton(page, lang);
      assert.equal(button.textContent, strings[lang].languageCode);
      assert.equal(button.attrs.lang, lang);
      assert.equal(button.attrs['aria-label'], strings[lang].languageName);
      assert.equal(button.attrs['aria-pressed'], String(lang === current), `${lang} when ${current} is on`);
    }
  }
  assert.deepEqual(
    languages.map((lang) => switchButton(page, lang).textContent),
    ['HU', 'EN'],
  );
});

test('the language choice is stored and survives a reload', () => {
  const storage = fakeStorage();
  const first = fakePage({ storage });
  init(first.document, first.window);
  switchButton(first, 'en').dispatch('click');

  const reloaded = fakePage({ storage });
  init(reloaded.document, reloaded.window);
  assert.equal(reloaded.document.documentElement.lang, 'en');
  assert.equal(visibleStrings(shownMarkup(reloaded)).run, 'Run Ctrl+Enter');
  assert.equal(switchButton(reloaded, 'en').attrs['aria-pressed'], 'true');
  // The starter program is in the UI language too.
  assert.equal(reloaded.editor.value, commands[0].example.en);

  switchButton(reloaded, 'hu').dispatch('click');
  const again = fakePage({ storage });
  init(again.document, again.window);
  assert.equal(again.document.documentElement.lang, 'hu');
  assert.equal(again.editor.value, commands[0].example.hu);
});

test('without a usable stored choice the page is in Hungarian, and the switch still works', () => {
  const broken = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('SecurityError');
    },
  };
  for (const storage of [fakeStorage({ 'vibedLogo.language': 'de' }), broken, undefined]) {
    const page = fakePage();
    page.window.localStorage = storage;
    init(page.document, page.window);
    assert.equal(page.document.documentElement.lang, 'hu');
    assert.equal(visibleStrings(shownMarkup(page)).run, 'Futtatás Ctrl+Enter');
    switchButton(page, 'en').dispatch('click');
    assert.equal(visibleStrings(shownMarkup(page)).run, 'Run Ctrl+Enter');
  }
});

test('the status line says its message again in the new language', () => {
  const page = fakePage();
  init(page.document, page.window);
  page.run.dispatch('click');
  assert.equal(page.status.textContent, 'Kész.');
  switchButton(page, 'en').dispatch('click');
  assert.equal(page.status.textContent, 'Done.');

  page.editor.value = 'fd 10\nfoo 5';
  page.run.dispatch('click');
  assert.equal(page.status.textContent, 'Line 2: I don’t know the command “foo”.');
  assert.equal(page.status.classList.contains('error'), true);
  switchButton(page, 'hu').dispatch('click');
  assert.equal(page.status.textContent, '2. sor: Nem ismerem ezt a parancsot: „foo”.');
  assert.equal(page.status.classList.contains('error'), true);
});

test('an unknown colour lists the colour names in the UI language, again after a switch', () => {
  const page = fakePage();
  init(page.document, page.window);
  page.editor.value = 'e 10\ntsz "nemszín';
  page.run.dispatch('click');
  assert.equal(page.status.classList.contains('error'), true);
  const hu = page.status.textContent;
  assert.match(hu, /^2\. sor: /);
  assert.match(hu, /nemszín/);
  assert.match(hu, /fekete, fehér, .*piros/);
  assert.doesNotMatch(hu, /\bred\b/);
  switchButton(page, 'en').dispatch('click');
  const en = page.status.textContent;
  assert.match(en, /^Line 2: /);
  assert.match(en, /black, white, .*red/);
  assert.doesNotMatch(en, /piros/);
});

test('both keyword sets draw the same whatever the UI language', () => {
  const page = fakePage();
  init(page.document, page.window);
  for (const lang of languages) {
    switchButton(page, lang).dispatch('click');
    for (const name of [...commands[0].names.en, ...commands[0].names.hu]) {
      page.editor.value = `${name} 70`;
      page.calls.length = 0;
      page.run.dispatch('click');
      assert.equal(page.status.textContent, strings[lang].done, `${name} in ${lang}`);
      assert.deepEqual(drawnLine(page.calls), [['moveTo', 0, 0], ['lineTo', 0, 70], ['stroke']], `${name} in ${lang}`);
    }
  }
});

// The string and template literals of a JavaScript source, comments removed first.
function stringLiterals(source) {
  const code = source.replace(/\/\*[\s\S]*?\*\/|(^|[^:'"`\\])\/\/.*$/gm, '$1');
  return [...code.matchAll(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g)].map(([literal]) => literal.slice(1, -1));
}

test('no UI text is written into index.html or app.js: it all comes from src/i18n.js', () => {
  const html = shippedHtml();
  // No text in the markup, apart from the entry script and decorations hidden from
  // assistive technology.
  const text = html
    .replace(/<script\b[\s\S]*?<\/script>/g, '')
    .replace(/<(\w+)\b[^>]*\baria-hidden="true"[^>]*>[^<]*<\/\1>/g, '')
    .replace(/<[^>]*>/g, '')
    .trim();
  assert.equal(text, '', 'index.html has no text of its own');
  // No text in the attributes a person sees or hears either.
  for (const [tag] of html.matchAll(/<[a-zA-Z][^>]*>/g)) {
    for (const name of ['title', 'aria-label', 'placeholder', 'alt']) {
      assert.ok(!(name in attributes(tag)), `${tag} has no ${name} of its own`);
    }
  }

  // Every marker names a UI string.
  const keys = new Set(Object.keys(strings.hu));
  const markers = [...html.matchAll(/\bdata-i18n(?:-[\w-]+)?="([^"]*)"/g)].map(([, key]) => key);
  assert.ok(markers.length > 0, 'index.html marks where the UI strings go');
  for (const key of markers) assert.ok(keys.has(key), `${key} is a UI string`);
  // Every language has a switch button.
  const switches = [...html.matchAll(/\bdata-lang="([^"]*)"/g)].map(([, lang]) => lang);
  assert.deepEqual(switches, languages);

  // app.js spells out none of the UI strings.
  const literals = stringLiterals(readFileSync(new URL('../src/app.js', import.meta.url), 'utf8'));
  for (const lang of languages) {
    for (const [key, value] of Object.entries(strings[lang])) {
      for (const part of value.split(/\{\w+\}/).map((p) => p.trim()).filter((p) => p.length > 1)) {
        assert.ok(!literals.some((literal) => literal.includes(part)), `app.js spells out ${lang}.${key}: ${part}`);
      }
    }
  }
});

test('the shipped page puts the editor beside the canvas, and stacks them on narrow screens', () => {
  const html = activeMarkup(readFileSync(new URL('../index.html', import.meta.url), 'utf8'));
  const rules = cssRules(readFileSync(new URL('../style.css', import.meta.url), 'utf8'));

  // The editor, then the canvas, inside the .workspace grid.
  const workspace = html.match(/<(\w+)\b[^>]*\bclass="[^"]*\bworkspace\b[^"]*"[^>]*>([\s\S]*?)<\/\1>/);
  assert.ok(workspace, 'index.html has a .workspace element');
  const inside = workspace[2];
  assert.ok(inside.includes('id="editor"') && inside.includes('id="canvas"'), 'both panes are in it');
  assert.ok(inside.indexOf('id="editor"') < inside.indexOf('id="canvas"'), 'the editor comes first');

  // Side by side: a two-column grid.
  assert.equal(cssValue(rules, '.workspace', 'display'), 'grid');
  const columns = cssValue(rules, '.workspace', 'grid-template-columns');
  assert.ok(columns, '.workspace has grid columns');
  assert.equal(trackCount(columns), 2, `two columns side by side: ${columns}`);

  // The panes are placed by the grid itself, in source order: no rule, at any width,
  // puts them in a column, row or area of their own choosing (and so maybe the same one).
  const panes = childElements(inside);
  assert.equal(panes.length, 2, 'the editor pane and the canvas pane are the grid items');
  const placement = /^grid-(area|column|row)(-start|-end)?$/;
  for (const rule of rules) {
    for (const selector of rule.selectors) {
      if (!panes.some((pane) => mayMatch(selector, pane))) continue;
      for (const property of Object.keys(rule.declarations)) {
        assert.doesNotMatch(
          property,
          placement,
          `${selector} { ${property}: ${rule.declarations[property]} }${rule.media ? ` in @media ${rule.media}` : ''} places a pane`,
        );
      }
    }
  }
  for (const flow of rules.map((rule) => rule.selectors.includes('.workspace') && rule.declarations['grid-auto-flow'])) {
    if (flow) assert.doesNotMatch(flow, /column/, `.workspace { grid-auto-flow: ${flow} } puts the panes side by side`);
  }

  // Stacked: one column under a max-width media query.
  const narrow = [...new Set(rules.map((rule) => rule.media))].filter((media) =>
    /^\(\s*max-width\s*:\s*\d+px\s*\)$/.test(media ?? ''),
  );
  assert.ok(
    narrow.some((media) => {
      const stacked = cssValue(rules, '.workspace', 'grid-template-columns', media);
      return stacked !== undefined && trackCount(stacked) === 1;
    }),
    'a max-width media query stacks .workspace in one column',
  );
});

test('a long status message scrolls inside a bounded status line instead of squeezing the canvas', () => {
  const rules = cssRules(readFileSync(new URL('../style.css', import.meta.url), 'utf8'));
  // At most 30% of the viewport height: a vh length, or a min() with one among its terms.
  const maxHeight = cssValue(rules, '.status', 'max-height') ?? '';
  const terms = maxHeight.match(/^min\((.*)\)$/)?.[1].split(/,(?![^(]*\))/) ?? [maxHeight];
  assert.ok(
    terms.some((term) => {
      const vh = term.trim().match(/^(\d+(?:\.\d+)?|\.\d+)[dsl]?vh$/);
      return vh && Number(vh[1]) <= 30;
    }),
    `.status has a max-height of at most 30vh: ${maxHeight}`,
  );
  assert.match(cssValue(rules, '.status', 'overflow-y') ?? '', /^(auto|scroll)$/);
});

test('the header wraps its controls onto a new line instead of pushing Run off a narrow screen', () => {
  const html = shippedHtml();
  const rules = cssRules(readFileSync(new URL('../style.css', import.meta.url), 'utf8'));
  // The header is a flex row of the brand and the actions (the switch and Run); both rows
  // wrap, so on a 320 px phone the actions drop under the brand and Run under the switch.
  const header = html.match(/<header\b[^>]*>([\s\S]*?)<\/header>/);
  assert.ok(header, 'index.html has a <header>');
  const headerClasses = (attributes(header[0].match(/^<header\b[^>]*>/)[0]).class ?? '').split(/\s+/);
  assert.ok(headerClasses.includes('topbar'), 'the header is the .topbar');
  assert.deepEqual(
    childElements(header[1]).map(({ tag, classes }) => [tag, classes]),
    [
      ['h1', ['brand']],
      ['div', ['topbar-actions']],
    ],
  );
  assert.deepEqual(
    childElements(html.match(/<div\b[^>]*\bclass="topbar-actions"[^>]*>([\s\S]*?)<\/div>\s*<\/header>/)[1]).map(
      ({ classes }) => classes,
    ),
    [['lang-switch'], ['run']],
  );
  for (const selector of ['.topbar', '.topbar-actions']) {
    assert.equal(cssValue(rules, selector, 'display'), 'flex', `${selector} is a flex row`);
    assert.equal(cssValue(rules, selector, 'flex-wrap'), 'wrap', `${selector} wraps`);
  }
  // Run is never wider than the screen, even with a long label.
  assert.equal(cssValue(rules, '.run', 'max-width'), '100%');
});

// A CSS length in px: px, em, rem and lh lengths, and calc() with + - * / between them.
// `em` is the element's font size in px and `lh` its line height in px; rem is 16 px.
function lengthPx(value, { em = 16, lh = em * 1.2 } = {}) {
  const tokens = value.replace(/\bcalc\(/g, '(').match(/\d*\.?\d+(?:px|rem|em|lh)?|[-+*/()]/g) ?? [];
  let at = 0;
  const units = { px: 1, rem: 16, em, lh, '': 1 };
  const primary = () => {
    const token = tokens[at++];
    if (token === '(') {
      const inner = sum();
      at++;
      return inner;
    }
    const [, number, unit] = token.match(/^(\d*\.?\d+)(px|rem|em|lh)?$/);
    return Number(number) * units[unit ?? ''];
  };
  const product = () => {
    let result = primary();
    while (tokens[at] === '*' || tokens[at] === '/') result = tokens[at++] === '*' ? result * primary() : result / primary();
    return result;
  };
  const sum = () => {
    let result = product();
    while (tokens[at] === '+' || tokens[at] === '-') result = tokens[at++] === '+' ? result + product() : result - product();
    return result;
  };
  const result = sum();
  assert.equal(at, tokens.length, `a length: ${value}`);
  return result;
}

test('on a narrow screen the editor keeps at least four lines, and the output panel stays bounded', () => {
  const rules = cssRules(readFileSync(new URL('../style.css', import.meta.url), 'utf8'));
  // The editor's text: its font size, line height and padding (box-sizing is border-box).
  const em = lengthPx(cssValue(rules, '#editor', 'font-size'));
  const lh = Number(cssValue(rules, '#editor', 'line-height')) * em;
  const padding = lengthPx(cssValue(rules, '#editor', 'padding'), { em });
  const editorMin = lengthPx(cssValue(rules, '#editor', 'min-height') ?? '0', { em, lh });
  assert.ok(editorMin - 2 * padding >= 4 * lh, `#editor has room for four lines: min-height ${editorMin}px`);

  // The output panel scrolls within a bounded height, and gives way to the editor down to
  // its own minimum when the pane is short.
  const output = Object.fromEntries(
    ['font-size', 'max-height', 'min-height', 'overflow-y', 'flex'].map((p) => [p, cssValue(rules, '.output', p)]),
  );
  assert.ok(output['max-height'], '.output has a max-height');
  assert.match(output['overflow-y'] ?? '', /^(auto|scroll)$/);
  assert.notEqual(output.flex, 'none', '.output may shrink');
  const outputMin = lengthPx(output['min-height'] ?? '0', { em: lengthPx(output['font-size'] ?? '1rem') });

  // The narrow layout's editor row holds the editor pane at its smallest: both titles (0.8rem
  // text at a normal line height of about 1.25, 8 px padding above and below, a 1 px border
  // each, two on the output title), the editor, the output panel and the pane's border.
  const title = 0.8 * 16 * 1.25 + 16;
  const paneMin = title + 1 + editorMin + title + 2 + outputMin + 2;
  const narrow = [...new Set(rules.map((rule) => rule.media))].find((media) => /max-width/.test(media ?? ''));
  const rows = cssValue(rules, '.workspace', 'grid-template-rows', narrow) ?? '';
  const editorRow = rows.match(/^(max\([^)]*\)|\S+)/)?.[1] ?? '';
  const rowMin = Math.max(...[...editorRow.matchAll(/(\d*\.?\d+)px/g)].map((m) => Number(m[1])));
  assert.ok(rowMin >= paneMin, `the narrow editor row (${editorRow}) holds the editor pane (${Math.ceil(paneMin)}px)`);
});

// Types `text` into the editor: its new value, and the input event the browser fires.
function type(page, text) {
  page.editor.value = text;
  page.editor.dispatch('input');
}

// The program kept in the page's localStorage, or undefined.
const storedProgram = (page) => page.storage.items['vibedLogo.program'];

test('the program is saved as the child types, once they pause, and is back after a reload', () => {
  const storage = fakeStorage();
  const page = fakePage({ storage });
  init(page.document, page.window);
  const program = 'tanuld négyzet\n  ismételd 4 [előre 50 jobbra 90]\nvége\nnégyzet ; ŐŰ őű';
  // The typing pauses for less than the delay (500 ms) between key presses: nothing yet.
  type(page, 'tanuld');
  page.timers.advance(300);
  assert.equal(storedProgram(page), undefined, 'not stored at every key press');
  type(page, program);
  page.timers.advance(300);
  assert.equal(storedProgram(page), undefined, 'a new key press starts the wait again');
  page.timers.advance(199);
  assert.equal(storedProgram(page), undefined, 'not stored before the typing pauses for 500 ms');
  page.timers.advance(1);
  assert.equal(storedProgram(page), program);

  const reloaded = fakePage({ storage });
  init(reloaded.document, reloaded.window);
  assert.equal(reloaded.editor.value, program);
});

test('a program typed just before the page is left is saved then, without waiting', () => {
  for (const leave of [
    (page) => page.window.dispatch('pagehide'),
    (page) => {
      page.document.visibilityState = 'hidden';
      for (const listener of page.document.listeners.visibilitychange ?? []) listener({ type: 'visibilitychange' });
    },
  ]) {
    const page = fakePage();
    init(page.document, page.window);
    type(page, 'előre 42');
    leave(page);
    assert.equal(storedProgram(page), 'előre 42');
  }
  // Coming back to the page (visible again) stores nothing new.
  const page = fakePage();
  init(page.document, page.window);
  for (const listener of page.document.listeners.visibilitychange ?? []) listener({ type: 'visibilitychange' });
  page.window.dispatch('pagehide');
  assert.equal(storedProgram(page), undefined);
});

test('the welcome example is not saved: unedited, it follows the UI language after a reload', () => {
  const storage = fakeStorage();
  const page = fakePage({ storage });
  init(page.document, page.window);
  assert.equal(page.editor.value, commands[0].example.hu);
  switchButton(page, 'en').dispatch('click');
  page.run.dispatch('click');
  page.timers.advance(2000);
  page.window.dispatch('pagehide');
  assert.equal(storedProgram(page), undefined, 'loading, switching and running store no program');
  assert.equal(page.editor.value, commands[0].example.hu, 'the switch does not touch the editor');

  const reloaded = fakePage({ storage });
  init(reloaded.document, reloaded.window);
  assert.equal(reloaded.editor.value, commands[0].example.en);
});

test("an edited program is kept across a language switch and a reload, in the child's own words", () => {
  const storage = fakeStorage({ 'vibedLogo.language': 'en' });
  const page = fakePage({ storage });
  init(page.document, page.window);
  type(page, `${commands[0].example.en}\nelőre 5`);
  switchButton(page, 'hu').dispatch('click');
  page.timers.advance(2000);

  const reloaded = fakePage({ storage });
  init(reloaded.document, reloaded.window);
  assert.equal(reloaded.document.documentElement.lang, 'hu');
  assert.equal(reloaded.editor.value, `${commands[0].example.en}\nelőre 5`);
  assert.equal(reloaded.status.textContent, strings.hu.hint);
});

test('an emptied editor stays empty after a reload, and so does an empty file opened', async () => {
  const storage = fakeStorage({ 'vibedLogo.program': 'fd 10' });
  const page = fakePage({ storage });
  init(page.document, page.window);
  assert.equal(page.editor.value, 'fd 10');
  type(page, '');
  page.timers.advance(2000);
  assert.equal(storedProgram(page), '');
  const reloaded = fakePage({ storage });
  init(reloaded.document, reloaded.window);
  assert.equal(reloaded.editor.value, '', 'not the welcome example');

  // A file of only white space is opened as it is, and stays after a reload too.
  await open(reloaded, new File(['  \n'], 'üres.logo'));
  assert.equal(reloaded.editor.value, '  \n');
  const again = fakePage({ storage });
  init(again.document, again.window);
  assert.equal(again.editor.value, '  \n');
});

test('a program the browser already put in the editor wins over the saved one', () => {
  const page = fakePage({ editorText: 'fd 5', storage: fakeStorage({ 'vibedLogo.program': 'fd 10' }) });
  init(page.document, page.window);
  assert.equal(page.editor.value, 'fd 5');
});

test('without a usable localStorage the page still works and typing does not throw', () => {
  const broken = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };
  for (const storage of [broken, undefined]) {
    const page = fakePage();
    page.window.localStorage = storage;
    init(page.document, page.window);
    assert.equal(page.editor.value, commands[0].example.hu);
    type(page, 'előre 10');
    page.timers.advance(2000);
    page.window.dispatch('pagehide');
    page.run.dispatch('click');
    assert.equal(page.status.textContent, 'Kész.');
  }
});

test('when the program cannot be saved in the browser, the child is told once to save a file', async () => {
  // A storage that is full until the test makes room.
  let full = true;
  const items = {};
  const storage = {
    items,
    getItem: (key) => (key in items ? items[key] : null),
    setItem(key, value) {
      if (full) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      items[key] = String(value);
    },
  };
  const page = fakePage({ storage });
  init(page.document, page.window);
  type(page, 'fd 1');
  assert.equal(page.status.textContent, strings.hu.hint, 'not before the save is tried');
  page.timers.advance(500);
  assert.equal(page.status.textContent, strings.hu.autosaveFailed);
  assert.equal(page.status.classList.contains('error'), true);
  switchButton(page, 'en').dispatch('click');
  assert.equal(page.status.textContent, strings.en.autosaveFailed);

  // Said once: another failing save, typed or on leaving the page, does not say it again.
  page.run.dispatch('click');
  type(page, 'fd 2');
  page.timers.advance(500);
  type(page, 'fd 3');
  page.window.dispatch('pagehide');
  assert.equal(page.status.textContent, strings.en.done);

  // Once a save works again, the next failing one is said again.
  full = false;
  type(page, 'fd 4');
  page.timers.advance(500);
  assert.equal(storedProgram(page), 'fd 4');
  assert.equal(page.status.textContent, strings.en.done, 'a working save says nothing');
  full = true;
  type(page, 'fd 5');
  page.timers.advance(500);
  assert.equal(page.status.textContent, strings.en.autosaveFailed);

  // An opened file that cannot be saved in the browser says so too.
  full = false;
  type(page, 'fd 6');
  page.timers.advance(500);
  full = true;
  await open(page, new File(['előre 10'], 'csiga.logo'));
  assert.equal(page.editor.value, 'előre 10');
  assert.equal(page.status.textContent, strings.en.autosaveFailed);
  assert.notEqual(strings.hu.autosaveFailed, strings.en.autosaveFailed);
  assert.match(strings.hu.autosaveFailed, /\.logo/);
  assert.match(strings.en.autosaveFailed, /\.logo/);
});

test('the save-failed warning goes away once a save works again, unless another message replaced it', () => {
  let full = true;
  const items = {};
  const storage = {
    items,
    getItem: (key) => (key in items ? items[key] : null),
    setItem(key, value) {
      if (full) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      items[key] = String(value);
    },
  };
  const page = fakePage({ storage });
  init(page.document, page.window);
  type(page, 'fd 1');
  page.timers.advance(500);
  assert.equal(page.status.textContent, strings.hu.autosaveFailed);
  full = false;
  type(page, 'fd 2');
  page.timers.advance(500);
  assert.equal(storedProgram(page), 'fd 2');
  assert.equal(page.status.textContent, strings.hu.hint, 'the warning is gone');
  assert.equal(page.status.classList.contains('error'), false);

  // A newer message stays when a save works again.
  full = true;
  type(page, 'fd 3');
  page.timers.advance(500);
  assert.equal(page.status.textContent, strings.hu.autosaveFailed);
  type(page, 'fd 10\nfoo 5');
  page.run.dispatch('click');
  const error = page.status.textContent;
  full = false;
  page.timers.advance(500);
  assert.equal(storedProgram(page), 'fd 10\nfoo 5');
  assert.equal(page.status.textContent, error);
  assert.equal(page.status.classList.contains('error'), true);
});

// Clicks Save: the one link the page made for it, its file name and its blob.
function save(page) {
  const before = page.links.length;
  page.save.dispatch('click');
  assert.equal(page.links.length, before + 1, 'Save makes one link');
  const link = page.links.at(-1);
  assert.equal(link.clicks, 1, 'and clicks it');
  const blob = page.blobs.get(link.href);
  assert.ok(blob, 'the link is to a blob');
  return { name: link.download, blob };
}

// Chooses `file` (a File, or anything with a name and an arrayBuffer() method) with the Open
// button and its file chooser: a promise of the page having read it.
function choose(page, file) {
  const clicks = page['open-file'].clicks;
  page.open.dispatch('click');
  assert.equal(page['open-file'].clicks, clicks + 1, 'Open shows the file chooser');
  page['open-file'].files = [file];
  page['open-file'].value = `C:\\fakepath\\${file.name}`;
  return Promise.all(page['open-file'].dispatch('change').results);
}

// Opens `file` and waits until the page has read it.
async function open(page, file) {
  await choose(page, file);
}

// A file named `name` that is read only when the test calls `finish()`: a slow disk or a
// big file, read while the child goes on.
function slowFile(name, text) {
  let finish;
  const read = new Promise((resolve) => {
    finish = () => resolve(new TextEncoder().encode(text).buffer);
  });
  return { file: { name, arrayBuffer: () => read }, finish };
}

test('Save downloads the program as a UTF-8 .logo file', async () => {
  const page = fakePage();
  init(page.document, page.window);
  type(page, 'ismételd 4 [előre 50 jobbra 90] ; ŐŰ őű 🐢');
  const { name, blob } = save(page);
  assert.equal(name, `${strings.hu.defaultName}.logo`);
  assert.equal(blob.type, 'text/plain;charset=utf-8');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.deepEqual(bytes, new TextEncoder().encode('ismételd 4 [előre 50 jobbra 90] ; ŐŰ őű 🐢'));
  // The blob's URL is let go of once the download has started.
  page.timers.advance(60000);
  assert.equal(page.blobs.size, 0);
  // The default name is in the UI language.
  switchButton(page, 'en').dispatch('click');
  assert.equal(save(page).name, `${strings.en.defaultName}.logo`);
});

test('Open loads a .logo or .txt file into the editor, saves it and names the next Save', async () => {
  const storage = fakeStorage();
  const page = fakePage({ storage });
  init(page.document, page.window);
  const program = 'tanuld csillag\n  ismételd 5 [előre 100 jobbra 144]\nvége\ncsillag';
  await open(page, new File([program], 'csillag.logo'));
  assert.equal(page.editor.value, program);
  assert.equal(storedProgram(page), program, 'saved at once');
  assert.equal(page.status.textContent, translate('hu', 'opened', { name: 'csillag.logo' }));
  assert.equal(page.status.classList.contains('error'), false);
  assert.equal(page['open-file'].value, '', 'the same file can be opened again');
  assert.equal(save(page).name, 'csillag.logo');

  // A .txt file, with a byte order mark: the program without it, saved as a .logo file.
  await open(page, new File(['\uFEFFelőre 10'], 'Virág.TXT'));
  assert.equal(page.editor.value, 'előre 10');
  assert.equal(save(page).name, 'Virág.logo');

  const reloaded = fakePage({ storage });
  init(reloaded.document, reloaded.window);
  assert.equal(reloaded.editor.value, 'előre 10');
});

test('a saved file opens back to the same program, Hungarian letters and line breaks included', async () => {
  const page = fakePage();
  init(page.document, page.window);
  const program = 'tanuld négyzet :oldal\n  ismételd 4 [előre :oldal jobbra 90]\n\nvége\nnégyzet 50 ; áéíóöőúüű ÁÉÍÓÖŐÚÜŰ';
  type(page, program);
  const { name, blob } = save(page);
  type(page, 'fd 1');
  await open(page, new File([blob], name));
  assert.equal(page.editor.value, program);
});

test('a file with CRLF or CR line endings opens with LF, as the editor keeps it, and Open over it does not ask', async () => {
  for (const program of ['előre 10\r\njobbra 90\r\n', 'előre 10\rjobbra 90\r']) {
    const storage = fakeStorage();
    const page = fakePage({ storage });
    init(page.document, page.window);
    await open(page, new File([program], 'windows.logo'));
    assert.equal(page.editor.value, 'előre 10\njobbra 90\n');
    assert.equal(storedProgram(page), 'előre 10\njobbra 90\n', 'saved as the editor holds it');
    page.window.confirmAnswer = false;
    await open(page, new File(['hátra 5'], 'másik.logo'));
    assert.deepEqual(page.window.confirms, [], JSON.stringify(program));
    assert.equal(page.editor.value, 'hátra 5');
  }
});

test('Open refuses a file that is not .logo or .txt, and says so if a file cannot be read', async () => {
  const page = fakePage({ storage: fakeStorage({ 'vibedLogo.program': 'fd 10' }) });
  init(page.document, page.window);
  await open(page, new File(['not a program'], 'kép.png'));
  assert.equal(page.editor.value, 'fd 10');
  assert.equal(storedProgram(page), 'fd 10');
  assert.equal(page.status.textContent, translate('hu', 'openWrongType', { name: 'kép.png' }));
  assert.equal(page.status.classList.contains('error'), true);
  assert.equal(page.status.getAttribute('tabindex'), null, 'the message has no line to select');

  const unreadable = { name: 'elveszett.logo', arrayBuffer: () => Promise.reject(new Error('NotReadableError')) };
  await open(page, unreadable);
  assert.equal(page.editor.value, 'fd 10');
  assert.equal(page.status.textContent, translate('hu', 'openFailed', { name: 'elveszett.logo' }));
  assert.equal(page.status.classList.contains('error'), true);
  // Said again in the new language after a switch, like every status message.
  switchButton(page, 'en').dispatch('click');
  assert.equal(page.status.textContent, translate('en', 'openFailed', { name: 'elveszett.logo' }));

  // UTF-16 without a byte order mark decodes as UTF-8 with NUL characters: not text.
  page.status.textContent = '';
  await open(page, new File([Buffer.from('hátra 5', 'utf16le')], 'jegyzettömb.txt'));
  assert.equal(page.editor.value, 'fd 10', 'the draft is kept');
  page.timers.advance(2000);
  assert.equal(storedProgram(page), 'fd 10', 'and so is its stored copy');
  assert.equal(page.status.textContent, translate('en', 'openNotText', { name: 'jegyzettömb.txt' }));
  assert.equal(page.status.classList.contains('error'), true);

  // Closing the file chooser without a file changes nothing.
  page['open-file'].files = [];
  await Promise.all(page['open-file'].dispatch('change').results);
  assert.equal(page.editor.value, 'fd 10');
});

test('Open reads a .txt file saved in UTF-16, in either byte order', async () => {
  const program = 'ismételd 4 [előre 50 jobbra 90] ; ŐŰ őű\n';
  for (const swap of [false, true]) {
    const bytes = Buffer.from(`\uFEFF${program}`, 'utf16le');
    if (swap) bytes.swap16();
    const page = fakePage();
    init(page.document, page.window);
    await open(page, new File([bytes], 'jegyzettömb.txt'));
    assert.equal(page.editor.value, program, swap ? 'big-endian' : 'little-endian');
    assert.equal(storedProgram(page), program);
  }
});

test('Open refuses a file that is not UTF-8 text, keeping the program, and says why', async () => {
  const page = fakePage({ storage: fakeStorage({ 'vibedLogo.program': 'fd 10' }) });
  init(page.document, page.window);
  // "előre" in Latin-2 (ISO 8859-2): ő is the byte 0xF5, never valid in UTF-8.
  await open(page, new File([new Uint8Array([0x65, 0x6c, 0xf5, 0x72, 0x65])], 'régi.txt'));
  assert.equal(page.editor.value, 'fd 10');
  assert.equal(storedProgram(page), 'fd 10');
  assert.equal(page.status.textContent, translate('hu', 'openNotText', { name: 'régi.txt' }));
  assert.equal(page.status.classList.contains('error'), true);
  switchButton(page, 'en').dispatch('click');
  assert.equal(page.status.textContent, translate('en', 'openNotText', { name: 'régi.txt' }));
  assert.notEqual(strings.en.openNotText, undefined);
  assert.notEqual(strings.hu.openNotText, strings.en.openNotText);
});

test('Open asks before replacing a program not kept in a file, and keeps it if the child says no', async () => {
  for (const answer of [false, true]) {
    // A program from an earlier visit, kept only in localStorage, and an edit of it.
    const storage = fakeStorage({ 'vibedLogo.program': 'fd 77' });
    const page = fakePage({ storage });
    init(page.document, page.window);
    type(page, 'fd 77\nrt 90');
    page.timers.advance(2000);
    page.window.confirmAnswer = answer;
    await open(page, new File(['előre 10'], 'csiga.logo'));
    assert.deepEqual(page.window.confirms, [translate('hu', 'openReplace', { name: 'csiga.logo' })]);
    if (answer) {
      assert.equal(page.editor.value, 'előre 10');
      assert.equal(storedProgram(page), 'előre 10');
      assert.equal(page.status.textContent, translate('hu', 'opened', { name: 'csiga.logo' }));
    } else {
      assert.equal(page.editor.value, 'fd 77\nrt 90', 'no: the program stays');
      page.timers.advance(2000);
      page.window.dispatch('pagehide');
      assert.equal(storedProgram(page), 'fd 77\nrt 90', 'no: its saved copy stays');
      assert.notEqual(page.status.textContent, translate('hu', 'opened', { name: 'csiga.logo' }));
      assert.equal(save(page).name, `${strings.hu.defaultName}.logo`, 'no: the file does not name the next Save');
    }
  }
  // A program loaded from localStorage, unedited, is not in a file either.
  const page = fakePage({ storage: fakeStorage({ 'vibedLogo.program': 'fd 77' }) });
  init(page.document, page.window);
  await open(page, new File(['előre 10'], 'csiga.logo'));
  assert.equal(page.window.confirms.length, 1);
  // The question is in the UI language.
  switchButton(page, 'en').dispatch('click');
  type(page, 'fd 1');
  await open(page, new File(['előre 10'], 'csiga.logo'));
  assert.equal(page.window.confirms[1], translate('en', 'openReplace', { name: 'csiga.logo' }));
});

test('Open does not ask over the welcome example, an empty editor, or a program just opened', async () => {
  const opens = [
    // The welcome example, in the UI language and after a switch to the other one.
    async (page) => {},
    async (page) => switchButton(page, 'en').dispatch('click'),
    // An empty editor, or one of only white space.
    async (page) => type(page, ''),
    async (page) => type(page, ' \n\t'),
    // A program just opened from a file.
    async (page) => {
      type(page, 'fd 1');
      await open(page, new File(['előre 10'], 'első.logo'));
      assert.equal(page.window.confirms.length, 1);
      page.window.confirms.length = 0;
    },
  ];
  for (const [i, before] of opens.entries()) {
    const page = fakePage();
    init(page.document, page.window);
    await before(page);
    page.window.confirmAnswer = false;
    await open(page, new File(['előre 20'], 'második.logo'));
    assert.deepEqual(page.window.confirms, [], `case ${i}: nothing asked`);
    assert.equal(page.editor.value, 'előre 20', `case ${i}: opened`);
  }
  // The welcome example of a page loaded in English.
  const page = fakePage({ storage: fakeStorage({ 'vibedLogo.language': 'en' }) });
  init(page.document, page.window);
  page.window.confirmAnswer = false;
  await open(page, new File(['előre 20'], 'második.logo'));
  assert.deepEqual(page.window.confirms, []);
  // Once edited after the Open, it asks again.
  type(page, 'előre 20\nfd 3');
  await open(page, new File(['előre 30'], 'harmadik.logo'));
  assert.equal(page.window.confirms.length, 1);
  assert.equal(page.editor.value, 'előre 20\nfd 3');
});

test('after Save, Open over the same program still asks: the download may have been cancelled', async () => {
  for (const before of [
    (page) => type(page, 'fd 1'),
    // A program opened, edited, then saved.
    async (page) => {
      await open(page, new File(['előre 10'], 'első.logo'));
      type(page, 'előre 10\nfd 1');
    },
  ]) {
    const storage = fakeStorage();
    const page = fakePage({ storage });
    init(page.document, page.window);
    await before(page);
    const draft = page.editor.value;
    save(page);
    page.window.confirmAnswer = false;
    await open(page, new File(['előre 20'], 'második.logo'));
    assert.deepEqual(page.window.confirms, [translate('hu', 'openReplace', { name: 'második.logo' })]);
    assert.equal(page.editor.value, draft, 'no: the program stays');
    page.timers.advance(2000);
    page.window.dispatch('pagehide');
    assert.equal(storedProgram(page), draft, 'no: its saved copy stays');
  }
});

test('a typing save still waiting when a file is opened does not overwrite the opened program', async () => {
  for (const file of [new File(['előre 10'], 'csiga.logo'), slowFile('lassú.logo', 'előre 10')]) {
    const storage = fakeStorage();
    const page = fakePage({ storage });
    init(page.document, page.window);
    type(page, 'fd 1');
    page.timers.advance(100);
    if (file instanceof File) {
      await open(page, file);
    } else {
      // The typing save is still waiting while the file is read.
      const opening = choose(page, file.file);
      file.finish();
      await opening;
    }
    assert.equal(page.editor.value, 'előre 10');
    page.timers.advance(2000);
    page.window.dispatch('pagehide');
    assert.equal(storedProgram(page), 'előre 10');
    const reloaded = fakePage({ storage });
    init(reloaded.document, reloaded.window);
    assert.equal(reloaded.editor.value, 'előre 10');
  }
});

test('a file read slowly does not replace what the child typed meanwhile', async () => {
  const page = fakePage();
  init(page.document, page.window);
  const slow = slowFile('lassú.logo', 'előre 100');
  const opening = choose(page, slow.file);
  type(page, 'jobbra 90');
  slow.finish();
  await opening;
  assert.equal(page.editor.value, 'jobbra 90');
  page.timers.advance(2000);
  assert.equal(storedProgram(page), 'jobbra 90');
  assert.notEqual(page.status.textContent, translate('hu', 'opened', { name: 'lassú.logo' }));
  assert.equal(save(page).name, `${strings.hu.defaultName}.logo`, 'the file does not name the next Save');
});

test('a file read slowly does not replace a file opened after it', async () => {
  const page = fakePage();
  init(page.document, page.window);
  const slow = slowFile('lassú.logo', 'előre 100');
  const opening = choose(page, slow.file);
  await open(page, new File(['hátra 50'], 'gyors.logo'));
  slow.finish();
  await opening;
  assert.equal(page.editor.value, 'hátra 50');
  assert.equal(storedProgram(page), 'hátra 50');
  assert.equal(page.status.textContent, translate('hu', 'opened', { name: 'gyors.logo' }));
  assert.equal(save(page).name, 'gyors.logo');
});

test('an opened file replaces the program, so the last error no longer selects a line', async () => {
  const page = fakePage();
  init(page.document, page.window);
  type(page, 'fd 10\nfoo 5');
  page.run.dispatch('click');
  assert.equal(page.status.getAttribute('tabindex'), '0');
  await open(page, new File(['előre 20'], 'egyenes.logo'));
  assert.equal(page.status.getAttribute('tabindex'), null);
  page.editor.setSelectionRange(1, 1);
  page.status.dispatch('click');
  assert.deepEqual([page.editor.selectionStart, page.editor.selectionEnd], [1, 1]);
});
