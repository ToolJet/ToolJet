import * as net from 'net';

const KEY = '__TOOLJET_SSRF_RUNTIME_CONFIG__';

const setRuntimeConfig = (ranges: net.BlockList) => {
  (globalThis as Record<string, unknown>)[KEY] = {
    enabled: true,
    allowedHostnames: new Set<string>(),
    allowedRanges: ranges,
  };
};

/** Protection on, with 127.0.0.1 opened the way an admin's allowlist entry would open it. */
export const allowLoopback = (): void => {
  const ranges = new net.BlockList();
  ranges.addAddress('127.0.0.1');
  setRuntimeConfig(ranges);
};

/** Protection on, nothing allowlisted. */
export const strictSsrf = (): void => setRuntimeConfig(new net.BlockList());

export const clearSsrf = (): void => {
  delete (globalThis as Record<string, unknown>)[KEY];
};
