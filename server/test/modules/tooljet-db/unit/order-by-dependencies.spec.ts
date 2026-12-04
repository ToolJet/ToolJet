import { orderByDependencies } from '@modules/tooljet-db/services/tooljet-db-promote.service';

describe('orderByDependencies', () => {
  const deps = (entries: Record<string, string[]>) => new Map(Object.entries(entries));
  const order = (ids: string[], entries: Record<string, string[]>) => orderByDependencies(ids, deps(entries)).ordered;

  it('puts a table after the table it references, whatever order it arrives in', () => {
    expect(order(['actions', 'observations'], { actions: ['observations'] })).toEqual(['observations', 'actions']);
  });

  it('orders a chain parents first', () => {
    expect(order(['a', 'b', 'c'], { a: ['b'], b: ['c'] })).toEqual(['c', 'b', 'a']);
  });

  it('keeps the incoming order for tables that do not depend on each other', () => {
    expect(order(['sites', 'marks', 'actions'], {})).toEqual(['sites', 'marks', 'actions']);
  });

  it('ignores a dependency that is not in the list', () => {
    expect(order(['a'], { a: ['elsewhere'] })).toEqual(['a']);
  });

  it('ignores a table referencing itself', () => {
    expect(orderByDependencies(['a'], deps({ a: ['a'] }))).toEqual({ ordered: ['a'], cycles: [] });
  });

  describe('when tables reference each other', () => {
    it('reports the tables that reference each other as one cycle', () => {
      const { ordered, cycles } = orderByDependencies(['x', 'y', 'z'], deps({ x: ['y'], y: ['x'] }));
      expect(cycles).toEqual([['x', 'y']]);
      expect([...ordered].sort()).toEqual(['x', 'y', 'z']);
    });

    it('lists a table that depends on a cycle after the cycle', () => {
      const { ordered, cycles } = orderByDependencies(['x', 'a', 'b'], deps({ x: ['a'], a: ['b'], b: ['a'] }));
      expect(ordered).toEqual(['a', 'b', 'x']);
      expect(cycles).toEqual([['a', 'b']]);
    });

    it('lists a table the cycle depends on before the cycle', () => {
      const { ordered, cycles } = orderByDependencies(['a', 'b', 'root'], deps({ a: ['b', 'root'], b: ['a'] }));
      expect(ordered).toEqual(['root', 'a', 'b']);
      expect(cycles).toEqual([['a', 'b']]);
    });

    it('keeps two separate cycles apart', () => {
      const { cycles } = orderByDependencies(['a', 'b', 'c', 'd'], deps({ a: ['b'], b: ['a'], c: ['d'], d: ['c'] }));
      expect(cycles).toEqual([
        ['a', 'b'],
        ['c', 'd'],
      ]);
    });

    it('puts a table between two cycles after the one it depends on and before the one that depends on it', () => {
      const { ordered } = orderByDependencies(
        ['a', 'b', 'mid', 'c', 'd'],
        deps({ c: ['d'], d: ['c'], mid: ['c'], a: ['mid', 'b'], b: ['a'] })
      );
      expect(ordered).toEqual(['c', 'd', 'mid', 'a', 'b']);
    });
  });
});
