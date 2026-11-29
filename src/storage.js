// Keeping the child's program: in localStorage as they type, and in .logo files they save
// and open. Pure: the storage (a localStorage, or a fake) and the timers are passed in, so
// everything here runs in Node. A storage may be missing, or throw on every access (private
// mode, blocked storage): then nothing is kept, and nothing here throws.

// Where the editor's program is kept in localStorage.
export const programKey = 'vibedLogo.program';

// The item `key` of `storage`, or null if it has none or cannot be read.
export function readItem(storage, key) {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

// Stores `value` as the item `key`; whether it was stored.
export function writeItem(storage, key, value) {
  try {
    if (!storage) return false;
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

// The stored program as it was stored, even empty (an emptied editor, an empty file opened),
// or `welcome` when there is none: nothing stored, or an unreadable storage.
export function loadProgram(storage, welcome) {
  const stored = readItem(storage, programKey);
  return typeof stored === 'string' ? stored : welcome;
}

// Stores the program; whether it was stored.
export function saveProgram(storage, text) {
  return writeItem(storage, programKey, text);
}

// Stores what the child types once they pause: `save(text)` stores `text` after `delay` ms
// unless another save comes first, `flush()` stores a pending text at once (when the page is
// left). The timers are passed in ({ setTimeout, clearTimeout }, e.g. the window's), and
// `saved(ok)`, if given, is told after each store whether it worked (a full or refusing
// storage does not throw, so this is the only way to know).
export function autosaver(storage, { delay, setTimeout, clearTimeout, saved = () => {} }) {
  let timer = null;
  let pending = null;
  function flush() {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
    const text = pending;
    pending = null;
    saved(saveProgram(storage, text));
  }
  function save(text) {
    if (timer !== null) clearTimeout(timer);
    pending = text;
    timer = setTimeout(flush, delay);
  }
  return { save, flush };
}

// The endings of the files Open takes, and the one Save gives.
const programFileEnding = /\.(logo|txt)$/i;

// Whether Open takes a file of this name: a .logo or a .txt file, in any case.
export function isProgramFile(name) {
  return programFileEnding.test(name) && name.length > name.match(programFileEnding)[0].length;
}

// The name of a file without its .logo or .txt ending.
export function baseName(name) {
  return name.replace(programFileEnding, '');
}

// The file name Save gives a program called `name`: `<name>.logo`; a picture of its drawing
// is `<name>.png` or `<name>.svg` (`ending`). Characters no file name may have (on any
// system) become dashes, and a name of only dots, dashes or white space is replaced by
// `fallback`.
export function logoFileName(name, fallback, ending = '.logo') {
  const cleaned = name.replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, '-').trim();
  return `${/^[\s.-]*$/.test(cleaned) ? fallback : cleaned}${ending}`;
}

// The program in a file's bytes (an ArrayBuffer or a Uint8Array): UTF-16 when it starts with
// a UTF-16 byte order mark (as Windows Notepad may save a .txt file), else UTF-8; the byte
// order mark is dropped. Null when the bytes are not text in that encoding (a file saved in
// another encoding, such as Latin-2), so a program never opens garbled; also when the text
// has a NUL character, which no program has: UTF-16 without a byte order mark is valid
// UTF-8 with a NUL after every ASCII letter.
export function programFromFile(bytes) {
  const view = new Uint8Array(bytes);
  let encoding = 'utf-8';
  if (view[0] === 0xff && view[1] === 0xfe) encoding = 'utf-16le';
  else if (view[0] === 0xfe && view[1] === 0xff) encoding = 'utf-16be';
  let text;
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(view);
  } catch {
    return null;
  }
  return text.includes('\u0000') ? null : text;
}
