// Draws a run result on a <canvas>: the segments, each in the colour and width of the pen
// it was drawn with, then the turtle as a small arrow
// pointing along its heading. Logo coordinates (origin in the centre, y up, heading 0 is
// north, clockwise) are mapped to the canvas here, sharp on high-DPI screens.

const TURTLE_COLOR = '#2a9d8f';
const TURTLE_SIZE = 12;

// `size` is the canvas CSS size ({ width, height }, possibly fractional) and `dpr` the
// device pixel ratio (window.devicePixelRatio), both passed in by app.js. The canvas is
// left transparent unless a `background` colour is given, and `showTurtle: false` leaves the
// turtle out (a picture of the drawing only, as the PNG export draws it).
export function render(canvas, { turtle, segments }, { width, height }, dpr = 1, { background = null, showTurtle = true } = {}) {
  const bufferWidth = Math.round(width * dpr);
  const bufferHeight = Math.round(height * dpr);
  if (canvas.width !== bufferWidth || canvas.height !== bufferHeight) {
    canvas.width = bufferWidth;
    canvas.height = bufferHeight;
  }

  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, bufferWidth, bufferHeight);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, bufferWidth, bufferHeight);
  }
  // One Logo step is one CSS pixel; origin in the centre, y grows upwards. The buffer size
  // is rounded, so each axis is scaled by its own buffer-to-CSS ratio, not by `dpr`: the
  // edges of the fence are then exactly the edges of the buffer. (A hidden canvas has a
  // zero size, and nothing to scale.)
  const sx = width > 0 ? bufferWidth / width : dpr;
  const sy = height > 0 ? bufferHeight / height : dpr;
  ctx.setTransform(sx, 0, 0, -sy, bufferWidth / 2, bufferHeight / 2);

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const { x1, y1, x2, y2, color, width } of segments) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  if (showTurtle && turtle.visible) drawTurtle(ctx, turtle);
}

function drawTurtle(ctx, { x, y, heading }) {
  ctx.save();
  ctx.translate(x, y);
  // Heading grows clockwise; in this y-up space a positive rotation is anticlockwise.
  ctx.rotate((-heading * Math.PI) / 180);
  ctx.beginPath();
  ctx.moveTo(0, TURTLE_SIZE);
  ctx.lineTo(TURTLE_SIZE * 0.6, -TURTLE_SIZE * 0.6);
  ctx.lineTo(0, -TURTLE_SIZE * 0.25);
  ctx.lineTo(-TURTLE_SIZE * 0.6, -TURTLE_SIZE * 0.6);
  ctx.closePath();
  ctx.fillStyle = TURTLE_COLOR;
  ctx.globalAlpha = 0.9;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.restore();
}
