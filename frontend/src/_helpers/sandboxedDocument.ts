/**
 * A public app's viewer page can be served sandboxed (server/src/helpers/viewer-isolation.helper.ts). Such a page has
 * a null origin: reading `localStorage`, `sessionStorage` or `document.cookie` throws. ToolJet's code and app code
 * (RunJS, `{{ }}`) both use them, so in that page they become in-memory stand-ins that last until the page is closed,
 * as for a private window. Must run before any other module: it is the entry bundle's first import.
 */

class MemoryStorage implements Storage {
  private items = new Map<string, string>();

  get length(): number {
    return this.items.size;
  }

  clear(): void {
    this.items.clear();
  }

  getItem(key: string): string | null {
    return this.items.has(String(key)) ? this.items.get(String(key)) : null;
  }

  key(index: number): string | null {
    return Array.from(this.items.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.items.delete(String(key));
  }

  setItem(key: string, value: string): void {
    this.items.set(String(key), String(value));
  }
}

/** Cookies set by page code, kept in memory. Attributes (path, expiry…) are dropped; `max-age=0` or a past expiry deletes. */
function memoryCookieJar() {
  const cookies = new Map<string, string>();
  return {
    get: () => Array.from(cookies, ([name, value]) => `${name}=${value}`).join('; '),
    set: (cookie: string) => {
      const [pair, ...attributes] = String(cookie).split(';');
      const separator = pair.indexOf('=');
      const name = (separator < 0 ? '' : pair.slice(0, separator)).trim();
      const value = separator < 0 ? pair.trim() : pair.slice(separator + 1).trim();
      const expired = attributes.some((attribute) => {
        const [key, attributeValue = ''] = attribute.split('=').map((part) => part.trim().toLowerCase());
        if (key === 'max-age') return Number(attributeValue) <= 0;
        if (key === 'expires') return Date.parse(attributeValue) < Date.now();
        return false;
      });
      if (expired) cookies.delete(name);
      else cookies.set(name, value);
    },
  };
}

function storageIsDenied(): boolean {
  try {
    return !window.localStorage;
  } catch {
    return true;
  }
}

/** True when this page is a sandboxed (null origin) document. */
export const isSandboxedDocument = window.origin === 'null';

if (isSandboxedDocument && storageIsDenied()) {
  const define = (target: object, name: string, descriptor: PropertyDescriptor) =>
    Object.defineProperty(target, name, { configurable: true, enumerable: true, ...descriptor });
  const local = new MemoryStorage();
  const session = new MemoryStorage();
  const jar = memoryCookieJar();
  define(window, 'localStorage', { get: () => local });
  define(window, 'sessionStorage', { get: () => session });
  define(document, 'cookie', { get: jar.get, set: jar.set });
}
