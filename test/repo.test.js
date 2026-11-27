// The repo setup every later issue relies on: package.json, CI, GitHub Pages, licence and
// the agent instructions. Plain string and JSON checks on the files.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const file = (path) => new URL(`../${path}`, import.meta.url);
const read = (path) => readFileSync(file(path), 'utf8');

test('package.json is an ES module package tested with node --test, with no dependencies', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.scripts?.test, 'node --test');
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'bundleDependencies', 'bundledDependencies']) {
    assert.ok(!(field in pkg), `package.json has no ${field}`);
  }
});

// The push trigger of a workflow, as what follows `push` in its `on:`: null if there is no
// push trigger, '' if it is a plain `push` (on: push, on: [push, ...], a `- push` item or
// `push:` with no value), else the inline value or the indented lines under `push:`.
// Enough YAML for a hand-written workflow; anything it does not understand is not ''.
function pushTrigger(workflow) {
  const lines = workflow.split(/\r?\n/).filter((line) => !/^\s*(#.*)?$/.test(line));
  const start = lines.findIndex((line) => /^on:/.test(line));
  if (start < 0) return null;
  const inline = lines[start].replace(/^on:\s*/, '').replace(/\s+#.*$/, '');
  if (inline !== '') {
    if (/^push$/.test(inline) || /^\[[^{}]*\bpush\b[^{}]*\]$/.test(inline)) return '';
    return /\bpush\b/.test(inline) ? inline : null;
  }
  const block = [];
  for (const line of lines.slice(start + 1)) {
    if (!/^\s/.test(line)) break;
    block.push(line);
  }
  const indent = (line) => line.match(/^\s*/)[0].length;
  const at = block.findIndex((line) => /^\s+(-\s+push|push:.*)$/.test(line));
  if (at < 0) return null;
  if (/^\s+-\s+push$/.test(block[at])) return '';
  const value = block[at].replace(/^\s+push:\s*/, '').replace(/\s+#.*$/, '');
  if (value !== '') return /^(\{\s*\}|null|~)$/.test(value) ? '' : value;
  const under = [];
  for (const line of block.slice(at + 1)) {
    if (indent(line) <= indent(block[at])) break;
    under.push(line.trim());
  }
  return under.join('\n');
}

test('pushTrigger() reads the push filters of a workflow', () => {
  for (const plain of ['on: push\n', 'on: [push, pull_request]\n', 'on:\n  push:\n  pull_request:\n', 'on:\n  - push\n', 'on:\n  push: {}\n']) {
    assert.equal(pushTrigger(plain), '', plain);
  }
  assert.equal(pushTrigger('on:\n  push:\n    branches: [main]\n  pull_request:\n'), 'branches: [main]');
  assert.equal(pushTrigger('on:\n  push:\n    tags:\n      - v*\n'), 'tags:\n- v*');
  assert.equal(pushTrigger('on:\n  push:\n    paths-ignore: [docs/**]\n'), 'paths-ignore: [docs/**]');
  assert.equal(pushTrigger('on: { push: { branches: [main] } }\n'), '{ push: { branches: [main] } }');
  assert.equal(pushTrigger('on:\n  pull_request:\n'), null);
});

test('CI runs node --test on Node 22 for every push', () => {
  const workflow = read('.github/workflows/test.yml');
  assert.match(workflow, /^on:\s*\n(\s+\S.*\n)*?\s+push:/m, 'runs on push');
  // Every push, on any branch or tag and whatever it changes: no branches, tags or paths.
  assert.equal(pushTrigger(workflow), '', 'the push trigger has no branch, tag or path filters');
  assert.match(workflow, /^\s+node-version:\s*['"]?22['"]?\s*$/m, 'on Node 22');
  assert.match(workflow, /^\s+-?\s*run:\s*node --test\s*$/m, 'runs node --test');
});

test('GitHub Pages serves the files as they are', () => {
  assert.ok(existsSync(file('.nojekyll')), '.nojekyll exists');
});

test('the licence is MIT', () => {
  assert.match(read('LICENSE'), /^MIT License\n/);
  assert.match(read('LICENSE'), /Permission is hereby granted, free of charge/);
});

test('the README is in Hungarian', () => {
  const readme = read('README.md');
  assert.match(readme, /[áéíóöőúüű]/i, 'has Hungarian letters');
  assert.match(readme, /(^|\s)(és|egy|nem|böngészőben)(\s|[.,]|$)/im, 'has Hungarian words');
});

test('the agent instructions are in AGENTS.md, and CLAUDE.md only points to them', () => {
  assert.ok(existsSync(file('AGENTS.md')), 'AGENTS.md exists');
  assert.match(read('CLAUDE.md'), /^@AGENTS\.md\n?$/);
});
