// Smoke test of the page wiring: src/app.js on a hand-made fake DOM and canvas (no jsdom,
// no browser), asserting on the editor, the status line and the canvas drawing calls.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { init } from '../src/app.js';
import { commands, syntaxForms } from '../src/commands.js';
import { languages, strings, translate } from '../src/i18n.js';
import { run } from '../src/interpreter.js';
import { seededRandom } from '../src/random.js';
import { examples } from '../src/examples.js';
import { reference } from '../src/reference.js';
import { maxLinkLength, shareLink } from '../src/share.js';
import { toSVG } from '../src/svg.js';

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

// Animation frames that run only when the test says so, as requestAnimationFrame and
// cancelAnimationFrame: `tick(ms)` is the next repaint, `ms` after the last one, and calls
// every callback asked for since with its time.
function fakeFrames() {
  let next = 1;
  const pending = new Map();
  return {
    pending,
    now: 1000,
    request: (callback) => {
      pending.set(next, callback);
      return next++;
    },
    cancel: (id) => {
      pending.delete(id);
    },
    tick(ms = 1000 / 60) {
      this.now += ms;
      const due = [...pending.values()];
      pending.clear();
      for (const callback of due) callback(this.now);
    },
  };
}

// The shipped index.html as a fake DOM: an element for every start tag with an id or a
// UI-string or language marker, with its attributes, in markup order.
// The page's address in a fake tab: `url` may have a fragment (a shared link).
const pageAddress = 'https://example.org/somewhere/vibed-logo/index.html';

// The elements the page may make for the command reference and the example gallery.
const referenceTags = ['section', 'h3', 'article', 'p', 'span', 'code', 'var', 'pre', 'button', 'div', 'img'];

function fakePage({ editorText = '', dpr = 2, width = 300, height = 200, storage = fakeStorage(), rawLineEndings = false, url = pageAddress } = {}) {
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
      // The elements put in it with append() or replaceChildren(), in order.
      children: [],
      append(...nodes) {
        this.children.push(...nodes);
      },
      replaceChildren(...nodes) {
        this.children = nodes;
      },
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
  // Every canvas the page made with document.createElement('canvas') (a PNG export draws
  // on one), each with its own drawing calls; toBlob() gives a blob of the asked type, or
  // null (as a browser does when the canvas is too big) when `canvasFails` is set; with
  // `contextFails` set, getContext('2d') gives null, as a browser out of canvases does. A browser
  // encodes the picture after the click: when `encodings` is an array, toBlob() puts a
  // function there that calls back, for the test to call when it likes.
  const canvases = [];
  document.canvasFails = false;
  document.contextFails = false;
  document.encodings = null;
  document.createElement = (tag) => {
    if (tag === 'canvas') {
      const made = fakeCanvas(element({ tag }), { width: 0, height: 0 }, []);
      made.calls = [];
      made.getContext = (kind) => (kind === '2d' && !document.contextFails ? fakeContext(made.calls) : null);
      made.toBlob = (callback, type) => {
        const encoded = () => callback(document.canvasFails ? null : new Blob(['PNG'], { type }));
        if (document.encodings) document.encodings.push(encoded);
        else encoded();
      };
      canvases.push(made);
      return made;
    }
    if (tag !== 'a') {
      // The reference and the gallery are built of plain elements.
      assert.ok(referenceTags.includes(tag), `the page only makes links, canvases and the reference's and gallery's elements, not <${tag}>`);
      return element({ tag });
    }
    const link = element({ tag, clicks: 0, href: '', download: '' });
    link.click = function click() {
      this.clicks++;
    };
    links.push(link);
    return link;
  };
  // A dialog shown with showModal() is open until close().
  for (const dialog of [byId.reference, byId.gallery].filter(Boolean)) {
    Object.assign(dialog, {
      open: false,
      showModal() {
        this.open = true;
      },
      close() {
        this.open = false;
      },
    });
  }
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

  // The address bar: `location` as the URL `url`, and history.replaceState() changing it
  // in place (relative to it, as in a browser).
  const location = {};
  const goTo = (address) => {
    const parsed = new URL(address, location.href);
    Object.assign(location, { href: parsed.href, hash: parsed.hash, pathname: parsed.pathname, search: parsed.search });
  };
  goTo(url);
  const history = {
    replaced: [],
    replaceState(state, unused, address) {
      this.replaced.push(address);
      goTo(address);
    },
  };
  // The clipboard: every text written to it, or a refusal when `refuse` is set (no
  // permission, an insecure page).
  const clipboard = {
    texts: [],
    refuse: false,
    writeText(text) {
      if (this.refuse) return Promise.reject(new Error('NotAllowedError'));
      this.texts.push(text);
      return Promise.resolve();
    },
  };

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
    // Every prompt() shown, as [message, default text].
    prompts: [],
    prompt(message, text) {
      this.prompts.push([message, text]);
      return null;
    },
    location,
    history,
    navigator: { clipboard },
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

  const frames = fakeFrames();
  return { document, window, body, ...byId, html, tags, wired, storage, calls, observers, mediaQueries, timers, frames, links, blobs, canvases, clipboard, history };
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
  const kinds = { editor: 'textarea', run: 'button', canvas: 'canvas', open: 'button', save: 'button', share: 'button', 'open-file': 'input', 'export-png': 'button', 'export-svg': 'button', 'reference-open': 'button', reference: 'dialog', 'reference-close': 'button', 'reference-list': 'div', 'gallery-open': 'button', gallery: 'dialog', 'gallery-close': 'button', 'gallery-list': 'div' };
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

  assert.deepEqual([...lookedUp].sort(), ['canvas', 'editor', 'export-png', 'export-svg', 'gallery', 'gallery-close', 'gallery-list', 'gallery-open', 'open', 'open-file', 'output', 'reference', 'reference-close', 'reference-list', 'reference-open', 'run', 'save', 'share', 'status']);
  assert.equal(page.editor.value, commands[0].example.hu, 'the entry script ran init');
  page.run.dispatch('click');
  assert.equal(page.status.textContent, 'Kész.');

  // The export buttons are labelled, with a tooltip, in the language of the page.
  const exportButtons = {
    hu: {
      'export-png': ['PNG', 'A rajz letöltése PNG képként, fehér háttéren'],
      'export-svg': ['SVG', 'A rajz letöltése SVG képként, amely nagyítva is éles marad'],
    },
    en: {
      'export-png': ['PNG', 'Download the drawing as a PNG picture, on white'],
      'export-svg': ['SVG', 'Download the drawing as an SVG picture, which stays sharp when enlarged'],
    },
  };
  for (const lang of ['en', 'hu']) {
    switchButton(page, lang).dispatch('click');
    const shown = shownMarkup(page);
    for (const [id, [label, title]] of Object.entries(exportButtons[lang])) {
      assert.equal(textOf(shown, `[^>]*\\bid="${id}"`), label, `#${id}'s label in ${lang}`);
      const tag = shown.match(new RegExp(`<button\\b[^>]*\\bid="${id}"[^>]*>`))[0];
      assert.equal(attributes(tag).title, title, `#${id}'s tooltip in ${lang}`);
    }
  }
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
  // The header is a flex row of the brand and the actions (the switch, the gallery and
  // reference buttons and Run); both rows wrap, so on a 320 px phone the actions drop under
  // the brand and Run under the switch.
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
    [['lang-switch'], ['gallery-button'], ['reference-button'], ['run']],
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

// Clicks Share and waits for the clipboard: the link copied, if any.
async function share(page) {
  const copied = page.clipboard.texts.length;
  await Promise.all(page.share.dispatch('click').results);
  return page.clipboard.texts.length > copied ? page.clipboard.texts.at(-1) : null;
}

test('Share copies a link to this page that holds the program, and says so', async () => {
  const page = fakePage({ url: `${pageAddress}?x=1#old` });
  init(page.document, page.window);
  const program = 'tanuld négyzet\n  ismételd 4 [előre 50 jobbra 90]\nvége\nnégyzet ; ŐŰ őű 🐢';
  type(page, program);
  const link = await share(page);
  assert.equal(link, shareLink(`${pageAddress}?x=1`, program));
  assert.ok(link.startsWith(`${pageAddress}?x=1#code=`), 'the page it is on, whatever its address');
  assert.equal(page.status.textContent, strings.hu.shareCopied);
  assert.equal(page.status.classList.contains('error'), false);
  // In the UI language.
  switchButton(page, 'en').dispatch('click');
  assert.equal(page.status.textContent, strings.en.shareCopied);
});

test('Share copies no link longer than 8,000 characters, and suggests a file instead', async () => {
  const page = fakePage();
  init(page.document, page.window);
  // The longest program whose link fits, and one character more.
  let fits = '';
  while (shareLink(page.window.location.href, `${fits}x`).length <= maxLinkLength) fits += 'x';
  type(page, fits);
  assert.equal(await share(page), shareLink(pageAddress, fits));
  type(page, `${fits}x`);
  assert.equal(await share(page), null, 'nothing copied');
  assert.equal(page.status.textContent, strings.hu.shareTooLong);
  assert.equal(page.status.classList.contains('error'), true);
  assert.deepEqual(page.window.prompts, []);
});

test('when the clipboard refuses the link, or there is none, the link is shown to copy by hand', async () => {
  for (const refuse of [(page) => (page.clipboard.refuse = true), (page) => delete page.window.navigator.clipboard]) {
    const page = fakePage();
    init(page.document, page.window);
    refuse(page);
    type(page, 'előre 10');
    assert.equal(await share(page), null);
    assert.deepEqual(page.window.prompts, [[strings.hu.shareCopyPrompt, shareLink(pageAddress, 'előre 10')]]);
    assert.equal(page.status.textContent, strings.hu.shareNotCopied);
  }
});

test('a copied link opens its program in a fresh tab, without saving it until the child edits it', async () => {
  const program = 'tanuld csillag\n  ismételd 5 [előre 100 jobbra 144]\nvége\ncsillag ; ŐŰ őű 🐢';
  const teacher = fakePage();
  init(teacher.document, teacher.window);
  type(teacher, program);
  const link = await share(teacher);

  const storage = fakeStorage({ 'vibedLogo.language': 'en' });
  const page = fakePage({ storage, url: link });
  init(page.document, page.window);
  assert.equal(page.editor.value, program);
  assert.equal(page.status.textContent, strings.en.sharedLoaded);
  assert.equal(page.status.classList.contains('error'), false);
  assert.deepEqual(page.window.confirms, [], 'nothing to lose, nothing asked');
  page.timers.advance(2000);
  page.window.dispatch('pagehide');
  assert.equal(storedProgram(page), undefined, 'not saved before an edit');
  page.run.dispatch('click');
  assert.equal(page.status.textContent, strings.en.done);
  type(page, `${program}\ncsillag`);
  page.timers.advance(2000);
  assert.equal(storedProgram(page), `${program}\ncsillag`, 'an edit is saved as usual');
});

test("a shared link asks before replacing the child's saved program, and keeps it if they say no", () => {
  const link = shareLink(`${pageAddress}?x=1`, 'előre 10');
  for (const answer of [false, true]) {
    const storage = fakeStorage({ 'vibedLogo.program': 'fd 77' });
    const page = fakePage({ storage, url: link });
    page.window.confirmAnswer = answer;
    init(page.document, page.window);
    assert.deepEqual(page.window.confirms, [strings.hu.sharedReplace]);
    // Either way the fragment is taken off the address, so a reload does not ask again.
    assert.deepEqual(page.history.replaced, [`${pageAddress}?x=1`]);
    assert.equal(page.window.location.hash, '');
    if (answer) {
      assert.equal(page.editor.value, 'előre 10');
      assert.equal(page.status.textContent, strings.hu.sharedLoaded);
    } else {
      assert.equal(page.editor.value, 'fd 77', 'no: the program stays');
      assert.equal(page.status.textContent, strings.hu.hint);
    }
    page.timers.advance(2000);
    page.window.dispatch('pagehide');
    assert.equal(storedProgram(page), 'fd 77', 'the saved program is not overwritten without an edit');
    // A reload, at the address without the fragment, brings back the saved program.
    const reloaded = fakePage({ storage, url: page.window.location.href });
    init(reloaded.document, reloaded.window);
    assert.equal(reloaded.editor.value, 'fd 77');
    assert.deepEqual(reloaded.window.confirms, []);
  }
});

test('taking the fragment off keeps the page where it is, even at a path starting with //', () => {
  // A path such as `//evil.example/x` read on its own is a host, not a path of this page.
  for (const address of ['https://example.org//evil.example/x?y=1', 'https://example.org//evil.example', `${pageAddress}?x=1`]) {
    const page = fakePage({ url: `${address}#code=ZmQgMTA` });
    init(page.document, page.window);
    assert.equal(page.editor.value, 'fd 10');
    assert.deepEqual(page.history.replaced, [address], address);
    assert.equal(page.window.location.href, address);
    assert.equal(page.window.location.hash, '');
  }
});

test('a shared link does not ask over the welcome example, an empty program or the same program', () => {
  const link = shareLink(pageAddress, 'előre 10\r\njobbra 90');
  for (const stored of [undefined, '', ' \n', commands[0].example.hu, commands[0].example.en, 'előre 10\njobbra 90']) {
    const storage = fakeStorage(stored === undefined ? {} : { 'vibedLogo.program': stored });
    const page = fakePage({ storage, url: link });
    page.window.confirmAnswer = false;
    init(page.document, page.window);
    assert.deepEqual(page.window.confirms, [], JSON.stringify(stored));
    assert.equal(page.editor.value, 'előre 10\njobbra 90');
  }
  // In the UI language.
  const page = fakePage({ storage: fakeStorage({ 'vibedLogo.language': 'en', 'vibedLogo.program': 'fd 77' }), url: link });
  init(page.document, page.window);
  assert.deepEqual(page.window.confirms, [strings.en.sharedReplace]);
});

test('a broken or too long link opens nothing, keeps the program and says why in a friendly way', () => {
  const cases = [
    ['#code=ZmQ gMTA', 'sharedBroken'],
    ['#code=_w', 'sharedBroken'],
    ['#code=Z', 'sharedBroken'],
    // The link for `fd 10` cut short by one character: never `fd 1`.
    ['#code=ZmQgMT', 'sharedBroken'],
    [`#code=${'A'.repeat(maxLinkLength)}`, 'sharedTooLong'],
  ];
  for (const [hash, key] of cases) {
    for (const stored of [{}, { 'vibedLogo.program': 'fd 77' }]) {
      const storage = fakeStorage({ ...stored });
      const page = fakePage({ storage, url: `${pageAddress}${hash}` });
      init(page.document, page.window);
      assert.equal(page.editor.value, stored['vibedLogo.program'] ?? commands[0].example.hu, hash);
      assert.equal(page.status.textContent, strings.hu[key], hash);
      assert.equal(page.status.classList.contains('error'), true);
      assert.deepEqual(page.window.confirms, []);
      assert.equal(page.window.location.hash, '', 'the broken fragment is taken off too');
      page.timers.advance(2000);
      page.window.dispatch('pagehide');
      assert.equal(storedProgram(page), stored['vibedLogo.program']);
      page.run.dispatch('click');
      assert.equal(page.status.textContent, strings.hu.done, 'the page still works');
    }
  }
  // Another fragment is not a shared link: nothing is said and the address stays.
  const page = fakePage({ url: `${pageAddress}#top` });
  init(page.document, page.window);
  assert.equal(page.status.textContent, strings.hu.hint);
  assert.deepEqual(page.history.replaced, []);
});

test('Open over a shared program asks: only a file opened counts as kept, and the draft saved before the link is still there', async () => {
  for (const stored of [{ 'vibedLogo.program': 'fd 77' }, {}]) {
    const page = fakePage({ storage: fakeStorage(stored), url: shareLink(pageAddress, 'előre 10') });
    init(page.document, page.window);
    page.window.confirms.length = 0;
    page.window.confirmAnswer = false;
    await open(page, new File(['előre 20'], 'első.logo'));
    const label = stored['vibedLogo.program'] ?? 'nothing saved';
    // With a draft saved before the link, the question says that draft goes too.
    const key = stored['vibedLogo.program'] ? 'openReplaceStored' : 'openReplace';
    assert.deepEqual(page.window.confirms, [translate('hu', key, { name: 'első.logo' })], label);
    assert.equal(page.editor.value, 'előre 10');
  }
  // An edited shared program is only in localStorage: Open asks.
  const edited = fakePage({ url: shareLink(pageAddress, 'előre 10') });
  init(edited.document, edited.window);
  type(edited, 'előre 10\nfd 1');
  edited.window.confirmAnswer = false;
  await open(edited, new File(['előre 20'], 'első.logo'));
  assert.equal(edited.window.confirms.length, 1);
  assert.equal(edited.editor.value, 'előre 10\nfd 1');
});

test('Open says when the program saved earlier in this browser, not only the one on screen, would be replaced', async () => {
  // Hidden behind a shared program, or behind a program the browser put back in the editor:
  // the saved draft is asked about in its own words, in both languages.
  for (const lang of ['hu', 'en']) {
    const hidden = [
      { url: shareLink(pageAddress, 'előre 10') },
      { url: shareLink(pageAddress, commands[0].example.hu) },
      { editorText: commands[0].example.hu },
      { editorText: 'előre 40' },
    ];
    for (const options of hidden) {
      const page = fakePage({ storage: fakeStorage({ 'vibedLogo.program': 'fd 77', 'vibedLogo.language': lang }), ...options });
      init(page.document, page.window);
      page.window.confirms.length = 0;
      page.window.confirmAnswer = false;
      await open(page, new File(['előre 20'], 'első.logo'));
      assert.deepEqual(page.window.confirms, [translate(lang, 'openReplaceStored', { name: 'első.logo' })], JSON.stringify(options));
      assert.equal(storedProgram(page), 'fd 77');
    }
    // The saved draft on screen, edited or not (its typing save still waiting), is the
    // program on screen: the usual question.
    for (const edit of ['', '\nfd 1']) {
      const page = fakePage({ storage: fakeStorage({ 'vibedLogo.program': 'fd 77', 'vibedLogo.language': lang }) });
      init(page.document, page.window);
      if (edit) type(page, `fd 77${edit}`);
      page.window.confirmAnswer = false;
      await open(page, new File(['előre 20'], 'első.logo'));
      assert.deepEqual(page.window.confirms, [translate(lang, 'openReplace', { name: 'első.logo' })], JSON.stringify(edit));
      assert.equal(page.editor.value, `fd 77${edit}`);
    }
  }
  assert.notEqual(strings.hu.openReplaceStored, strings.hu.openReplace);
  assert.notEqual(strings.en.openReplaceStored, strings.en.openReplace);
});

test('declining Open after a shared link keeps the draft saved before it, in the editor and after a reload', async () => {
  // The shared program is accepted over the saved draft, which stays only in localStorage.
  // Even a link with the welcome example, which is never worth keeping itself, must not let
  // Open overwrite that draft unasked.
  for (const shared of ['előre 10', commands[0].example.hu]) {
    const storage = fakeStorage({ 'vibedLogo.program': 'fd 77' });
    const page = fakePage({ storage, url: shareLink(pageAddress, shared) });
    init(page.document, page.window);
    assert.deepEqual(page.window.confirms, [strings.hu.sharedReplace]);
    assert.equal(page.editor.value, shared);
    page.window.confirmAnswer = false;
    await open(page, new File(['előre 20'], 'első.logo'));
    assert.equal(page.window.confirms.length, 2, 'Open asks too');
    assert.equal(page.editor.value, shared, 'no: the editor stays');
    page.timers.advance(2000);
    page.window.dispatch('pagehide');
    assert.equal(storedProgram(page), 'fd 77', 'no: the saved draft stays');
    const reloaded = fakePage({ storage, url: page.window.location.href });
    init(reloaded.document, reloaded.window);
    assert.equal(reloaded.editor.value, 'fd 77');
  }
  // A program the browser put back in the editor hides the saved draft the same way.
  const storage = fakeStorage({ 'vibedLogo.program': 'fd 77' });
  const page = fakePage({ editorText: commands[0].example.hu, storage });
  init(page.document, page.window);
  page.window.confirmAnswer = false;
  await open(page, new File(['előre 20'], 'első.logo'));
  assert.equal(page.window.confirms.length, 1);
  assert.equal(storedProgram(page), 'fd 77');
  // Nor is a file the same as the saved draft, or the draft the last file opened, asked about.
  page.window.confirms.length = 0;
  await open(page, new File(['fd 77'], 'vázlat.logo'));
  assert.deepEqual(page.window.confirms, []);
  page.history.replaceState(null, '', shareLink(pageAddress, 'előre 30'));
  page.window.dispatch('hashchange');
  assert.deepEqual(page.window.confirms, []);
  assert.equal(page.editor.value, 'előre 30');
});

test('a link pasted into the open tab opens its program too, asking first over an edited one', async () => {
  const page = fakePage();
  init(page.document, page.window);
  const before = (await save(page)).name;
  await open(page, new File(['előre 5'], 'csiga.logo'));
  type(page, 'előre 5\nfd 1');
  // Only the fragment changes, so the page is not loaded again: the browser says hashchange.
  page.history.replaceState(null, '', shareLink(pageAddress, 'előre 10'));
  page.window.confirmAnswer = false;
  page.window.dispatch('hashchange');
  assert.deepEqual(page.window.confirms, [strings.hu.sharedReplace]);
  assert.equal(page.editor.value, 'előre 5\nfd 1');
  assert.equal(page.window.location.hash, '');
  page.history.replaceState(null, '', shareLink(pageAddress, 'előre 10'));
  page.window.confirmAnswer = true;
  page.window.dispatch('hashchange');
  assert.equal(page.editor.value, 'előre 10');
  assert.equal(page.status.textContent, strings.hu.sharedLoaded);
  // A shared program has no file name: Save names it by the default name again.
  assert.equal(save(page).name, before);
  page.window.dispatch('hashchange');
  assert.equal(page.window.confirms.length, 2, 'an empty fragment changes nothing');
});

test('a file read slowly does not replace a shared program opened meanwhile', async () => {
  const page = fakePage();
  init(page.document, page.window);
  const slow = slowFile('lassú.logo', 'előre 100');
  const opening = choose(page, slow.file);
  page.history.replaceState(null, '', shareLink(pageAddress, 'hátra 50'));
  page.window.dispatch('hashchange');
  slow.finish();
  await opening;
  assert.equal(page.editor.value, 'hátra 50');
  assert.equal(page.status.textContent, strings.hu.sharedLoaded);
});

test("a link with the child's own saved program does not make it count as kept: Open still asks", async () => {
  // The same program as the saved draft: nothing is replaced, nothing asked.
  const page = fakePage({ storage: fakeStorage({ 'vibedLogo.program': 'fd 77' }), url: shareLink(pageAddress, 'fd 77') });
  page.window.confirmAnswer = false;
  init(page.document, page.window);
  assert.deepEqual(page.window.confirms, []);
  assert.equal(page.editor.value, 'fd 77');
  // Its only copy is still in localStorage: Open asks, and no keeps it.
  await open(page, new File(['előre 20'], 'első.logo'));
  assert.equal(page.window.confirms.length, 1);
  assert.equal(page.editor.value, 'fd 77');
  assert.equal(storedProgram(page), 'fd 77');
  // A link replacing another program with the one saved: that one is the child's draft too.
  const restored = fakePage({ editorText: 'fd 5', storage: fakeStorage({ 'vibedLogo.program': 'fd 77' }), url: shareLink(pageAddress, 'fd 77') });
  init(restored.document, restored.window);
  assert.deepEqual(restored.window.confirms, [strings.hu.sharedReplace]);
  assert.equal(restored.editor.value, 'fd 77');
  restored.window.confirmAnswer = false;
  await open(restored, new File(['előre 20'], 'első.logo'));
  assert.equal(restored.window.confirms.length, 2);
  assert.equal(restored.editor.value, 'fd 77');
});

test('a malformed link never clears the editor: it keeps the program and says the link is broken', () => {
  for (const hash of ['#code==', '#code=a', '#code=@@']) {
    const page = fakePage({ storage: fakeStorage({ 'vibedLogo.program': 'fd 77' }), url: `${pageAddress}${hash}` });
    init(page.document, page.window);
    assert.equal(page.editor.value, 'fd 77', hash);
    assert.equal(page.status.textContent, strings.hu.sharedBroken, hash);
    assert.equal(page.status.classList.contains('error'), true);
    assert.deepEqual(page.window.confirms, []);
  }
});

// A link Share would make to this page (with a query of 0 to 3 characters after `?p=`) of
// exactly `length` characters, and its program.
function linkOfLength(length) {
  for (let extra = 0; extra < 4; extra++) {
    const address = `${pageAddress}?p=${'q'.repeat(extra)}`;
    let program = '';
    while (shareLink(address, program).length < length) program += 'x';
    if (shareLink(address, program).length === length) return { link: shareLink(address, program), program };
  }
  throw new Error(`no link of ${length} characters`);
}

test('an incoming link opens up to 8,000 characters in all, the longest Share copies, and no longer', () => {
  const fits = linkOfLength(maxLinkLength);
  const fitting = fakePage({ url: fits.link });
  init(fitting.document, fitting.window);
  assert.equal(fitting.editor.value, fits.program);
  assert.equal(fitting.status.textContent, strings.hu.sharedLoaded);
  // One character more: its fragment alone would fit, but the link is longer than Share gives.
  const long = linkOfLength(maxLinkLength + 1);
  assert.ok(long.link.length - long.link.indexOf('#') <= maxLinkLength);
  const page = fakePage({ storage: fakeStorage({ 'vibedLogo.program': 'fd 77' }), url: long.link });
  init(page.document, page.window);
  assert.equal(page.editor.value, 'fd 77');
  assert.equal(page.status.textContent, strings.hu.sharedTooLong);
  assert.equal(page.status.classList.contains('error'), true);
});

test('Share copies no link for a program with a NUL character, which no link opens, and asks to delete it', async () => {
  const page = fakePage();
  init(page.document, page.window);
  type(page, 'előre 10 ; a\u0000b');
  assert.equal(await share(page), null, 'nothing copied');
  assert.deepEqual(page.window.prompts, []);
  assert.equal(page.status.textContent, strings.hu.shareNotText);
  assert.equal(page.status.classList.contains('error'), true);
  switchButton(page, 'en').dispatch('click');
  assert.equal(page.status.textContent, strings.en.shareNotText);
  // Half of a character pair (a lone surrogate, as pasting may leave) is no text either.
  for (const program of ['előre 10 ; \uD83D', 'előre 10 ; \uDC22']) {
    type(page, program);
    assert.equal(await share(page), null, 'nothing copied');
    assert.deepEqual(page.window.prompts, []);
    assert.equal(page.status.textContent, strings.en.shareNotText);
  }
  // Open refuses a file with one too, so the child is asked to take the invisible
  // character out, not to send a file.
  for (const lang of ['hu', 'en']) {
    assert.doesNotMatch(strings[lang].shareNotText, /\.logo|\.txt/, lang);
    assert.doesNotMatch(strings[lang].shareNotText, new RegExp(strings[lang].save), lang);
  }
});

// Clicks the export button `id`: the one link the page made for it, its file name and its
// blob.
function download(page, id) {
  const before = page.links.length;
  page[id].dispatch('click');
  assert.equal(page.links.length, before + 1, `#${id} makes one link`);
  const link = page.links.at(-1);
  assert.equal(link.clicks, 1, 'and clicks it');
  const blob = page.blobs.get(link.href);
  assert.ok(blob, 'the link is to a blob');
  return { name: link.download, blob };
}

test('PNG downloads the canvas at its size, on white and without the turtle', () => {
  const page = fakePage({ dpr: 2, width: 300, height: 200 });
  init(page.document, page.window);
  type(page, 'fd 1000 tsz "piros rt 90 fd 1000');
  page.run.dispatch('click');
  // The canvas grows (before its ResizeObserver has told the page), and the program is
  // edited but not run: the picture is the program that was run, rerun inside the new
  // fence, at the new size.
  page.canvas.size.width = 400;
  page.canvas.size.height = 300;
  type(page, 'fd 10');
  const shown = page.calls.length;
  const { name, blob } = download(page, 'export-png');
  assert.equal(name, `${strings.hu.defaultName}.png`);
  assert.equal(blob.type, 'image/png');
  // Drawn on a canvas of its own, as big as the one on screen: the page's canvas is not
  // drawn again, and still shows the turtle.
  assert.equal(page.calls.length, shown, 'the canvas on screen is left as it is');
  assert.equal(page.canvases.length, 1);
  const [picture] = page.canvases;
  assert.equal(picture.width, 800);
  assert.equal(picture.height, 600);
  // White first, over the whole picture, then the lines in Logo coordinates, and no turtle.
  // The white is filled after anything is cleared (a clear after it would leave the
  // picture transparent), before the first line, and in buffer pixels (the identity
  // transform), so it covers the whole buffer.
  const fill = picture.calls.findIndex(([name]) => name === 'fillRect');
  assert.ok(fill >= 0, 'the background is filled');
  assert.deepEqual(picture.calls[fill], ['fillRect', 0, 0, 800, 600]);
  assert.equal(picture.calls.filter(([name]) => name === 'fillRect').length, 1, 'filled once');
  const fillStyle = picture.calls.slice(0, fill).filter(([name, prop]) => name === 'set' && prop === 'fillStyle').at(-1);
  assert.deepEqual(fillStyle, ['set', 'fillStyle', '#ffffff']);
  const transform = picture.calls.slice(0, fill).filter(([name]) => name === 'setTransform').at(-1);
  assert.deepEqual(transform, ['setTransform', 1, 0, 0, 1, 0, 0], 'the white is filled in buffer pixels');
  assert.ok(
    !picture.calls.some(([name], i) => name === 'clearRect' && i > fill),
    'nothing is cleared after the white',
  );
  const firstStroke = picture.calls.findIndex(([name]) => name === 'stroke');
  assert.ok(firstStroke >= 0, 'the lines are drawn');
  assert.ok(fill < firstStroke, 'the white is under the lines');
  // Stopped by the new fence: 150 up and 200 to the right, not the old 100 and 150.
  const path = picture.calls.filter(([name]) => name === 'moveTo' || name === 'lineTo');
  assert.deepEqual(path, [
    ['moveTo', 0, 0],
    ['lineTo', 0, 150],
    ['moveTo', 0, 150],
    ['lineTo', 200, 150],
  ]);
  assert.ok(picture.calls.some(([name, prop, value]) => name === 'set' && prop === 'strokeStyle' && value === '#e63946'));
  assert.ok(!picture.calls.some(([name]) => name === 'translate' || name === 'fill'), 'the turtle is not in the picture');
});

test('SVG downloads the drawing of the last run, named after the file opened', async () => {
  const page = fakePage({ width: 300, height: 200 });
  init(page.document, page.window);
  type(page, 'fd 1000 rt 90 fd 1000');
  page.run.dispatch('click');
  // The canvas grows (before its ResizeObserver has told the page), and the program is
  // edited but not run: the picture is the program that was run, rerun inside the new
  // fence.
  page.canvas.size.width = 400;
  page.canvas.size.height = 300;
  type(page, 'fd 10');
  const { name, blob } = download(page, 'export-svg');
  assert.equal(name, `${strings.hu.defaultName}.svg`);
  assert.equal(blob.type, 'image/svg+xml');
  const svg = await blob.text();
  assert.equal(svg, toSVG(run('fd 1000 rt 90 fd 1000', { bounds: { width: 400, height: 300 } })));
  // Stopped by the new fence: 150 up and 200 to the right, not the old 100 and 150 (y is
  // flipped in SVG).
  const ends = [...svg.matchAll(/<line\b[^>]*\/>/g)].map(([tag]) => {
    const attrs = attributes(tag);
    return ['x1', 'y1', 'x2', 'y2'].map((name) => Number(attrs[name]));
  });
  assert.deepEqual(ends, [
    [0, 0, 0, -150],
    [0, -150, 200, -150],
  ]);
  // After a file is opened and run, its pictures are named after it.
  await open(page, new File(['fd 20'], 'ház.logo'));
  page.run.dispatch('click');
  assert.equal(download(page, 'export-svg').name, 'ház.svg');
  assert.equal(download(page, 'export-png').name, 'ház.png');
  // The blob URLs are let go of once the downloads have started.
  page.timers.advance(60000);
  assert.equal(page.blobs.size, 0);
});

test('a PNG still being made when another file is opened keeps the name of the file it was asked for', async () => {
  const page = fakePage();
  init(page.document, page.window);
  await open(page, new File(['fd 20'], 'ház.logo'));
  page.run.dispatch('click');
  page.document.encodings = [];
  const before = page.links.length;
  page['export-png'].dispatch('click');
  assert.equal(page.document.encodings.length, 1, 'the picture is being made');
  assert.equal(page.links.length, before, 'and not downloaded yet');
  // Another file is opened while the browser makes the picture of the first one.
  await open(page, new File(['rt 90 fd 20'], 'kert.logo'));
  page.document.encodings.shift()();
  assert.equal(page.links.length, before + 1);
  assert.equal(page.links.at(-1).download, 'ház.png');
});

test('when the PNG cannot be made, nothing is downloaded and the child is told', () => {
  const page = fakePage();
  init(page.document, page.window);
  page.run.dispatch('click');
  page.document.canvasFails = true;
  const before = page.links.length;
  page['export-png'].dispatch('click');
  assert.equal(page.links.length, before, 'no link is made');
  assert.equal(page.status.textContent, strings.hu.exportPngFailed);
  assert.equal(page.status.classList.contains('error'), true);
  switchButton(page, 'en').dispatch('click');
  assert.equal(page.status.textContent, strings.en.exportPngFailed);
});

test('when the browser gives no canvas to draw the PNG on, nothing is downloaded and the child is told', () => {
  const page = fakePage();
  init(page.document, page.window);
  page.run.dispatch('click');
  page.document.contextFails = true;
  const before = page.links.length;
  page['export-png'].dispatch('click');
  assert.equal(page.links.length, before, 'no link is made');
  assert.equal(page.status.textContent, strings.hu.exportPngFailed);
  assert.equal(page.status.classList.contains('error'), true);
  // The page still works: the next PNG, with a canvas, is downloaded.
  page.document.contextFails = false;
  assert.equal(download(page, 'export-png').blob.type, 'image/png');
});

// The element and every element inside it, in document order.
function* descendants(el) {
  yield el;
  for (const child of el.children) yield* descendants(child);
}

// The text of an element and of everything inside it, white space collapsed.
const allText = (el) =>
  [...descendants(el)]
    .map((node) => node.textContent)
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

const withClass = (el, name) => [...descendants(el)].filter((node) => (node.attrs.class ?? '').split(' ').includes(name));

// The reference's entry for a command or syntax form, as the page shows it.
function referenceEntry(page, id) {
  const found = [...descendants(page['reference-list'])].filter((node) => node.attrs['data-entry'] === id);
  assert.equal(found.length, 1, `the reference shows ${id} once`);
  return found[0];
}

// Clicks Try it on an entry of the reference.
function tryIt(page, id) {
  const [button] = withClass(referenceEntry(page, id), 'reference-try');
  assert.equal(button.tag, 'button', `${id} has a Try it button`);
  return button.dispatch('click');
}

const commandById = (id) => [...commands, ...syntaxForms].find((item) => item.id === id);

test('the reference button opens the reference, and its close button closes it', () => {
  const page = fakePage();
  init(page.document, page.window);
  assert.equal(page.reference.open, false, 'closed at first');
  page['reference-open'].dispatch('click');
  assert.equal(page.reference.open, true);
  page['reference-close'].dispatch('click');
  assert.equal(page.reference.open, false);
  // A click on the backdrop, outside the dialog's content, closes it too. A click inside
  // bubbles up to the dialog with the inner element as its target, so it is sent to the
  // dialog's listeners that way (the fake DOM bubbles only to the document).
  page['reference-open'].dispatch('click');
  for (const inside of [page['reference-list'], withClass(referenceEntry(page, 'forward'), 'reference-example')[0]]) {
    page.reference.dispatch('click', { target: inside });
    assert.equal(page.reference.open, true, 'a click inside keeps it open');
  }
  page.reference.dispatch('click', { target: page.reference });
  assert.equal(page.reference.open, false, 'a click on the backdrop closes it');
});

test('the reference lists every command and syntax form by group, with both names, doc and example', () => {
  const page = fakePage();
  init(page.document, page.window);
  const list = page['reference-list'];
  // Each group is one element holding its own title and its own entries, in order.
  assert.deepEqual(
    withClass(list, 'reference-group').map((group) => ({
      title: withClass(group, 'reference-group-title').map((el) => el.textContent),
      entries: [...descendants(group)].filter((el) => 'data-entry' in el.attrs).map((el) => el.attrs['data-entry']),
    })),
    reference('hu').map(({ title, entries }) => ({ title: [title], entries: entries.map(({ id }) => id) })),
  );
  assert.equal(
    [...descendants(list)].filter((el) => 'data-entry' in el.attrs).length,
    reference('hu').reduce((count, { entries }) => count + entries.length, 0),
    'no entry outside a group',
  );
  const model = new Map(reference('hu').flatMap(({ entries }) => entries.map((entry) => [entry.id, entry])));
  for (const item of [...commands, ...syntaxForms]) {
    const entry = referenceEntry(page, item.id);
    const text = allText(entry);
    // Every name and alias of each language, in table order, the UI language's row first;
    // names written the same in both languages are one row with no label. Only the names are
    // marked with their language: the label and its row inherit the UI language's.
    const same = item.names.hu.join('\n') === item.names.en.join('\n');
    const expectedNames = same
      ? [{ lang: null, label: null, names: item.names.hu }]
      : [
          { lang: 'hu', label: strings.hu.referenceNamesHu, names: item.names.hu },
          { lang: 'en', label: strings.hu.referenceNamesEn, names: item.names.en },
        ];
    assert.deepEqual(model.get(item.id).names, expectedNames, `${item.id}: the model's names are the table's`);
    const shownNames = withClass(entry, 'reference-names').map((row) => {
      assert.equal(row.attrs.lang, undefined, `${item.id}: the names row keeps the UI language`);
      const labels = withClass(row, 'reference-label');
      for (const label of labels) assert.equal(label.attrs.lang, undefined, `${item.id}: the label keeps the UI language`);
      const holders = [...descendants(row)].filter((el) => el !== row && 'lang' in el.attrs);
      assert.ok(holders.length <= 1, `${item.id}: one element marks the names' language`);
      for (const holder of holders) {
        assert.deepEqual(withClass(holder, 'reference-label'), [], `${item.id}: the label is outside the names' language`);
        assert.deepEqual(withClass(row, 'reference-name').filter((el) => ![...descendants(holder)].includes(el)), [], `${item.id}: every name is inside it`);
      }
      return {
        lang: holders[0]?.attrs.lang ?? null,
        label: labels.length > 0 ? labels.map((el) => el.textContent).join(' ') : null,
        names: withClass(row, 'reference-name').map((el) => el.textContent),
      };
    });
    assert.deepEqual(shownNames, expectedNames, `${item.id} shows exactly its names, in order`);
    // The usage row: the main name, then the names of its inputs, in order.
    const inputs = item.inputs ?? [];
    const expectedUsage = inputs.length > 0 ? { name: item.names.hu[0], inputs: inputs.map((input) => input.name.hu) } : null;
    assert.deepEqual(model.get(item.id).usage, expectedUsage, `${item.id}: the model's usage is the table's`);
    const usageRows = withClass(entry, 'reference-usage');
    assert.equal(usageRows.length, expectedUsage ? 1 : 0, `${item.id} has a usage row only with inputs`);
    if (expectedUsage) {
      // Everything the row shows, in document order: the name first, then each input.
      assert.deepEqual(
        [...descendants(usageRows[0])]
          .filter((el) => el !== usageRows[0] && el.textContent)
          .map((el) => ({ class: el.attrs.class, text: el.textContent })),
        [
          { class: 'reference-name', text: expectedUsage.name },
          ...expectedUsage.inputs.map((input) => ({ class: 'reference-input', text: input })),
        ],
        `${item.id} shows its usage: its name, then its inputs in order`,
      );
    }
    assert.ok(text.includes(item.doc.hu), `${item.id} has its Hungarian doc`);
    assert.equal(withClass(entry, 'reference-example')[0].textContent, item.example.hu, `${item.id} shows its example`);
  }
  const button = withClass(referenceEntry(page, 'forward'), 'reference-try')[0];
  assert.equal(button.textContent, strings.hu.referenceTry);
  assert.equal(button.attrs['aria-label'], translate('hu', 'referenceTryLabel', { name: 'előre' }));
});

test('the reference follows the UI language switch', () => {
  const page = fakePage();
  init(page.document, page.window);
  page['reference-open'].dispatch('click');
  switchButton(page, 'en').dispatch('click');
  assert.equal(page.reference.open, true, 'it stays open');
  const list = page['reference-list'];
  assert.deepEqual(withClass(list, 'reference-group-title').map((el) => el.textContent), reference('en').map(({ title }) => title));
  const repeat = referenceEntry(page, 'repeat');
  assert.ok(allText(repeat).includes(commandById('repeat').doc.en));
  assert.doesNotMatch(allText(repeat), new RegExp(commandById('repeat').doc.hu.slice(0, 20).replace(/[[\]]/g, '\\$&')));
  assert.equal(withClass(repeat, 'reference-example')[0].textContent, commandById('repeat').example.en);
  assert.deepEqual(
    withClass(repeat, 'reference-names').map((row) => [...descendants(row)].filter((el) => el !== row && 'lang' in el.attrs).map((el) => el.attrs.lang)),
    [['en'], ['hu']],
  );
  assert.deepEqual(withClass(repeat, 'reference-label').map((el) => el.textContent), [strings.en.referenceNamesEn, strings.en.referenceNamesHu]);
  assert.equal(withClass(repeat, 'reference-try')[0].textContent, strings.en.referenceTry);
  switchButton(page, 'hu').dispatch('click');
  assert.equal(withClass(referenceEntry(page, 'repeat'), 'reference-example')[0].textContent, commandById('repeat').example.hu);
});

test('Try it puts the example into the editor, runs it and closes the reference', () => {
  const page = fakePage();
  init(page.document, page.window);
  page['reference-open'].dispatch('click');
  page.calls.length = 0;
  tryIt(page, 'repeat');
  const { example } = commandById('repeat');
  assert.equal(page.editor.value, example.hu);
  assert.equal(page.reference.open, false);
  assert.equal(page.status.textContent, strings.hu.done);
  const strokes = page.calls.filter(([name]) => name === 'stroke').length;
  assert.ok(strokes >= run(example.hu).segments.length, 'the example is drawn');
  assert.equal(storedProgram(page), example.hu, 'kept like an opened program');
  // In English, the English example.
  switchButton(page, 'en').dispatch('click');
  tryIt(page, 'variable');
  assert.equal(page.editor.value, commandById('variable').example.en);
  assert.equal(page.status.textContent, strings.en.done);
  assert.deepEqual(page.window.confirms, [], 'an example replaces the welcome example or another example unasked');
});

test('Try it prints what the example prints, in the output panel', () => {
  const page = fakePage();
  init(page.document, page.window);
  tryIt(page, 'print');
  assert.equal(page.output.textContent, run(commandById('print').example.hu).output.join('\n'));
});

test("Try it asks before replacing the child's program, and keeps it if they say no", () => {
  for (const answer of [false, true]) {
    const page = fakePage();
    init(page.document, page.window);
    page['reference-open'].dispatch('click');
    type(page, 'fd 77\nrt 90');
    page.window.confirmAnswer = answer;
    tryIt(page, 'forward');
    assert.deepEqual(page.window.confirms, [strings.hu.tryReplace]);
    if (answer) {
      assert.equal(page.editor.value, commandById('forward').example.hu);
      assert.equal(storedProgram(page), commandById('forward').example.hu);
      assert.equal(page.reference.open, false);
    } else {
      assert.equal(page.editor.value, 'fd 77\nrt 90', 'no: the program stays');
      assert.equal(storedProgram(page), 'fd 77\nrt 90', 'no: its saved copy stays');
      assert.equal(page.reference.open, true, 'no: the reference stays open');
    }
  }
});

test('Try it says when the program saved in this browser, hidden behind a shared one, would be replaced too', () => {
  const page = fakePage({ storage: fakeStorage({ 'vibedLogo.program': 'fd 77' }), url: shareLink(pageAddress, 'előre 10') });
  init(page.document, page.window);
  assert.equal(page.editor.value, 'előre 10');
  page.window.confirms.length = 0;
  page.window.confirmAnswer = false;
  tryIt(page, 'back');
  assert.deepEqual(page.window.confirms, [strings.hu.tryReplaceStored]);
  assert.equal(storedProgram(page), 'fd 77');
});

test('Open over a tried example does not ask, and Save is no longer named after an earlier file', async () => {
  const page = fakePage();
  init(page.document, page.window);
  type(page, 'fd 1');
  await open(page, new File(['előre 10'], 'csiga.logo'));
  page.window.confirms.length = 0;
  tryIt(page, 'back');
  assert.deepEqual(page.window.confirms, [], 'a program just opened is in a file');
  assert.equal(save(page).name, `${strings.hu.defaultName}.logo`);
  page.window.confirmAnswer = false;
  await open(page, new File(['előre 20'], 'második.logo'));
  assert.deepEqual(page.window.confirms, []);
  assert.equal(page.editor.value, 'előre 20');
});

test('a file read slowly does not replace an example tried meanwhile', async () => {
  const page = fakePage();
  init(page.document, page.window);
  const { file, finish } = slowFile('lassú.logo', 'előre 5');
  const reading = choose(page, file);
  tryIt(page, 'left');
  finish();
  await reading;
  assert.equal(page.editor.value, commandById('left').example.hu);
});

test('the reference fits a narrow screen: bounded by the viewport, scrolling, one column of entries', () => {
  const rules = cssRules(readFileSync(new URL('../style.css', import.meta.url), 'utf8'));
  // Never wider or taller than the screen: a vw/vh or % term in a min() or calc().
  const bounded = (value, unit) => new RegExp(`\\d(${unit}|%)`).test(value ?? '');
  assert.ok(bounded(cssValue(rules, '.reference', 'width') ?? cssValue(rules, '.reference', 'max-width'), 'd?vw'), '.reference is no wider than the screen');
  assert.ok(bounded(cssValue(rules, '.reference', 'max-height'), 'd?vh'), '.reference is no taller than the screen');
  assert.match(cssValue(rules, '.reference-list', 'overflow-y') ?? '', /^(auto|scroll)$/, 'the list scrolls');
  // The entries are a grid whose columns shrink to the width of the dialog.
  assert.equal(cssValue(rules, '.reference-group', 'display'), 'grid');
  assert.match(cssValue(rules, '.reference-group', 'grid-template-columns') ?? '', /minmax\(\s*min\(\s*100%/);
  // A long example or name wraps instead of widening the dialog.
  for (const selector of ['.reference-example', '.reference-name']) {
    assert.equal(cssValue(rules, selector, 'overflow-wrap'), 'anywhere', `${selector} wraps`);
  }
  assert.equal(cssValue(rules, '.reference-example', 'white-space'), 'pre-wrap');
});

// The gallery's item for an example, as the page shows it.
function galleryItem(page, id) {
  const found = [...descendants(page['gallery-list'])].filter((node) => node.attrs['data-example'] === id);
  assert.equal(found.length, 1, `the gallery shows ${id} once`);
  return found[0];
}

// Clicks an example in the gallery.
function pickExample(page, id) {
  const item = galleryItem(page, id);
  assert.equal(item.tag, 'button', `${id} is a button`);
  return item.dispatch('click');
}

const exampleById = (id) => examples.find((example) => example.id === id);

test('the gallery button opens the gallery, and its close button or the backdrop closes it', () => {
  const page = fakePage();
  init(page.document, page.window);
  assert.equal(page.gallery.open, false, 'closed at first');
  page['gallery-open'].dispatch('click');
  assert.equal(page.gallery.open, true);
  page['gallery-close'].dispatch('click');
  assert.equal(page.gallery.open, false);
  page['gallery-open'].dispatch('click');
  page.gallery.dispatch('click', { target: page['gallery-list'] });
  assert.equal(page.gallery.open, true, 'a click inside keeps it open');
  page.gallery.dispatch('click', { target: page.gallery });
  assert.equal(page.gallery.open, false, 'a click on the backdrop closes it');
});

test('the gallery shows every example, in order, with its title and a picture of its drawing', () => {
  const page = fakePage();
  init(page.document, page.window);
  const items = [...descendants(page['gallery-list'])].filter((node) => 'data-example' in node.attrs);
  assert.deepEqual(items.map((item) => item.attrs['data-example']), examples.map(({ id }) => id));
  for (const { id, title, program } of examples) {
    const item = galleryItem(page, id);
    assert.equal(item.attrs.type, 'button');
    assert.deepEqual(withClass(item, 'gallery-title').map((el) => el.textContent), [title.hu]);
    // The picture is the example's drawing, decoration only: the title names the button.
    const [picture] = withClass(item, 'gallery-preview');
    assert.equal(picture.tag, 'img');
    assert.equal(picture.attrs.alt, '');
    const prefix = 'data:image/svg+xml,';
    assert.ok(picture.attrs.src.startsWith(prefix), `${id}: an SVG picture`);
    const svg = decodeURIComponent(picture.attrs.src.slice(prefix.length));
    assert.equal(svg, toSVG(run(program.hu, { random: seededRandom(1) })), `${id}: its drawing`);
  }
});

test('the gallery follows the UI language switch', () => {
  const page = fakePage();
  init(page.document, page.window);
  page['gallery-open'].dispatch('click');
  switchButton(page, 'en').dispatch('click');
  assert.equal(page.gallery.open, true, 'it stays open');
  assert.deepEqual(
    examples.map(({ id }) => withClass(galleryItem(page, id), 'gallery-title')[0].textContent),
    examples.map(({ title }) => title.en),
  );
  switchButton(page, 'hu').dispatch('click');
  assert.equal(withClass(galleryItem(page, 'tree'), 'gallery-title')[0].textContent, exampleById('tree').title.hu);
});

test('picking an example puts it into the editor in the UI language, runs it and closes the gallery', () => {
  const page = fakePage();
  init(page.document, page.window);
  page['gallery-open'].dispatch('click');
  page.calls.length = 0;
  pickExample(page, 'star');
  const { program } = exampleById('star');
  assert.equal(page.editor.value, program.hu);
  assert.equal(page.gallery.open, false);
  assert.equal(page.status.textContent, strings.hu.done);
  const strokes = page.calls.filter(([name]) => name === 'stroke').length;
  assert.ok(strokes >= run(program.hu).segments.length, 'the example is drawn');
  assert.equal(storedProgram(page), program.hu, 'kept like an opened program');
  // In English, the English program.
  switchButton(page, 'en').dispatch('click');
  page['gallery-open'].dispatch('click');
  pickExample(page, 'snowflake');
  assert.equal(page.editor.value, exampleById('snowflake').program.en);
  assert.equal(page.status.textContent, strings.en.done);
  assert.deepEqual(page.window.confirms, [], 'an example replaces the welcome example or another example unasked');
});

test("picking an example asks before replacing the child's program, and keeps it if they say no", () => {
  for (const answer of [false, true]) {
    const page = fakePage();
    init(page.document, page.window);
    type(page, 'fd 77\nrt 90');
    page['gallery-open'].dispatch('click');
    page.window.confirmAnswer = answer;
    pickExample(page, 'flower');
    assert.deepEqual(page.window.confirms, [strings.hu.tryReplace]);
    if (answer) {
      assert.equal(page.editor.value, exampleById('flower').program.hu);
      assert.equal(storedProgram(page), exampleById('flower').program.hu);
      assert.equal(page.gallery.open, false);
    } else {
      assert.equal(page.editor.value, 'fd 77\nrt 90', 'no: the program stays');
      assert.equal(storedProgram(page), 'fd 77\nrt 90', 'no: its saved copy stays');
      assert.equal(page.gallery.open, true, 'no: the gallery stays open');
    }
  }
});

test('picking an example says when the program saved in this browser, hidden behind a shared one, would be replaced too', () => {
  const page = fakePage({ storage: fakeStorage({ 'vibedLogo.program': 'fd 77' }), url: shareLink(pageAddress, 'előre 10') });
  init(page.document, page.window);
  page.window.confirms.length = 0;
  page.window.confirmAnswer = false;
  pickExample(page, 'square');
  assert.deepEqual(page.window.confirms, [strings.hu.tryReplaceStored]);
  assert.equal(storedProgram(page), 'fd 77');
});

test('an unedited gallery example, in either language, is no work to lose; an edited one is', async () => {
  const page = fakePage();
  init(page.document, page.window);
  pickExample(page, 'spiral');
  // Shown in English after a switch, the Hungarian example is still the example.
  switchButton(page, 'en').dispatch('click');
  tryIt(page, 'forward');
  pickExample(page, 'tree');
  page.window.confirmAnswer = false;
  await open(page, new File(['fd 5'], 'kicsi.logo'));
  assert.equal(page.editor.value, 'fd 5');
  pickExample(page, 'square');
  assert.deepEqual(page.window.confirms, [], 'nothing asked over an example or a file just opened');
  // A reload with the example saved asks nothing either.
  const again = fakePage({ storage: page.storage, url: shareLink(pageAddress, 'előre 10') });
  init(again.document, again.window);
  assert.equal(again.editor.value, 'előre 10');
  assert.deepEqual(again.window.confirms, []);
  // Edited, it is the child's own program.
  type(page, `${exampleById('square').program.en}forward 10\n`);
  pickExample(page, 'star');
  assert.deepEqual(page.window.confirms, [strings.en.tryReplace]);
  assert.equal(page.editor.value, `${exampleById('square').program.en}forward 10\n`);
});

test('a file read slowly does not replace an example picked meanwhile', async () => {
  const page = fakePage();
  init(page.document, page.window);
  const { file, finish } = slowFile('lassú.logo', 'előre 5');
  const reading = choose(page, file);
  pickExample(page, 'flower');
  finish();
  await reading;
  assert.equal(page.editor.value, exampleById('flower').program.hu);
});

test('the gallery fits a narrow screen: bounded by the viewport, scrolling, as many columns as fit', () => {
  const rules = cssRules(readFileSync(new URL('../style.css', import.meta.url), 'utf8'));
  const bounded = (value, unit) => new RegExp(`\\d(${unit}|%)`).test(value ?? '');
  assert.ok(bounded(cssValue(rules, '.gallery', 'width') ?? cssValue(rules, '.gallery', 'max-width'), 'd?vw'), '.gallery is no wider than the screen');
  assert.ok(bounded(cssValue(rules, '.gallery', 'max-height'), 'd?vh'), '.gallery is no taller than the screen');
  assert.match(cssValue(rules, '.gallery-list', 'overflow-y') ?? '', /^(auto|scroll)$/, 'the list scrolls');
  assert.equal(cssValue(rules, '.gallery-list', 'display'), 'grid');
  assert.match(cssValue(rules, '.gallery-list', 'grid-template-columns') ?? '', /minmax\(\s*min\(\s*100%/);
  // A picture never widens its card.
  assert.equal(cssValue(rules, '.gallery-preview', 'max-width') ?? cssValue(rules, '.gallery-preview', 'width'), '100%');
});

// The page with its animation frames from page.frames.
function initAnimated(page, options = {}) {
  init(page.document, page.window, {
    requestAnimationFrame: page.frames.request,
    cancelAnimationFrame: page.frames.cancel,
    now: () => page.frames.now,
    ...options,
  });
}

// The speed switch button for `speed`.
function speedButton(page, speed) {
  const button = page.wired.find((el) => el.attrs['data-speed'] === speed);
  assert.ok(button, `there is a speed button for ${speed}`);
  assert.equal(button.tag, 'button');
  return button;
}

// What the canvas on screen shows now: the lines of its last picture, as [x1, y1, x2, y2],
// and where the turtle is drawn (null if it is not).
function shownPicture(calls) {
  const picture = calls.slice(calls.findLastIndex(([name]) => name === 'clearRect'));
  const turtleAt = picture.findIndex(([name]) => name === 'translate');
  const lines = [];
  let from = null;
  for (const [name, ...args] of turtleAt < 0 ? picture : picture.slice(0, turtleAt)) {
    if (name === 'moveTo') from = args;
    if (name === 'lineTo') lines.push([from[0], from[1], args[0], args[1]].map((n) => Math.round(n * 1e6) / 1e6 + 0));
  }
  return { lines, turtle: turtleAt < 0 ? null : picture[turtleAt].slice(1).map((n) => Math.round(n * 1e6) / 1e6 + 0) };
}

// The heading the canvas on screen shows the turtle at now, in Logo degrees (0 north,
// clockwise), from the arrow's tip, rounded; null if the turtle is not drawn.
function shownHeading(calls) {
  const picture = calls.slice(calls.findLastIndex(([name]) => name === 'clearRect'));
  if (!picture.some(([name]) => name === 'translate')) return null;
  const { origin, tip } = turtleArrow(picture);
  const degrees = (Math.atan2(tip[0] - origin[0], tip[1] - origin[1]) * 180) / Math.PI;
  return Math.round((degrees + 360) % 360) % 360;
}

// What the canvas shows after every repaint until the animation ends (at most `limit` ms),
// each picture once (and the turtle's heading in it), and how long it took.
function playToEnd(page, { ms = 1000 / 60, limit = 600000 } = {}) {
  const pictures = [shownPicture(page.calls)];
  const headings = [shownHeading(page.calls)];
  const start = page.frames.now;
  while (page.frames.pending.size > 0 && page.frames.now - start < limit) {
    const before = page.calls.length;
    page.frames.tick(ms);
    if (page.calls.length > before) {
      pictures.push(shownPicture(page.calls));
      headings.push(shownHeading(page.calls));
    }
  }
  assert.equal(page.frames.pending.size, 0, 'the animation ends');
  return { pictures, headings, took: page.frames.now - start };
}

// The picture of `program` drawn at once, in a 300 x 200 canvas.
function instantPicture(program) {
  const page = fakePage({ editorText: program });
  init(page.document, page.window);
  page.run.dispatch('click');
  return shownPicture(page.calls);
}

test('by default the turtle draws on the window\'s own repaints, and stops them', () => {
  const page = fakePage();
  // As in a browser, they work only called on the window ("Illegal invocation").
  const onWindow = (name, use) =>
    function (arg) {
      if (this !== page.window) throw new TypeError(`Illegal invocation of ${name}`);
      return use(arg);
    };
  page.window.requestAnimationFrame = onWindow('requestAnimationFrame', page.frames.request);
  page.window.cancelAnimationFrame = onWindow('cancelAnimationFrame', page.frames.cancel);
  init(page.document, page.window);
  speedButton(page, 'fast').dispatch('click');
  type(page, 'fd 10 rt 90 fd 20');
  page.run.dispatch('click');
  assert.equal(page.frames.pending.size, 1);
  const { pictures } = playToEnd(page);
  assert.equal(pictures.length, 4);
  assert.deepEqual(pictures.at(-1), instantPicture('fd 10 rt 90 fd 20'));
  // A new Run cancels the frame asked for, and so does an edit.
  page.run.dispatch('click');
  page.frames.tick();
  const [first] = page.frames.pending.keys();
  page.run.dispatch('click');
  assert.equal(page.frames.pending.size, 1, 'one animation at a time');
  assert.ok(!page.frames.pending.has(first), 'the old frame is cancelled');
  type(page, 'fd 10 rt 90 fd 20 fd 1');
  assert.equal(page.frames.pending.size, 0);
  assert.deepEqual(shownPicture(page.calls), instantPicture('fd 10 rt 90 fd 20'));
});

test('the speed switch offers instant, fast and slow in the canvas header, instant first and on', () => {
  const storage = fakeStorage();
  const page = fakePage({ storage });
  initAnimated(page);
  const buttons = page.wired.filter((el) => 'data-speed' in el.attrs);
  assert.deepEqual(buttons.map((el) => el.attrs['data-speed']), ['instant', 'fast', 'slow']);
  const pane = page.html.match(/<section\b[^>]*\bcanvas-pane\b[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? '';
  const header = pane.match(/<div class="pane-header">([\s\S]*?)<canvas\b/)?.[1] ?? '';
  for (const speed of ['instant', 'fast', 'slow']) assert.ok(header.includes(`data-speed="${speed}"`), `${speed} is in the canvas header`);
  assert.deepEqual(buttons.map((el) => el.attrs['aria-pressed']), ['true', 'false', 'false']);
  assert.deepEqual(buttons.map((el) => el.textContent), [strings.hu.speedInstant, strings.hu.speedFast, strings.hu.speedSlow]);
  switchButton(page, 'en').dispatch('click');
  assert.deepEqual(buttons.map((el) => el.textContent), [strings.en.speedInstant, strings.en.speedFast, strings.en.speedSlow]);

  speedButton(page, 'slow').dispatch('click');
  assert.deepEqual(buttons.map((el) => el.attrs['aria-pressed']), ['false', 'false', 'true']);
  // The choice is kept for the next visit.
  const reloaded = fakePage({ storage });
  initAnimated(reloaded);
  assert.equal(speedButton(reloaded, 'slow').attrs['aria-pressed'], 'true');
  assert.equal(speedButton(reloaded, 'instant').attrs['aria-pressed'], 'false');
});

test('at instant speed Run draws the whole drawing at once and asks for no frames', () => {
  const page = fakePage();
  initAnimated(page);
  type(page, 'fd 10 rt 90 fd 20');
  page.run.dispatch('click');
  assert.equal(page.frames.pending.size, 0);
  assert.deepEqual(shownPicture(page.calls), { lines: [[0, 0, 0, 10], [0, 10, 20, 10]], turtle: [20, 10] });
});

test('at slow and fast speed Run shows the turtle at home, then each state in turn, then the whole drawing', () => {
  for (const speed of ['slow', 'fast']) {
    const page = fakePage();
    initAnimated(page);
    speedButton(page, speed).dispatch('click');
    type(page, 'fd 10 rt 90 fd 20');
    page.run.dispatch('click');
    assert.equal(page.status.textContent, 'Kész.');
    const { pictures, headings } = playToEnd(page);
    assert.deepEqual(
      pictures,
      [
        { lines: [], turtle: [0, 0] },
        { lines: [[0, 0, 0, 10]], turtle: [0, 10] },
        // The turn: the turtle drawn again, turned.
        { lines: [[0, 0, 0, 10]], turtle: [0, 10] },
        { lines: [[0, 0, 0, 10], [0, 10, 20, 10]], turtle: [20, 10] },
      ],
      speed,
    );
    // Facing north until the turn, east from it on.
    assert.deepEqual(headings, [0, 0, 90, 90], speed);
    assert.deepEqual(pictures.at(-1), instantPicture('fd 10 rt 90 fd 20'));
  }
});

test('fast takes less time than slow, and neither depends on how often the screen repaints', () => {
  const program = 'repeat 10 [fd 10 rt 36]';
  const took = {};
  for (const speed of ['slow', 'fast']) {
    for (const ms of [1000 / 60, 1000 / 144]) {
      const page = fakePage();
      initAnimated(page);
      speedButton(page, speed).dispatch('click');
      type(page, program);
      page.run.dispatch('click');
      const { pictures, took: time } = playToEnd(page, { ms });
      assert.equal(pictures.length, 21, `${speed}: every state is shown`);
      took[speed] = { ...took[speed], [ms]: time };
    }
    const [a, b] = Object.values(took[speed]);
    assert.ok(Math.abs(a - b) < 50, `${speed} takes as long at 60 and 144 frames a second: ${a}, ${b}`);
  }
  assert.ok(took.fast[1000 / 60] < took.slow[1000 / 60], JSON.stringify(took));
  // Slow lets a child follow each move: at most a few a second.
  assert.ok(took.slow[1000 / 60] >= 20 * 100, JSON.stringify(took));
});

test('slow shows 4 states a second and fast 60, by the clock', () => {
  // Each state of the program draws one line, so the lines shown count the states shown.
  const shownAfter = (speed, times) => {
    const page = fakePage();
    initAnimated(page);
    speedButton(page, speed).dispatch('click');
    type(page, 'repeat 100 [fd 1]');
    page.run.dispatch('click');
    // The first repaint only sets the time the drawing starts from.
    page.frames.tick();
    const start = page.frames.now;
    return times.map((ms) => {
      while (page.frames.now - start < ms - 1e-9) page.frames.tick(Math.min(1000 / 60, ms - (page.frames.now - start)));
      return shownPicture(page.calls).lines.length;
    });
  };
  assert.deepEqual(shownAfter('slow', [200, 250, 999, 1000, 2000]), [0, 1, 3, 4, 8]);
  assert.deepEqual(shownAfter('fast', [10, 1000 / 60, 250, 500, 1000]), [0, 1, 15, 30, 60]);
});

test('a long gap between two repaints of a visible page counts in full: 125 ms at fast is 7 states', () => {
  const page = fakePage();
  initAnimated(page);
  speedButton(page, 'fast').dispatch('click');
  type(page, 'repeat 20 [fd 5]');
  page.run.dispatch('click');
  page.frames.tick();
  assert.equal(shownPicture(page.calls).lines.length, 0);
  page.frames.tick(125);
  assert.equal(shownPicture(page.calls).lines.length, 7);
});

test('at fast speed on a 30 Hz screen a repaint shows several states, and every line drawn so far', () => {
  const program = 'repeat 12 [fd 5]';
  const page = fakePage();
  initAnimated(page);
  speedButton(page, 'fast').dispatch('click');
  type(page, program);
  page.run.dispatch('click');
  const { pictures, took } = playToEnd(page, { ms: 1000 / 30 });
  for (let i = 1; i < pictures.length; i++) {
    const [before, after] = [pictures[i - 1].lines, pictures[i].lines];
    assert.deepEqual(after.slice(0, before.length), before, `picture ${i} keeps every line drawn so far`);
  }
  const added = pictures.slice(1).map(({ lines }, i) => lines.length - pictures[i].lines.length);
  assert.ok(added.some((n) => n > 1), `several states in one repaint: ${added}`);
  assert.deepEqual(pictures.at(-1), instantPicture(program));
  // As long as at 60 Hz: 12 states at 60 a second.
  assert.ok(took < 300, `took ${took} ms`);
});

test('time while the page is hidden does not count: the drawing goes on where it was', () => {
  const page = fakePage();
  initAnimated(page);
  speedButton(page, 'slow').dispatch('click');
  type(page, 'repeat 10 [fd 10 rt 36]');
  page.run.dispatch('click');
  page.frames.tick();
  page.frames.tick(600);
  const before = shownPicture(page.calls);
  assert.equal(before.lines.length, 1);
  const visibility = (state) => {
    page.document.visibilityState = state;
    for (const listener of page.document.listeners.visibilitychange ?? []) listener({ type: 'visibilitychange' });
  };
  // A hidden tab gets no repaints for an hour, then it is shown again.
  visibility('hidden');
  page.frames.now += 3600 * 1000;
  visibility('visible');
  page.frames.tick();
  assert.deepEqual(shownPicture(page.calls), before);
  const { pictures } = playToEnd(page);
  assert.ok(pictures.length > 15, `most states are still shown: ${pictures.length}`);
});

test('a program that changes nothing on the canvas is not animated', () => {
  const page = fakePage();
  initAnimated(page);
  speedButton(page, 'slow').dispatch('click');
  type(page, 'print 3 pu setpc "red');
  page.run.dispatch('click');
  assert.equal(page.frames.pending.size, 0);
  assert.equal(page.output.textContent, '3');
  assert.deepEqual(shownPicture(page.calls), { lines: [], turtle: [0, 0] });
});

test('the page loads with the turtle at home and nothing drawing, whatever the speed', () => {
  const storage = fakeStorage({ 'vibedLogo.speed': 'slow' });
  const page = fakePage({ storage, editorText: 'fd 50' });
  initAnimated(page);
  assert.equal(page.frames.pending.size, 0);
  assert.deepEqual(shownPicture(page.calls), { lines: [], turtle: [0, 0] });
  // The first Run is drawn at the stored speed.
  page.run.dispatch('click');
  assert.equal(page.frames.pending.size, 1);
});

test('a runtime error is said at once, and the replay ends with what was drawn before it', () => {
  const page = fakePage();
  initAnimated(page);
  speedButton(page, 'fast').dispatch('click');
  type(page, 'fd 10 rt 90 fd 20\nfd 1 / 0');
  page.run.dispatch('click');
  assert.equal(page.status.classList.contains('error'), true);
  assert.equal(page.status.textContent, `2. sor: ${strings.hu.errorDivideByZero}`);
  const { pictures } = playToEnd(page);
  assert.equal(pictures.length, 4);
  assert.deepEqual(pictures.at(-1), instantPicture('fd 10 rt 90 fd 20'));
});

test('clearscreen mid-program: the replay shows the lines it erases, then takes them away', () => {
  const page = fakePage();
  initAnimated(page);
  speedButton(page, 'fast').dispatch('click');
  type(page, 'fd 10 cs rt 90 fd 20');
  page.run.dispatch('click');
  const { pictures } = playToEnd(page);
  assert.deepEqual(
    pictures.map(({ lines }) => lines),
    [[], [[0, 0, 0, 10]], [], [], [[0, 0, 20, 0]]],
  );
});

test('a new Run while the turtle is drawing starts the new program over, and the old one draws no more', () => {
  const page = fakePage();
  initAnimated(page);
  speedButton(page, 'slow').dispatch('click');
  type(page, 'repeat 4 [fd 50 rt 90]');
  page.run.dispatch('click');
  for (let i = 0; i < 100; i++) page.frames.tick();
  assert.ok(shownPicture(page.calls).lines.length > 0);
  type(page, 'rt 90 fd 30');
  page.run.dispatch('click');
  assert.deepEqual(shownPicture(page.calls), { lines: [], turtle: [0, 0] });
  assert.equal(page.frames.pending.size, 1, 'one animation at a time');
  const { pictures } = playToEnd(page);
  assert.equal(pictures.length, 3);
  assert.deepEqual(pictures.at(-1), instantPicture('rt 90 fd 30'));
  // Run again with the program unchanged: the same drawing starts over from the start.
  type(page, 'repeat 4 [fd 50 rt 90]');
  page.run.dispatch('click');
  for (let i = 0; i < 100; i++) page.frames.tick();
  assert.ok(shownPicture(page.calls).lines.length > 0);
  const [old] = page.frames.pending.keys();
  page.run.dispatch('click');
  assert.deepEqual(shownPicture(page.calls), { lines: [], turtle: [0, 0] });
  assert.equal(page.frames.pending.size, 1, 'one animation at a time');
  assert.ok(!page.frames.pending.has(old), 'the old frame is cancelled');
  const again = playToEnd(page).pictures;
  assert.equal(again.length, 9, 'every state again, from the turtle at home');
  assert.deepEqual(again.at(-1), instantPicture('repeat 4 [fd 50 rt 90]'));
  // Ctrl+Enter, Try it and an example from the gallery are Runs too.
  type(page, 'repeat 4 [fd 50 rt 90]');
  page.run.dispatch('click');
  page.frames.tick();
  page.frames.tick(1000);
  page.body.dispatch('keydown', ctrlEnter);
  assert.deepEqual(shownPicture(page.calls), { lines: [], turtle: [0, 0] });
  tryIt(page, 'forward');
  assert.deepEqual(shownPicture(page.calls), { lines: [], turtle: [0, 0] });
  assert.equal(page.frames.pending.size, 1);
  assert.deepEqual(playToEnd(page).pictures.at(-1), instantPicture(page.editor.value));
  pickExample(page, examples[0].id);
  assert.deepEqual(shownPicture(page.calls), { lines: [], turtle: [0, 0] });
  assert.equal(page.frames.pending.size, 1);
  assert.deepEqual(playToEnd(page).pictures.at(-1), instantPicture(page.editor.value));
});

test('editing the program, opening a file or a shared link stops the drawing and shows it whole', async () => {
  const program = 'repeat 4 [fd 50 rt 90]';
  const whole = instantPicture(program);
  // Starts the slow drawing of the program and lets it draw a little.
  const started = (page) => {
    speedButton(page, 'slow').dispatch('click');
    type(page, program);
    page.run.dispatch('click');
    page.frames.tick();
    page.frames.tick(1000);
    assert.notDeepEqual(shownPicture(page.calls), whole);
    assert.equal(page.frames.pending.size, 1);
  };

  const edited = fakePage();
  initAnimated(edited);
  started(edited);
  type(edited, `${program} fd 10`);
  assert.equal(edited.frames.pending.size, 0);
  assert.deepEqual(shownPicture(edited.calls), whole);

  const opened = fakePage();
  initAnimated(opened);
  started(opened);
  opened.window.confirmAnswer = true;
  await open(opened, new File(['fd 20'], 'ház.logo'));
  assert.equal(opened.editor.value, 'fd 20');
  assert.equal(opened.frames.pending.size, 0);
  assert.deepEqual(shownPicture(opened.calls), whole);

  const linked = fakePage();
  initAnimated(linked);
  started(linked);
  linked.history.replaceState(null, '', shareLink(pageAddress, 'fd 20'));
  linked.window.dispatch('hashchange');
  assert.equal(linked.editor.value, 'fd 20');
  assert.equal(linked.frames.pending.size, 0);
  assert.deepEqual(shownPicture(linked.calls), whole);
});

test('switching to instant while the turtle is drawing shows the whole drawing; slow and fast go on', () => {
  const page = fakePage();
  initAnimated(page);
  speedButton(page, 'slow').dispatch('click');
  type(page, 'repeat 10 [fd 10 rt 36]');
  page.run.dispatch('click');
  page.frames.tick();
  page.frames.tick(1000);
  // 4 states a second at slow: fd, rt, fd, rt.
  assert.equal(shownPicture(page.calls).lines.length, 2);
  // Fast from here on, without starting over. The 100 ms before the click are at slow
  // (0.4 of a state), only the repaint after it at fast (1 state): 5.4 states, not 11.
  page.frames.now += 100;
  speedButton(page, 'fast').dispatch('click');
  assert.equal(page.frames.pending.size, 1);
  page.frames.tick();
  assert.equal(shownPicture(page.calls).lines.length, 3, '5 states shown');
  assert.equal(shownHeading(page.calls), 72, 'the 5th state is the fd after the 2nd turn');
  // 100 ms more at fast (6 states: 11.4), then slow again: 250 ms at slow is one state more.
  page.frames.now += 100;
  speedButton(page, 'slow').dispatch('click');
  page.frames.tick(250);
  assert.equal(shownPicture(page.calls).lines.length, 6, '12 states shown');
  assert.equal(shownHeading(page.calls), 216, 'the 12th state is the 6th turn');
  speedButton(page, 'instant').dispatch('click');
  assert.equal(page.frames.pending.size, 0);
  assert.deepEqual(shownPicture(page.calls), instantPicture('repeat 10 [fd 10 rt 36]'));
});

test('switching between slow and fast while the turtle is drawing applies each rate to its own time', () => {
  const page = fakePage();
  initAnimated(page);
  speedButton(page, 'slow').dispatch('click');
  type(page, 'repeat 100 [fd 1]');
  page.run.dispatch('click');
  page.frames.tick();
  page.frames.tick(1000);
  assert.equal(shownPicture(page.calls).lines.length, 4);
  // 100 ms at slow (0.4), then one 60 Hz repaint at fast (1): 5.4 states, not 11.
  page.frames.now += 100;
  speedButton(page, 'fast').dispatch('click');
  page.frames.tick();
  assert.equal(shownPicture(page.calls).lines.length, 5);
  // Half a second at fast is 30 states more: 35.4.
  for (let i = 0; i < 30; i++) page.frames.tick();
  assert.equal(shownPicture(page.calls).lines.length, 35);
  // 100 ms more at fast (6: 41.4), then slow: 250 ms at slow is 1 more, 42.4, not 36.
  page.frames.now += 100;
  speedButton(page, 'slow').dispatch('click');
  page.frames.tick(250);
  assert.equal(shownPicture(page.calls).lines.length, 42);
  // Pressing the speed already on changes nothing.
  page.frames.now += 100;
  speedButton(page, 'slow').dispatch('click');
  page.frames.tick(150);
  assert.equal(shownPicture(page.calls).lines.length, 43);
});

test('a resize while the turtle is drawing goes on drawing the rerun, inside the new fence', () => {
  const page = fakePage({ width: 300, height: 200 });
  initAnimated(page);
  speedButton(page, 'fast').dispatch('click');
  type(page, 'fd 1000 rt 90 fd 1000');
  page.run.dispatch('click');
  page.frames.tick();
  for (let i = 0; i < 100 && page.frames.pending.size > 0 && shownPicture(page.calls).lines.length === 0; i++) page.frames.tick();
  assert.deepEqual(shownPicture(page.calls), { lines: [[0, 0, 0, 100]], turtle: [0, 100] });
  page.canvas.size.width = 400;
  page.canvas.size.height = 300;
  for (const observer of page.observers) observer.callback([]);
  assert.deepEqual(shownPicture(page.calls), { lines: [[0, 0, 0, 150]], turtle: [0, 150] });
  assert.equal(page.frames.pending.size, 1, 'still drawing');
  const { pictures } = playToEnd(page);
  assert.deepEqual(pictures.at(-1).lines, [[0, 0, 0, 150], [0, 150, 200, 150]]);
});

test('PNG and SVG export the whole drawing of the last run while the turtle is still drawing it', async () => {
  const page = fakePage({ width: 300, height: 200 });
  initAnimated(page);
  speedButton(page, 'slow').dispatch('click');
  const program = 'fd 30 rt 90 fd 40 rt 90 fd 50';
  type(page, program);
  page.run.dispatch('click');
  page.frames.tick();
  page.frames.tick(300);
  const svg = await download(page, 'export-svg').blob.text();
  assert.equal(svg, toSVG(run(program, { bounds: { width: 300, height: 200 } })));
  download(page, 'export-png');
  const [picture] = page.canvases;
  assert.equal(picture.calls.filter(([name]) => name === 'stroke').length, 3, 'every line is in the PNG');
  assert.equal(page.frames.pending.size, 1, 'the turtle goes on drawing');
});
