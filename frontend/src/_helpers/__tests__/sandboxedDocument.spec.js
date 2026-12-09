/**
 * In a sandboxed viewer page (null origin), storage and cookies throw. The stand-ins in
 * src/_helpers/sandboxedDocument.ts keep them working in memory.
 */
const denied = () => {
  throw new DOMException('The document is sandboxed', 'SecurityError');
};

describe('sandboxedDocument', () => {
  const originals = {};

  beforeAll(() => {
    originals.origin = Object.getOwnPropertyDescriptor(window, 'origin');
    Object.defineProperty(window, 'origin', { configurable: true, value: 'null' });
    Object.defineProperty(window, 'localStorage', { configurable: true, get: denied });
    Object.defineProperty(window, 'sessionStorage', { configurable: true, get: denied });
    jest.isolateModules(() => require('@/_helpers/sandboxedDocument'));
  });

  afterAll(() => {
    if (originals.origin) Object.defineProperty(window, 'origin', originals.origin);
  });

  it('should keep localStorage and sessionStorage in memory, separately', () => {
    window.localStorage.setItem('theme', 'dark');
    window.sessionStorage.setItem('step', 2);
    expect(window.localStorage.getItem('theme')).toBe('dark');
    expect(window.sessionStorage.getItem('step')).toBe('2');
    expect(window.localStorage.getItem('step')).toBeNull();
    expect(window.localStorage).toHaveLength(1);
    expect(window.localStorage.key(0)).toBe('theme');
    window.localStorage.removeItem('theme');
    expect(window.localStorage).toHaveLength(0);
  });

  it('should keep cookies set by page code, and delete expired ones', () => {
    document.cookie = 'a=1; path=/';
    document.cookie = 'b=2';
    expect(document.cookie).toBe('a=1; b=2');
    document.cookie = 'a=; max-age=0';
    expect(document.cookie).toBe('b=2');
  });
});
