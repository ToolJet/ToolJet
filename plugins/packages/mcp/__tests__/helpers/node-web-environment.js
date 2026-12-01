// Jest 27's node environment hides Node's web globals, which undici and the MCP SDK need.
const NodeEnvironment = require('jest-environment-node');

const WEB_GLOBALS = [
  'ReadableStream',
  'WritableStream',
  'TransformStream',
  'TextEncoder',
  'TextDecoder',
  'TextDecoderStream',
  'TextEncoderStream',
  'fetch',
  'Request',
  'Response',
  'Headers',
  'FormData',
  'Blob',
  'File',
  'AbortController',
  'AbortSignal',
  'URL',
  'URLSearchParams',
  'MessageChannel',
  'MessagePort',
  'MessageEvent',
  'Event',
  'EventTarget',
  'DOMException',
  'structuredClone',
  'performance',
  'queueMicrotask',
  'setImmediate',
  'clearImmediate',
  'BroadcastChannel',
  'WebAssembly',
  'crypto',
  'CompressionStream',
  'DecompressionStream',
];

class NodeWebEnvironment extends NodeEnvironment {
  constructor(config, context) {
    super(config, context);
    for (const name of WEB_GLOBALS) {
      if (name in globalThis && !(name in this.global)) {
        this.global[name] = globalThis[name];
      }
    }
  }
}

module.exports = NodeWebEnvironment;
