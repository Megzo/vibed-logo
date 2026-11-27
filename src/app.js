// UI wiring: runs the editor's program and shows the result on the canvas and in the
// status line. `init(document, window)` is called by index.html; the smoke test calls it
// with a fake DOM.

import { commands } from './commands.js';
import { run } from './interpreter.js';
import { render } from './render.js';

export function init(document, window) {
  const editor = document.getElementById('editor');
  const runButton = document.getElementById('run');
  const canvas = document.getElementById('canvas');
  const status = document.getElementById('status');

  // The starter program is the Hungarian example of the first command in the table.
  if (editor.value.trim() === '') editor.value = commands[0].example.hu;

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
  function execute() {
    bounds = cssSize();
    result = run(source, { bounds });
  }
  function draw() {
    const size = cssSize();
    if (size.width !== bounds.width || size.height !== bounds.height) execute();
    render(canvas, result, bounds, window.devicePixelRatio || 1);
  }
  execute();

  function showStatus(text, isError) {
    status.textContent = text;
    status.classList.toggle('error', isError);
  }

  function runProgram() {
    source = editor.value;
    execute();
    draw();
    if (result.error) {
      const where = result.error.line ? `${result.error.line}. sor: ` : '';
      showStatus(where + result.error.message, true);
    } else {
      showStatus('Kész.', false);
    }
  }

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
