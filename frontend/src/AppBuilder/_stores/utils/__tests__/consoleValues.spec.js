import { consoleLevel, evalLineOf, formatConsoleArgs, toPlain } from '../consoleValues';

describe('formatConsoleArgs', () => {
  test('joins the arguments the way the browser console prints them', () => {
    expect(formatConsoleArgs(['total', 42, true, null, undefined])).toEqual({ text: 'total 42 true null undefined' });
  });

  test('prints an object as JSON and keeps it for expanding', () => {
    expect(formatConsoleArgs(['order', { id: 7, items: [1, 2] }])).toEqual({
      text: 'order {"id":7,"items":[1,2]}',
      values: ['order', { id: 7, items: [1, 2] }],
    });
  });

  test('an error prints as its name and message', () => {
    expect(formatConsoleArgs([new TypeError('x is not a function')]).text).toBe('TypeError: x is not a function');
  });

  test('a very long text is cut', () => {
    const { text } = formatConsoleArgs(['a'.repeat(5000)]);
    expect(text.length).toBeLessThanOrEqual(2001);
    expect(text.endsWith('…')).toBe(true);
  });
});

describe('toPlain', () => {
  test('keeps plain data as it is', () => {
    expect(toPlain({ a: [1, 'two', { b: false }] })).toEqual({ a: [1, 'two', { b: false }] });
  });

  test('marks a circular reference instead of looping', () => {
    const order = { id: 1 };
    order.self = order;
    expect(toPlain(order)).toEqual({ id: 1, self: '[Circular]' });
  });

  test('names what JSON cannot hold', () => {
    function total() {}
    expect(toPlain({ total, at: new Date('2026-01-02T03:04:05.000Z'), big: BigInt(5), none: undefined })).toEqual({
      total: '[Function total]',
      at: '2026-01-02T03:04:05.000Z',
      big: '5n',
      none: 'undefined',
    });
  });

  test('stops at a depth and a length, so a huge value stays small', () => {
    const deep = { a: { b: { c: { d: { e: { f: 1 } } } } } };
    expect(toPlain(deep)).toEqual({ a: { b: { c: { d: '[Object]' } } } });
    const long = toPlain(Array.from({ length: 150 }, (_, i) => i));
    expect(long).toHaveLength(101);
    expect(long[100]).toBe('… 50 more');
  });
});

describe('consoleLevel', () => {
  test.each([
    ['log', 'info'],
    ['info', 'info'],
    ['debug', 'info'],
    ['warn', 'warning'],
    ['error', 'error'],
  ])('console.%s is a Debugger %s', (method, level) => {
    expect(consoleLevel(method)).toBe(level);
  });
});

describe('evalLineOf', () => {
  test('the line in code run through new Function, from a Chrome stack', () => {
    const stack = [
      'Error',
      '    at Object.log (http://localhost/main.js:10:5)',
      '    at eval (eval at executeMultilineJS (http://localhost/main.js:20:9), <anonymous>:5:9)',
    ].join('\n');
    expect(evalLineOf(stack)).toBe(3);
  });

  test('the line from a Firefox stack', () => {
    const stack = [
      'log@http://localhost/main.js:10:5',
      'anonymous@http://localhost/main.js line 20 > Function:4:3',
    ].join('\n');
    expect(evalLineOf(stack)).toBe(2);
  });

  test('no line when the stack names none', () => {
    expect(evalLineOf('Error\n    at http://localhost/main.js:10:5')).toBeUndefined();
    expect(evalLineOf(undefined)).toBeUndefined();
  });
});
