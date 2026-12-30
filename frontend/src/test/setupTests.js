require('@testing-library/jest-dom');

// Mirror src/index.jsx's i18next init (minus the http backend — tests never fetch
// translation files) so useTranslation() has a real instance instead of warning
// "You will need to pass in an i18next instance" on every render.
require('i18next')
  .use(require('react-i18next').initReactI18next)
  .init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en: { translation: {} } },
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });

// The resolver (src/AppBuilder/_stores/utils.js and src/_helpers/utils.js)
// deliberately console.logs inside its own catch blocks on expected error
// paths (see utils.resolver.spec.js) — that floods CI output for tests that
// intentionally exercise those paths. Silence console.log during tests;
// console.warn/console.error stay visible since those still surface real issues.
jest.spyOn(console, 'log').mockImplementation(() => {});

// The bundlers inline these as build-time constants via DefinePlugin; under jest
// they're live process.env reads, so give them the same defaults the bundlers use.
// Keep the edition default in sync with jest.config.js (ee when the submodule
// exists, ce otherwise).
const fs = require('fs');
const path = require('path');
process.env.TOOLJET_EDITION =
  process.env.TOOLJET_EDITION || (fs.existsSync(path.resolve(__dirname, '../../ee/modules')) ? 'ee' : 'ce');
process.env.ASSET_PATH = process.env.ASSET_PATH || '';
process.env.PYODIDE_BASE_URL = process.env.PYODIDE_BASE_URL || '/assets/libs/pyodide-0.23.2/';

// Suites can opt out of jsdom with a `@jest-environment node` docblock,
// so everything DOM-related must stay behind this guard.
if (typeof window !== 'undefined') {
  // findBy* and waitFor give up after 1s by default. A screen that renders only after several mocked requests needs
  // longer on a busy machine: QueryLibraryPage.spec.jsx took 74s instead of 24s and failed its first findBy. 3s stays
  // under jest's 5s test timeout, so a wait that never succeeds still fails with RTL's DOM dump.
  require('@testing-library/react').configure({ asyncUtilTimeout: 3000 });

  // Production Zustand connects to the optional Redux DevTools browser
  // extension. Provide only that external boundary; App Builder code remains real.
  if (!window.__REDUX_DEVTOOLS_EXTENSION__) {
    window.__REDUX_DEVTOOLS_EXTENSION__ = {
      connect: () => ({
        init() {},
        send() {},
        subscribe() {
          return () => {};
        },
        unsubscribe() {},
      }),
    };
  }
  // jsdom implements no ResizeObserver; useTextOverflow (Rocket TruncatedText) creates one when a cell mounts.
  // Same class of gap as the stubs below: a missing browser API, so the stub lives in the environment.
  if (!window.ResizeObserver) {
    window.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  Object.defineProperty(window, 'scrollTo', {
    writable: true,
    configurable: true,
    value: jest.fn(),
  });

  Object.defineProperty(URL, 'createObjectURL', {
    writable: true,
    configurable: true,
    value: URL.createObjectURL || jest.fn(() => 'blob:mock-url'),
  });

  Object.defineProperty(URL, 'revokeObjectURL', {
    writable: true,
    configurable: true,
    value: URL.revokeObjectURL || jest.fn(),
  });

  // Assign unconditionally. jsdom DOES define getContext — it just throws
  // "Not implemented: HTMLCanvasElement.prototype.getContext" when called, so
  // the old `if (!...)` guard never fired and plotly/chart widgets flooded
  // stderr. Stubbing the method is cheaper than mapping plotly to a stub,
  // and keeps the real chart component under test.
  HTMLCanvasElement.prototype.getContext = jest.fn(() => null);

  // Radix primitives (select, popover, slider, menu) open on pointer events and call pointer capture and
  // scrollIntoView, none of which jsdom implements: without PointerEvent a fired pointerdown carries no pointerType or
  // button and Radix ignores it, and without the others a press throws inside the component.
  if (!window.PointerEvent) {
    window.PointerEvent = class PointerEvent extends MouseEvent {
      constructor(type, init = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 1;
        this.pointerType = init.pointerType ?? 'mouse';
      }
    };
  }
  Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
  Element.prototype.setPointerCapture = Element.prototype.setPointerCapture || (() => {});
  Element.prototype.releasePointerCapture = Element.prototype.releasePointerCapture || (() => {});
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
}

afterEach(async () => {
  const sessions = globalThis.__TOOLJET_APP_BUILDER_TEST_SESSIONS__ || [];
  while (sessions.length) await sessions.pop()();
  // Reset every zustand store created during the test (see __mocks__/zustand.js).
  require('zustand').__resetAllStores?.();
  // The app's shared query client outlives a test; clear it so one spec's cache is never another's.
  require('@/_helpers/queryClient').queryClient.clear();
  jest.useRealTimers();
});
