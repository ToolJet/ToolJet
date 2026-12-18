import { isActiveContentUrl } from '@/AppBuilder/_helpers/safeUrl';

/*
  Rehype plugin for Markdown rendered with `rehype-raw` (Text widget Markdown mode, Chat messages).
  Run it after rehypeRaw so raw HTML has already been parsed into the tree.

  Applies the same active-content policy as the HTML format's DOMPurify sanitisation, and no more:
  styles, classes, ids, data-* attributes, tables, images and safe links are kept so saved apps
  render as before.
*/

const REMOVED_ELEMENTS = new Set([
  'script',
  'style',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'base',
  'link',
  'meta',
  'template',
  'noscript',
  // SVG animation sets attributes such as href in the browser, after the URL check below. DOMPurify drops these too.
  'animate',
  'animatemotion',
  'animatetransform',
  'set',
]);

const REMOVED_PROPERTIES = new Set(['srcDoc']);

// hast property names (property-information) of attributes that take a URL.
const URL_PROPERTIES = new Set([
  'href',
  'xLinkHref',
  'src',
  'action',
  'formAction',
  'data',
  'poster',
  'cite',
  'background',
  'ping',
  'codeBase',
]);

const isEventHandler = (name) => /^on/i.test(name);

const cleanProperties = (properties) => {
  if (!properties) return;
  for (const name of Object.keys(properties)) {
    if (
      isEventHandler(name) ||
      REMOVED_PROPERTIES.has(name) ||
      (URL_PROPERTIES.has(name) && isActiveContentUrl(String(properties[name] ?? '')))
    ) {
      delete properties[name];
    }
  }
};

const isRemovedElement = (tagName) => {
  const name = String(tagName).toLowerCase();
  // Inside an SVG, React creates `x:script` with createElementNS, which splits off the prefix and makes a
  // real SVG <script>. No Markdown needs a prefixed element, so every one is removed.
  return name.includes(':') || REMOVED_ELEMENTS.has(name);
};

const cleanChildren = (node) => {
  if (!Array.isArray(node.children)) return;
  node.children = node.children.filter((child) => !(child.type === 'element' && isRemovedElement(child.tagName)));
  for (const child of node.children) {
    if (child.type === 'element') cleanProperties(child.properties);
    cleanChildren(child);
  }
};

export default function rehypeStripActiveContent() {
  return (tree) => {
    cleanChildren(tree);
  };
}
