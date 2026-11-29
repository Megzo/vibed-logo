// The pure share-link helpers of src/share.js: a program in the URL fragment of a link to
// the page, as `#code=` and its UTF-8 bytes in base64url.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canShare, maxLinkLength, programFromLink, shareLink } from '../src/share.js';

const page = 'https://example.org/somewhere/vibed-logo/index.html?x=1';
const hashOf = (link) => link.slice(link.indexOf('#'));

test('a shared program comes back from its link as it was, Hungarian letters and line breaks included', () => {
  const program = 'tanuld négyzet :oldal\n  ismételd 4 [előre :oldal jobbra 90]\nvége\r\nnégyzet 50 ; ŐŰ őű áéíóöúü 🐢\n';
  for (const text of [program, '', 'fd 1', 'a', 'ab', 'abc', '>>>???']) {
    const link = shareLink(page, text);
    assert.deepEqual(programFromLink(link), { program: text }, JSON.stringify(text));
    assert.deepEqual(programFromLink(hashOf(link)), { program: text }, JSON.stringify(text));
  }
});

test('a link is the page it was made on, its own fragment dropped, with the program as base64url', () => {
  assert.equal(shareLink(page, 'fd 10'), `${page}#code=ZmQgMTA`);
  assert.equal(shareLink(`${page}#code=old`, 'fd 10'), `${page}#code=ZmQgMTA`);
  assert.equal(shareLink('http://localhost:8000/', 'ő'), 'http://localhost:8000/#code=xZE');
  // Only URL-safe characters, no padding.
  assert.match(hashOf(shareLink(page, '>>>??? 🐢🐢')), /^#code=[A-Za-z0-9_-]+$/);
});

test('a fragment that is no shared program is nothing, and a malformed one is broken, never a throw', () => {
  for (const hash of ['', '#', '#code', '#other=ZmQgMTA', '#Code=ZmQgMTA', page, `${page}#top`, undefined, null]) {
    assert.equal(programFromLink(hash), null, String(hash));
  }
  for (const hash of [
    '#code==', // only padding: never an empty program
    '#code=ZmQgMTA=', // padded: Share makes no padding
    '#code=a', // one character of a group of four
    '#code=@@', // not the base64url alphabet
    '#code=ZmQ gMTA', // not base64url
    '#code=ZmQ+MTA', // base64, not base64url
    '#code=%5A%6D', // percent-encoded
    '#code=Z', // cut short: one character of a group of four
    '#code=ZmQgMTA===',
    '#code=_w', // the byte FF: not UTF-8
    '#code=AA', // a NUL character
  ]) {
    assert.deepEqual(programFromLink(hash), { problem: 'broken' }, hash);
  }
});

test('a link cut short or mistyped in its last character is broken, never another program', () => {
  // The link for `fd 10` is `#code=ZmQgMTA`; without its last character the leftover bits
  // would read as `fd 1`.
  assert.equal(hashOf(shareLink(page, 'fd 10')), '#code=ZmQgMTA');
  for (const hash of ['#code=ZmQgMT', '#code=ZmQgMB', '#code=xZF', '#code=ZmQgMTB']) {
    assert.deepEqual(programFromLink(hash), { problem: 'broken' }, hash);
  }
  // Only the one text Share makes for a program opens it.
  assert.deepEqual(programFromLink('#code=ZmQgMQ'), { program: 'fd 1' });
});

test('a link longer than the longest link Share gives is too long, counting the whole link', () => {
  assert.equal(maxLinkLength, 8000);
  assert.deepEqual(programFromLink(`#code=${'A'.repeat(maxLinkLength)}`), { problem: 'tooLong' });
  // A link of exactly the longest length still opens, as a fragment or a whole link (the
  // page's address, its query made longer until a link of x's can be exactly that long).
  const program = `${'fd 1'.repeat(1498)}fd `;
  const fits = shareLink('', program);
  assert.equal(fits.length, maxLinkLength);
  assert.deepEqual(programFromLink(fits), { program });
  let link;
  let xs;
  for (let address = page; !link; address += 'q') {
    xs = '';
    while (shareLink(address, xs).length < maxLinkLength) xs += 'x';
    if (shareLink(address, xs).length === maxLinkLength) link = shareLink(address, xs);
  }
  assert.deepEqual(programFromLink(link), { program: xs });
  // One character more is too long, even though its fragment alone would fit.
  assert.deepEqual(programFromLink(link.replace('#', 'q#')), { problem: 'tooLong' });
});

test('a program with a NUL character or a lone surrogate (no Unicode text) cannot be shared, and no link opens one', () => {
  for (const program of ['fd 10', '', 'ŐŰ 🐢', '\uD83D\uDC22']) assert.equal(canShare(program), true, JSON.stringify(program));
  for (const program of ['a\u0000b', 'fd 10 \uD83D', '\uDC22 fd 10', 'a\uDC22\uD83Db', '\uD800']) {
    assert.equal(canShare(program), false, JSON.stringify(program));
  }
  // A surrogate written as UTF-8 bytes (ED A0 80, CESU-8 style) is no UTF-8: broken, never
  // a replacement character.
  for (const hash of ['#code=7aCA', '#code=ZmQg7aCA', '#code=7bCAZmQ']) {
    assert.deepEqual(programFromLink(hash), { problem: 'broken' }, hash);
  }
});
