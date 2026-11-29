// Procedures: to ... end, their inputs, recursion, stop, and the limits that stop runaway
// recursion.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { maxRunDepth, run } from '../src/interpreter.js';

const near = (a, b) => Math.abs(a - b) < 1e-9;
const length = ({ x1, y1, x2, y2 }) => Math.hypot(x2 - x1, y2 - y1);

test('to square :s repeat 4 [fd :s rt 90] end square 50 draws four segments of 50', () => {
  const { error, segments, turtle } = run('to square :s repeat 4 [fd :s rt 90] end square 50');
  assert.equal(error, null);
  assert.equal(segments.length, 4);
  assert.ok(segments.every((segment) => near(length(segment), 50)));
  assert.ok(near(turtle.x, 0) && near(turtle.y, 0));
});

test('a procedure can be called above its definition', () => {
  const { error, segments } = run('square 30\nto square :s\n  repeat 4 [fd :s rt 90]\nend');
  assert.equal(error, null);
  assert.equal(segments.length, 4);
  assert.ok(segments.every((segment) => near(length(segment), 30)));
});

test('the inputs of a procedure end with the line of its to: a variable below is a body line', () => {
  const { error, segments } = run('fd 10\nto show :n\n:n\nend');
  assert.equal(error?.code, 'noCommand');
  assert.deepEqual([error.params.value, error.line, error.col], [':n', 3, 1]);
  assert.equal(segments.length, 0);
  // Inputs on the header line are still all read, however many there are.
  assert.equal(run('to sq :a :b\n  fd :a + :b\nend\nsq 3 4').turtle.y, 7);
});

test('to t fd 10 stop fd 10 end t moves 10', () => {
  const { error, turtle } = run('to t fd 10 stop fd 10 end t');
  assert.equal(error, null);
  assert.ok(near(turtle.y, 10));
});

test('stop inside a repeat returns from the whole procedure, and the caller goes on', () => {
  const { error, segments, turtle } = run('to t repeat 5 [fd 10 stop] fd 100 end t rt 90 fd 1');
  assert.equal(error, null);
  assert.equal(segments.length, 2);
  assert.ok(near(turtle.x, 1) && near(turtle.y, 10));
});

test('stop returns only from the innermost procedure', () => {
  const { error, turtle } = run('to inner fd 1 stop fd 100 end to outer inner fd 10 end outer');
  assert.equal(error, null);
  assert.ok(near(turtle.y, 11));
});

test('after an early stop, an input that shadowed the caller\'s gets the caller\'s value back', () => {
  const source = `make "x 1
    to inner :x print :x repeat 3 [stop] print "never end
    to outer :x inner 5 print :x end
    outer 2 print :x`;
  const { error, output } = run(source);
  assert.equal(error, null);
  assert.deepEqual(output, ['5', '2', '1']);
});

test('stop outside a procedure is notInProcedure, at its position, keeping the drawing', () => {
  const { error, segments } = run('fd 10\nrepeat 2 [állj]');
  assert.equal(error?.code, 'notInProcedure');
  assert.deepEqual([error.params.name, error.line, error.col], ['állj', 2, 11]);
  assert.equal(segments.length, 1);
});

test('runaway recursion stops with tooDeep or tooLong, after drawing segments of growing length', () => {
  const { error, segments } = run('to spiral :n fd :n rt 90 spiral :n + 5 end spiral 5');
  assert.ok(['tooDeep', 'tooLong'].includes(error?.code), error?.code);
  assert.ok(segments.length > 10);
  for (let i = 1; i < segments.length; i++) {
    assert.ok(near(length(segments[i]) - length(segments[i - 1]), 5), `segment ${i}`);
  }
});

test('the step budget stops runaway recursion before the depth limit, keeping the drawing', () => {
  // Four steps a call (the call, fd, rt and +): 100 steps run out 25 calls deep.
  const { error, segments } = run('to spiral :n\n  fd :n rt 90 spiral :n + 5\nend\nspiral 5', { maxSteps: 100 });
  assert.equal(error?.code, 'tooLong');
  assert.ok(segments.length >= 20 && segments.length < maxRunDepth, String(segments.length));
  assert.equal(error.line, 2);
  for (let i = 0; i < segments.length; i++) assert.ok(near(length(segments[i]), 5 * (i + 1)), `segment ${i}`);
});

test('a procedure that calls itself forever without moving is tooDeep at the call, never a RangeError', () => {
  const { error } = run('to f\n  f\nend\nf');
  assert.equal(error?.code, 'tooDeep');
  assert.deepEqual([error.params.name, error.line, error.col], ['f', 2, 3]);
  assert.equal(
    error.message,
    'I stopped the program because too many instructions were running inside one another. Check for nested [ ] blocks or a procedure that keeps calling itself.',
  );
});

test('deep recursion through deeply nested lists is tooDeep, never a RangeError', () => {
  // Each call is one level and runs 99 lists inside each other, 99 more, before calling
  // itself again: 100 levels a call, so maxRunDepth / 100 calls run, and the next is one
  // too many.
  const calls = maxRunDepth / 100;
  const nested = (inner) => 'repeat 1 ['.repeat(99) + inner + ']'.repeat(99);
  const source = `to f :n print :n ${nested('f :n + 1')} end f 1`;
  const { error, output } = run(source);
  assert.equal(error?.code, 'tooDeep');
  // At the call inside the innermost list.
  assert.deepEqual([error.params.name, error.col], ['f', source.indexOf('f :n + 1') + 1]);
  assert.deepEqual(output, Array.from({ length: calls }, (_, i) => String(i + 1)));
  // Moving in the innermost list, as deep as it may go.
  const deep = run(`to g :n ${nested('fd 1 g :n + 1')} end g 1`);
  assert.equal(deep.error?.code, 'tooDeep');
  assert.equal(deep.segments.length, calls);
});

test('the deepest run allowed fits in well under the default JavaScript stack', () => {
  // Node's and Chrome's default stack is 984 KB; the deepest runs must fit in 600 KB, so a
  // browser with a smaller stack, or more of it already in use, still gets tooDeep.
  const script = `
    import { run } from ${JSON.stringify(new URL('../src/interpreter.js', import.meta.url).href)};
    const nested = 'repeat 1 ['.repeat(99);
    const sources = [
      'to f f end f',
      'to g :n fd 1 g :n + 1 end g 1',
      \`to f \${nested}fd 1 f\${']'.repeat(99)} end f\`,
      \`to g :n fd 1 \${'('.repeat(99)}g :n + 1\${')'.repeat(99)} end g 1\`,
    ];
    console.log(sources.map((source) => {
      const { error, segments } = run(source);
      return \`\${error?.code} \${segments.length}\`;
    }).join(', '));`;
  const child = spawnSync(process.execPath, ['--stack-size=600', '--input-type=module', '-e', script], {
    encoding: 'utf8',
  });
  assert.equal(child.stderr, '');
  // Every call that may run does, also with 99 lists a call (100 levels each): the depth
  // limit stops them, not the stack.
  const calls = maxRunDepth;
  assert.equal(
    child.stdout.trim(),
    `tooDeep 0, tooDeep ${calls}, tooDeep ${calls / 100}, tooDeep ${calls}`,
  );
});

test('a stack too small for maxRunDepth still gets tooDeep at the innermost call, keeping the drawing', () => {
  // With a 150 KB stack the JavaScript stack overflows long before maxRunDepth: run() turns
  // that into tooDeep at the procedure call running when it happened, not a RangeError.
  const script = `
    import { run } from ${JSON.stringify(new URL('../src/interpreter.js', import.meta.url).href)};
    const source = \`to g :n\n  fd 1 print :n\n  \${'('.repeat(99)}g :n + 1\${')'.repeat(99)}\nend\ng 1\`;
    const { error, segments, output, turtle } = run(source);
    console.log(JSON.stringify({ error: error && { code: error.code, ...error.params, line: error.line, col: error.col },
      segments: segments.length, output, y: turtle.y }));`;
  const child = spawnSync(process.execPath, ['--stack-size=150', '--input-type=module', '-e', script], {
    encoding: 'utf8',
  });
  assert.equal(child.stderr, '');
  const { error, segments, output, y } = JSON.parse(child.stdout);
  assert.deepEqual(error, { code: 'tooDeep', name: 'g', line: 3, col: 102 });
  assert.ok(segments > 0 && segments < maxRunDepth, String(segments));
  assert.equal(y, segments);
  // The overflow may come between the fd and the print of the last call.
  assert.ok(output.length === segments || output.length === segments - 1, String(output.length));
  assert.deepEqual(output, Array.from({ length: output.length }, (_, i) => String(i + 1)));
});

test('procedure calls and the lists they run may be nested maxRunDepth deep, and no deeper', () => {
  // Each call of f is one level: the variable shows how many calls ran before the one too
  // many, which is the call inside the last one.
  const { error, output } = run('make "n 0 to f make "n :n + 1 print :n f end f');
  assert.equal(error?.code, 'tooDeep');
  assert.equal(output.at(-1), String(maxRunDepth));
});

test('a recursion within the depth limit runs to the end and draws a fractal tree', () => {
  // Without conditions (#8): the branches run 2 * level / (level + 1) times, which is once
  // for a level of 1 or more and not at all for level 0.
  const tree = `
    to tree :size :level
      fd :size
      repeat 2 * :level / (:level + 1) [
        lt 30 tree :size * 0.7 :level - 1
        rt 60 tree :size * 0.7 :level - 1
        lt 30
      ]
      bk :size
    end
    tree 80 5`;
  const { error, segments, turtle } = run(tree);
  assert.equal(error, null);
  // 1 + 2 + 4 + ... + 32 = 63 calls, each drawing its trunk there and back.
  assert.equal(segments.length, 126);
  assert.ok(near(turtle.x, 0) && near(turtle.y, 0) && near(turtle.heading, 0));
  assert.ok(segments.some((segment) => near(length(segment), 80 * 0.7 ** 5)));
});

test('an empty procedure called in a long loop still counts against the step budget', () => {
  const { error } = run('to nothing end repeat 1000000000 [nothing]', { maxSteps: 1000 });
  assert.equal(error?.code, 'tooLong');
});

test('inputs are local: a variable gets its value back when the procedure ends', () => {
  const { error, output } = run('make "n 1 to show :n print :n end show 2 print :n');
  assert.equal(error, null);
  assert.deepEqual(output, ['2', '1']);
  // An input that was not a variable before is not one after.
  assert.equal(run('to show :m print :m end show 2 print :m').error?.code, 'unsetVariable');
});

test('scope is dynamic: a procedure sees the inputs of the one that called it', () => {
  const { error, output } = run('to inner print :size end to outer :size inner end outer 7');
  assert.equal(error, null);
  assert.deepEqual(output, ['7']);
});

test('make of an input inside a procedure changes the input, not the outer variable', () => {
  const { error, output } = run('make "x 1 to f :x make "x 5 print :x end f 2 print :x');
  assert.equal(error, null);
  assert.deepEqual(output, ['5', '1']);
});

test('scope is dynamic: a make in a callee changes the input of its caller, and the global comes back', () => {
  const { error, output } = run('make "n 1\nto inner\nmake "n 5\nend\nto outer :n\ninner\nprint :n\nend\nouter 2\nprint :n');
  assert.equal(error, null);
  assert.deepEqual(output, ['5', '1']);
});

test('to fd :x end is a primitiveRedefined error, at the name', () => {
  const { error, segments } = run('fd 10\nto fd :x end');
  assert.equal(error?.code, 'primitiveRedefined');
  assert.deepEqual([error.params.name, error.line, error.col], ['fd', 2, 4]);
  assert.equal(segments.length, 0);
  // Every name of every primitive, also a keyword, in any case and accents.
  for (const name of ['FORWARD', 'elore', 'to', 'vege', 'állj']) {
    assert.equal(run(`to ${name} end`).error?.code, 'primitiveRedefined', name);
  }
});

test('Hungarian keywords define and call a procedure, with or without accents', () => {
  for (const source of [
    'tanuld négyzet :a ismételd 4 [e :a j 90] vége négyzet 30',
    'tanuld negyzet :a ismételd 4 [e :a j 90] vege negyzet 30',
  ]) {
    const { error, segments } = run(source);
    assert.equal(error, null, source);
    assert.equal(segments.length, 4, source);
    assert.ok(segments.every((segment) => near(length(segment), 30)), source);
  }
});

test('procedure names are case- and accent-insensitive, and keyword sets mix', () => {
  const { error, segments } = run('tanuld Négyzet :a ism 4 [e :a j 90] end NEGYZET 30 négyzet 10');
  assert.equal(error, null);
  assert.equal(segments.length, 8);
});

test('a quoted "to or "end is a word, not a keyword that starts or ends a definition', () => {
  const { error, output } = run('print "to\nto label\nprint "end\nend\nlabel');
  assert.equal(error, null);
  assert.deepEqual(output, ['to', 'end']);
});

test('a missing end is a syntax error pointing at the to, and nothing runs', () => {
  const { error, segments } = run('fd 10\nto square :s\n  repeat 4 [fd :s rt 90]\nsquare 50');
  assert.equal(error?.code, 'missingEnd');
  assert.deepEqual([error.params.name, error.line, error.col], ['square', 2, 1]);
  assert.equal(error.message, 'Add “end” at the end of the procedure “square”.');
  assert.equal(segments.length, 0);
  // A to before the end: the first procedure was never ended.
  const twice = run('to a fd 1\nto b fd 2 end').error;
  assert.equal(twice?.code, 'missingEnd');
  assert.deepEqual([twice.params.name, twice.line, twice.col], ['a', 1, 1]);
});

test('an end inside a [ that is never closed: the [ is the mistake', () => {
  const { error } = run('to t repeat 2 [fd 10 end t');
  assert.equal(error?.code, 'unmatchedBracket');
  assert.deepEqual([error.params.bracket, error.line, error.col], ['[', 1, 15]);
});

test('an unclosed [ and no end at all: the missing end is the mistake, at the to', () => {
  const { error } = run('fd 1\nto draw repeat 4 [fd 10');
  assert.equal(error?.code, 'missingEnd');
  assert.deepEqual([error.params.name, error.line, error.col], ['draw', 2, 1]);
  // An end hidden in the unclosed [ is still the ['s fault.
  const hidden = run('to draw repeat 4 [fd 10 vége');
  assert.equal(hidden.error?.code, 'unmatchedBracket');
  assert.deepEqual([hidden.error.params.bracket, hidden.error.col], ['[', 18]);
});

test('a program of 150,000 instructions runs: no engine argument limit is hit', () => {
  const { error, turtle } = run('fd 1 '.repeat(150_000));
  assert.equal(error, null);
  assert.equal(turtle.y, 150_000);
  // Also with a definition, so the program is cut into stretches.
  const split = run(`${'fd 1 '.repeat(150_000)}to t end ${'fd 1 '.repeat(150_000)}`);
  assert.equal(split.error, null);
  assert.equal(split.turtle.y, 300_000);
});

test('a mistake in a procedure is a syntax error even if it is never called', () => {
  const { error, segments } = run('fd 10 to t fd end');
  assert.equal(error?.code, 'notEnoughInputs');
  assert.equal(segments.length, 0);
});

test('a call cannot take its inputs from across a definition', () => {
  const { error } = run('fd to t end 10');
  assert.equal(error?.code, 'notEnoughInputs');
  assert.deepEqual([error.params.name, error.col], ['fd', 1]);
});

test('a procedure call needs all its inputs, and a procedure gives back no value', () => {
  const missing = run('to sq :a :b fd :a end sq 10').error;
  assert.equal(missing?.code, 'notEnoughInputs');
  assert.equal(missing.params.name, 'sq');
  assert.equal(run('to sq fd 1 end fd sq').error?.code, 'notAReporter');
  assert.equal(run('to sq fd 1 end repeat 2 sq').error?.code, 'notAList');
  // In parentheses, a call is still an instruction.
  assert.equal(run('to sq :a fd :a end (sq 10)').turtle.y, 10);
});

test('defining a procedure twice is alreadyDefined, at the second name', () => {
  const { error } = run('to t fd 1 end\nto T fd 2 end');
  assert.equal(error?.code, 'alreadyDefined');
  assert.deepEqual([error.params.name, error.line, error.col], ['T', 2, 4]);
});

test('to needs a name: noProcedureName at the to', () => {
  for (const source of ['to', 'to 5 end', 'to :x end', 'to [a] end']) {
    const { error } = run(source);
    assert.equal(error?.code, 'noProcedureName', source);
    assert.deepEqual([error.line, error.col], [1, 1], source);
  }
});

test('the name of a procedure must be on the line of its to', () => {
  const { error, segments } = run('to\nsquare :size\nfd :size\nend\nsquare 50');
  assert.equal(error?.code, 'noProcedureName');
  assert.deepEqual([error.params.name, error.line, error.col], ['to', 1, 1]);
  assert.equal(segments.length, 0);
});

test('to inside [ ] is toInsideList, and an end without to is endWithoutTo', () => {
  const inside = run('repeat 2 [to t fd 1 end]').error;
  assert.equal(inside?.code, 'toInsideList');
  assert.deepEqual([inside.params.name, inside.col], ['to', 11]);
  assert.equal(run('to t repeat 2 [to u end] end').error?.code, 'toInsideList');
  const end = run('fd 10 vége').error;
  assert.equal(end?.code, 'endWithoutTo');
  assert.deepEqual([end.params.name, end.col], ['vége', 7]);
  assert.equal(end.message, '“vége” only works at the end of a procedure definition.');
  assert.equal(run('to t fd 1 end end').error?.code, 'endWithoutTo');
});

test('every procedure error has an English message', () => {
  const cases = [
    ['to', 'noProcedureName', 'Put the new procedure name right after “to”, on the same line.'],
    ['to fd end', 'primitiveRedefined', '“fd” is already a command I know, so you can’t teach it again.'],
    ['to t end to t end', 'alreadyDefined', 'A procedure already has the name “t”. Give the new one a different name.'],
    ['repeat 1 [to t end]', 'toInsideList', '“to” can’t be inside [ ]: define a procedure on its own.'],
    ['end', 'endWithoutTo', '“end” only works at the end of a procedure definition.'],
    ['stop', 'notInProcedure', '“stop” only works inside a procedure.'],
  ];
  for (const [source, code, message] of cases) {
    const { error } = run(source);
    assert.equal(error?.code, code, source);
    assert.equal(error.message, message, source);
  }
});
