// The pure storage and file helpers of src/storage.js, with a fake localStorage and fake
// timers.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autosaver, baseName, isProgramFile, loadProgram, logoFileName, programFromFile, programKey, saveProgram } from '../src/storage.js';

// A localStorage keeping its items in a plain object.
function fakeStorage(items = {}) {
  return {
    items,
    getItem: (key) => (key in items ? items[key] : null),
    setItem: (key, value) => {
      items[key] = String(value);
    },
  };
}

// A storage that refuses access, as in a private window or with storage blocked.
const brokenStorage = {
  getItem() {
    throw new Error('SecurityError');
  },
  setItem() {
    throw new Error('QuotaExceededError');
  },
};

const welcome = 'előre 100';

test('a saved program loads back as it was, Hungarian letters and line breaks included', () => {
  const storage = fakeStorage();
  const program = 'tanuld négyzet :oldal\n  ismételd 4 [előre :oldal jobbra 90]\nvége\r\nnégyzet 50 ; ŐŰ őű áéíóöúü 🐢';
  assert.equal(saveProgram(storage, program), true);
  assert.equal(loadProgram(storage, welcome), program);
  // A newer save replaces the older one.
  saveProgram(storage, 'fd 10');
  assert.equal(loadProgram(storage, welcome), 'fd 10');
});

test('an empty or missing store yields the welcome example', () => {
  assert.equal(loadProgram(fakeStorage(), welcome), welcome);
  assert.equal(loadProgram(undefined, welcome), welcome);
  assert.equal(loadProgram(null, welcome), welcome);
  assert.equal(loadProgram(brokenStorage, welcome), welcome);
});

test('a program the child emptied loads back empty, not as the welcome example', () => {
  // Only a store with no program shows the welcome example: an emptied editor, or an empty
  // file opened, is the child's program too.
  for (const empty of ['', '  \n\t ']) {
    const storage = fakeStorage();
    saveProgram(storage, empty);
    assert.equal(loadProgram(storage, welcome), empty, JSON.stringify(empty));
  }
});

test('saving to a missing or refusing store does not throw, and says it was not saved', () => {
  assert.equal(saveProgram(undefined, 'fd 10'), false);
  assert.equal(saveProgram(brokenStorage, 'fd 10'), false);
});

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

test('the autosaver stores the last text once the typing pauses for its delay', () => {
  const storage = fakeStorage();
  const timers = fakeTimers();
  const saver = autosaver(storage, { delay: 500, ...timers });
  saver.save('e');
  timers.advance(300);
  saver.save('el');
  timers.advance(300);
  saver.save('elő');
  timers.advance(499);
  assert.equal(loadProgram(storage, welcome), welcome, 'nothing is stored while the child types');
  timers.advance(1);
  assert.equal(loadProgram(storage, welcome), 'elő');
  assert.equal(timers.pending.size, 0);
});

test('flushing the autosaver stores a pending text at once, and does nothing without one', () => {
  const storage = fakeStorage();
  const timers = fakeTimers();
  const saver = autosaver(storage, { delay: 500, ...timers });
  saver.flush();
  assert.deepEqual(storage.items, {}, 'nothing was typed, nothing is stored');
  saver.save('előre 10');
  saver.flush();
  assert.equal(loadProgram(storage, welcome), 'előre 10');
  assert.equal(timers.pending.size, 0, 'the timer is cleared');
  // Stored only once: a later flush or timer does not store it again.
  delete storage.items[programKey];
  saver.flush();
  timers.advance(1000);
  assert.deepEqual(storage.items, {});
  // A refusing storage does not make it throw.
  const broken = autosaver(brokenStorage, { delay: 500, ...timers });
  broken.save('fd 10');
  timers.advance(500);
  broken.save('fd 20');
  broken.flush();
});

test('the autosaver tells whether each store worked', () => {
  const timers = fakeTimers();
  let refuse = true;
  const items = {};
  const storage = {
    getItem: (key) => items[key] ?? null,
    setItem(key, value) {
      if (refuse) throw new Error('QuotaExceededError');
      items[key] = value;
    },
  };
  const results = [];
  const saver = autosaver(storage, { delay: 500, ...timers, saved: (ok) => results.push(ok) });
  saver.save('fd 1');
  assert.deepEqual(results, [], 'nothing stored yet, nothing told');
  timers.advance(500);
  saver.save('fd 2');
  saver.flush();
  refuse = false;
  saver.save('fd 3');
  timers.advance(500);
  assert.deepEqual(results, [false, false, true]);
  assert.equal(items[programKey], 'fd 3');
  // Without a storage at all, nothing is stored either.
  const none = [];
  const missing = autosaver(undefined, { delay: 500, ...timers, saved: (ok) => none.push(ok) });
  missing.save('fd 1');
  missing.flush();
  assert.deepEqual(none, [false]);
});

test('a saved program is named <name>.logo, keeping Hungarian letters', () => {
  assert.equal(logoFileName('csillag', 'programom'), 'csillag.logo');
  assert.equal(logoFileName('Csiga ház', 'programom'), 'Csiga ház.logo');
  assert.equal(logoFileName('négyzet-űrhajó', 'programom'), 'négyzet-űrhajó.logo');
  // Characters a file name may not have become dashes; nothing left is the fallback.
  assert.equal(logoFileName('a/b\\c:d*e?f"g<h>i|j', 'programom'), 'a-b-c-d-e-f-g-h-i-j.logo');
  assert.equal(logoFileName('  ', 'programom'), 'programom.logo');
  assert.equal(logoFileName('...', 'my-program'), 'my-program.logo');
  assert.equal(logoFileName('', 'my-program'), 'my-program.logo');
});

test('Open takes .logo and .txt files, in any case, and nothing else', () => {
  for (const name of ['csillag.logo', 'CSILLAG.LOGO', 'virág.txt', 'a.b.Txt']) assert.equal(isProgramFile(name), true, name);
  for (const name of ['kép.png', 'logo', 'txt', 'program.logo.png', '.logox', '']) assert.equal(isProgramFile(name), false, name);
});

test('the name of an opened file, without its .logo or .txt ending, names the next save', () => {
  assert.equal(baseName('csillag.logo'), 'csillag');
  assert.equal(baseName('Virág.TXT'), 'Virág');
  assert.equal(baseName('a.b.logo'), 'a.b');
  assert.equal(logoFileName(baseName('spirál.txt'), 'programom'), 'spirál.logo');
});

// The bytes of `text` in UTF-8, or with `encoding` 'utf-16le' / 'utf-16be' in UTF-16 with
// its byte order mark first.
function encode(text, encoding = 'utf-8') {
  if (encoding === 'utf-8') return new TextEncoder().encode(text);
  const bytes = Buffer.from(`\uFEFF${text}`, 'utf16le');
  return new Uint8Array(encoding === 'utf-16le' ? bytes : bytes.swap16());
}

test('a file\'s program is its UTF-8 text, without a byte order mark at the start', () => {
  assert.equal(programFromFile(encode('\uFEFFelőre 100\n')), 'előre 100\n');
  assert.equal(programFromFile(encode('előre 100 ; ŐŰ 🐢')), 'előre 100 ; ŐŰ 🐢');
  assert.equal(programFromFile(encode('fd 1 \uFEFF')), 'fd 1 \uFEFF', 'only at the start');
  assert.equal(programFromFile(encode('')), '');
  // An ArrayBuffer, as File.arrayBuffer() gives, works as well as bytes.
  assert.equal(programFromFile(encode('előre 5').buffer), 'előre 5');
});

test('a file in UTF-16 with a byte order mark is read in its byte order', () => {
  const program = 'ismételd 4 [előre 50 jobbra 90] ; ŐŰ őű 🐢\r\n';
  assert.equal(programFromFile(encode(program, 'utf-16le')), program);
  assert.equal(programFromFile(encode(program, 'utf-16be')), program);
});

test('a file that is not UTF-8 text is no program', () => {
  // Latin-2 (ISO 8859-2) bytes of "előre" with ő as 0xF5, and a lone continuation byte.
  assert.equal(programFromFile(new Uint8Array([0x65, 0x6c, 0xf5, 0x72, 0x65])), null);
  assert.equal(programFromFile(new Uint8Array([0x66, 0x64, 0x20, 0x80])), null);
  // UTF-16 with a broken half: an odd number of bytes.
  assert.equal(programFromFile(encode('fd 1', 'utf-16le').slice(0, -1)), null);
  // UTF-16 without a byte order mark is valid UTF-8 padded with NUL characters, which no
  // program has: "fd 10" as UTF-16LE and UTF-16BE, and a NUL anywhere in UTF-8 text.
  assert.equal(programFromFile(Buffer.from('fd 10', 'utf16le')), null);
  assert.equal(programFromFile(Buffer.from('fd 10', 'utf16le').swap16()), null);
  assert.equal(programFromFile(encode('fd 10\u0000')), null);
});
