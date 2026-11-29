// Sharing a program as a link: the link to the page, with the program in its fragment as
// `#code=` and the program's UTF-8 bytes in base64url (RFC 4648, without padding). The
// fragment never reaches a server. Pure: the page's URL is passed in, so a link is made for
// wherever the page is served, never for a host written here.

// The longest link Share gives, in characters: a longer program is better sent as a file.
export const maxLinkLength = 8000;

const prefix = '#code=';

// The base64url text of `bytes` (a Uint8Array), without padding. The binary string is built
// in a loop, never by spreading the bytes into a call.
function toBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// The bytes of base64url text as Share makes it, without padding; null when it is not that:
// a character outside the alphabet (a `=` too), a length no bytes have, or any other text
// than the one Share makes for those bytes (canonical: no stray bits in the last character),
// so a link cut short or mistyped there never opens another program.
function fromBase64Url(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  let binary;
  try {
    binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return toBase64Url(bytes) === text ? bytes : null;
}

// Whether `program` can go in a link: not with a NUL character, which a link never opens (as
// with a file, a text with one is no program), nor with half of a surrogate pair, which is
// no Unicode text and would turn into U+FFFD in UTF-8 (in a link, such bytes are broken).
// Matched by code point (`u`), so a whole pair is one character and never matches.
export function canShare(program) {
  return !/[\u0000\p{Surrogate}]/u.test(program);
}

// The link to the page at `pageUrl` (its own fragment dropped) that opens `program`.
export function shareLink(pageUrl, program) {
  return `${pageUrl.split('#')[0]}${prefix}${toBase64Url(new TextEncoder().encode(program))}`;
}

// What a link to the page (`location.href`: a whole URL, or only its `#` fragment) holds:
// null when its fragment is no shared program (none, empty, or another one), `{ program }`
// when it is one, and `{ problem }` when it is meant to be one but cannot be opened:
// 'tooLong' when the whole link is longer than a link Share gives, 'broken' when the fragment
// is not base64url of UTF-8 text (a link cut short or mistyped; strict UTF-8 also refuses
// the bytes of a lone surrogate). As with a file, a text with a NUL character is no program
// (see `canShare`).
export function programFromLink(link) {
  if (typeof link !== 'string') return null;
  const at = link.indexOf('#');
  const hash = at < 0 ? '' : link.slice(at);
  if (!hash.startsWith(prefix)) return null;
  if (link.length > maxLinkLength) return { problem: 'tooLong' };
  const bytes = fromBase64Url(hash.slice(prefix.length));
  if (!bytes) return { problem: 'broken' };
  let program;
  try {
    program = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return { problem: 'broken' };
  }
  return canShare(program) ? { program } : { problem: 'broken' };
}
