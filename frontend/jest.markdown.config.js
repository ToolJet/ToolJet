// Runs `*.markdown.spec.*` files against the REAL Markdown pipeline: react-markdown, remark-gfm and rehype-raw
// (plus the App Builder's own rehype plugins), instead of the pass-through stubs the main config maps them to.
//
// The main config stubs that tree because transforming its ~30 ESM-only packages slows every suite that touches
// a Markdown-rendering widget. Keeping the real pipeline to the few specs that assert on rendered Markdown (what
// raw HTML survives, in which order the plugins run) pays that cost once. `npm run test:ci` runs both configs.
const base = require('./jest.config');

const {
  '^react-markdown$': _reactMarkdownStub,
  '^(remark|rehype)-.*$': _pluginStub,
  ...moduleNameMapper
} = base.moduleNameMapper;

// The react-markdown / unified / micromark / mdast / hast tree, all ESM-only.
const markdownEsmPackages = [
  'react-markdown',
  'remark-[^/]+',
  'rehype-[^/]+',
  'unified',
  'bail',
  'is-plain-obj',
  'trough',
  'vfile[^/]*',
  'unist-[^/]+',
  'mdast-[^/]+',
  'micromark[^/]*',
  'decode-named-character-reference',
  'character-entities[^/]*',
  'character-reference-invalid',
  'is-alphanumerical',
  'is-alphabetical',
  'is-decimal',
  'is-hexadecimal',
  'hast-[^/]+',
  'hastscript',
  'property-information',
  'space-separated-tokens',
  'comma-separated-tokens',
  'html-url-attributes',
  'devlop',
  'zwitch',
  'ccount',
  'longest-streak',
  'markdown-table',
  'trim-lines',
  'web-namespaces',
  'estree-util-[^/]+',
  'html-void-elements',
  'stringify-entities',
  'escape-string-regexp',
  'parse5',
  'entities',
  '@ungap/structured-clone',
];

module.exports = {
  ...base,
  moduleNameMapper,
  testMatch: ['**/__tests__/**/*.markdown.spec.[jt]s?(x)'],
  testPathIgnorePatterns: ['/node_modules/'],
  transformIgnorePatterns: [base.transformIgnorePatterns[0].replace('(?!(', `(?!(${markdownEsmPackages.join('|')}|`)],
  collectCoverage: false,
};
