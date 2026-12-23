import { isEnvConstantId, readLocalPins, writeLocalPins } from '../localPins';

const SCOPE = { userId: 'user-1', workspaceId: 'ws-1' };

describe('localPins', () => {
  beforeEach(() => localStorage.clear());

  test('reads no pins when nothing is saved', () => {
    expect(readLocalPins(SCOPE)).toEqual({ Global: [], Secret: [] });
  });

  test('round-trips the pins of both tabs in order', () => {
    writeLocalPins(SCOPE, { Global: ['env:Global:B', 'env:Global:A'], Secret: ['env:Secret:S'] });

    expect(readLocalPins(SCOPE)).toEqual({ Global: ['env:Global:B', 'env:Global:A'], Secret: ['env:Secret:S'] });
  });

  test('keeps pins apart per user and per workspace', () => {
    writeLocalPins(SCOPE, { Global: ['env:Global:A'], Secret: [] });

    expect(readLocalPins({ ...SCOPE, userId: 'user-2' }).Global).toEqual([]);
    expect(readLocalPins({ ...SCOPE, workspaceId: 'ws-2' }).Global).toEqual([]);
  });

  test('reads no pins from corrupt or wrongly shaped storage', () => {
    localStorage.setItem('tj:constants-pins:user-1:ws-1', '{not json');
    expect(readLocalPins(SCOPE)).toEqual({ Global: [], Secret: [] });

    localStorage.setItem('tj:constants-pins:user-1:ws-1', JSON.stringify({ Global: 'x', Secret: [1, 'env:Secret:S'] }));
    expect(readLocalPins(SCOPE)).toEqual({ Global: [], Secret: ['env:Secret:S'] });
  });

  test('does not throw when storage is blocked', () => {
    const blocked = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    expect(() => writeLocalPins(SCOPE, { Global: [], Secret: [] })).not.toThrow();
    blocked.mockRestore();
  });

  test('reports whether the pins were saved', () => {
    expect(writeLocalPins(SCOPE, { Global: ['env:Global:A'], Secret: [] })).toBe(true);

    const blocked = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(writeLocalPins(SCOPE, { Global: [], Secret: [] })).toBe(false);
    blocked.mockRestore();
  });

  test('tells environment constants from workspace ones by id', () => {
    expect(isEnvConstantId('env:Global:API_URL')).toBe(true);
    expect(isEnvConstantId('3f8c1e6a-0d5b-4a43-9a53-1d6f2a6d9c11')).toBe(false);
  });
});
