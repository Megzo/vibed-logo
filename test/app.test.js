// Smoke test of the page wiring: src/app.js on a hand-made fake DOM and canvas (no jsdom,
// no browser), asserting on the editor, the status line and the canvas drawing calls.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { init } from '../src/app.js';
import { commands } from '../src/commands.js';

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

function fakePage({ editorText = '', dpr = 2, width = 300, height = 200 } = {}) {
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
        for (const listener of this.listeners[type] ?? []) listener(event);
        for (const listener of document.listeners[type] ?? []) listener(event);
        return event;
      },
      ...props,
    };
  }

  const classes = new Set();
  const elements = {
    editor: element({ value: editorText }),
    run: element({}),
    canvas: fakeCanvas(element({}), { width, height }, calls),
    status: element({
      textContent: 'Írj egy programot!',
      classList: {
        toggle: (name, force) => (force ? classes.add(name) : classes.delete(name)),
        contains: (name) => classes.has(name),
      },
    }),
  };
  const body = element({});
  document.body = body;
  document.getElementById = (id) => elements[id] ?? null;

  const observers = [];
  // Every media query asked for, with its 'change' listeners and whether they are once-only.
  const mediaQueries = [];
  const window = {
    devicePixelRatio: dpr,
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

  return { document, window, body, ...elements, calls, observers, mediaQueries };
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
  assert.equal(page.status.textContent, "2. sor: I don't know how to foo.");
  assert.equal(page.status.classList.contains('error'), true);

  page.editor.value = 'fd 10';
  page.run.dispatch('click');
  assert.equal(page.status.textContent, 'Kész.');
  assert.equal(page.status.classList.contains('error'), false);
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
  const kinds = { editor: 'textarea', run: 'button', canvas: 'canvas' };
  for (const [id, tag] of Object.entries(kinds)) {
    assert.equal(tagWithId(html, id), tag, `#${id} is a <${tag}>`);
  }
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

  assert.deepEqual([...lookedUp].sort(), ['canvas', 'editor', 'run', 'status']);
  assert.equal(page.editor.value, commands[0].example.hu, 'the entry script ran init');
  page.run.dispatch('click');
  assert.equal(page.status.textContent, 'Kész.');
});

test('the shipped page is in Hungarian', () => {
  const html = activeMarkup(readFileSync(new URL('../index.html', import.meta.url), 'utf8'));
  const [htmlTag] = html.match(/<html\b[^>]*>/i) ?? [];
  assert.ok(htmlTag, 'index.html has an <html> tag');
  assert.equal(attributes(htmlTag).lang, 'hu');

  // The Run button says "Futtatás", followed by its keyboard shortcut.
  assert.equal(textOf(html, '[^>]*\\bid="run"'), 'Futtatás Ctrl+Enter');
  const paneTitles = [...html.matchAll(/<(\w+)\b[^>]*\bclass="[^"]*\bpane-title\b[^"]*"[^>]*>([^<]*)<\/\1>/g)];
  assert.deepEqual(
    paneTitles.map(([, , text]) => text.trim()),
    ['Program', 'Rajz'],
  );
  const canvasTag = html.match(/<canvas\b[^>]*>/)[0];
  assert.equal(attributes(canvasTag)['aria-label'], 'A teknőc rajza');
  assert.equal(
    textOf(html, '[^>]*\\bid="status"'),
    'Írj egy programot, majd nyomd meg a Futtatás gombot!',
  );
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
