/** @jest-environment node */
import { findBindings, parseRegion, regionsFor } from '../bindings';

test('finds multiple bindings in surrounding text and skips an incomplete binding', () => {
  expect(findBindings('a {{x}} b {{ y.z }}')).toEqual([
    { from: 4, to: 5 },
    { from: 12, to: 17 },
  ]);
  expect(findBindings('plain {{ a')).toEqual([]);
  expect(findBindings('plain')).toEqual([]);
});

test.each([" {a: '}}'} ", ' `a ${{x: 1}.x} }}` ', ' /}}/.test(value) ', ' 1 /* }} */ + 2 '])(
  'keeps braces that belong to JavaScript in %s',
  (expression) => {
    expect(findBindings('{{' + expression + '}}')).toEqual([{ from: 2, to: 2 + expression.length }]);
  }
);

test('keeps the original position of names in the second binding', () => {
  const text = '{{a}} {{components.b}}';
  const { tree, offset } = parseRegion(text, findBindings(text)[1], 'binding');
  expect(tree.topNode.firstChild?.firstChild?.from).toBe(8 - offset);
});

test('uses an expression in bindings and accepts top-level return and await in code', () => {
  const error = (text: string, mode: 'binding' | 'code') => {
    const { tree } = parseRegion(text, regionsFor(text, mode)[0], mode);
    let hasError = false;
    tree.iterate({
      enter: (node) => {
        if (node.type.isError) hasError = true;
      },
    });
    return hasError;
  };
  expect(error('{{ components.button1. }}', 'binding')).toBe(true);
  expect(error('{{ a ? b : c }}', 'binding')).toBe(false);
  expect(error('return await queries.getOrders.run();', 'code')).toBe(false);
});
