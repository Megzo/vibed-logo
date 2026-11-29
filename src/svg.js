// The drawing of a run as an SVG picture: one <line> per segment, each in the colour and
// width of the pen it was drawn with, with round ends as on the canvas. The turtle is not
// drawn. Logo's y grows upwards and SVG's downwards, so every y is flipped. The picture is
// cropped to the lines, their round ends included, with a small margin; one unit is one
// pixel, as one turtle step is one CSS pixel on the canvas. Pure: it runs in Node.

// The space left around the drawing, in pixels.
const margin = 10;

const svgNamespace = 'http://www.w3.org/2000/svg';

// The largest number: a span from -1e308 to 1e308 is more than that, and so not a number.
const largest = Number.MAX_VALUE;

// A finite number as SVG text, every digit kept (a pen 0.0000004 wide stays that wide, not
// 0); String() never gives "-0", and its "1e+308" is SVG number syntax too.
const format = (n) => String(n);

// An attribute value, safe in double quotes.
const escape = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export function toSVG({ segments }) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const lines = [];
  for (const { x1, y1, x2, y2, color, width } of segments) {
    // A round end sticks out half the pen's width past each end point.
    const half = width / 2;
    for (const [x, y] of [
      [x1, -y1],
      [x2, -y2],
    ]) {
      minX = Math.min(minX, x - half);
      minY = Math.min(minY, y - half);
      maxX = Math.max(maxX, x + half);
      maxY = Math.max(maxY, y + half);
    }
    lines.push(
      `  <line x1="${format(x1)}" y1="${format(-y1)}" x2="${format(x2)}" y2="${format(-y2)}"` +
        ` stroke="${escape(color)}" stroke-width="${format(width)}"/>`,
    );
  }
  // An empty drawing is an empty picture of the margin around the origin.
  if (lines.length === 0) minX = minY = maxX = maxY = 0;
  // An end point and half a pen width near the largest number may add up to more than it,
  // and so may a span across the whole number range: both are kept to the largest number,
  // so the picture's size is always a number (cut short at that size).
  const clamp = (n) => Math.min(Math.max(n, -largest), largest);
  // The bounds stay as they are, fractions too: rounded outwards, a margin would grow.
  const left = clamp(minX) - margin;
  const top = clamp(minY) - margin;
  const width = Math.min(clamp(maxX) + margin - left, largest);
  const height = Math.min(clamp(maxY) + margin - top, largest);
  const body = lines.length ? `<g fill="none" stroke-linecap="round">\n${lines.join('\n')}\n</g>\n` : '';
  const [x, y, w, h] = [left, top, width, height].map(format);
  return (
    `<svg xmlns="${svgNamespace}" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">\n` +
    body +
    '</svg>\n'
  );
}
