import rehypeStripActiveContent from '@/AppBuilder/_helpers/rehypeStripActiveContent';

const el = (tagName, properties = {}, children = []) => ({ type: 'element', tagName, properties, children });
const text = (value) => ({ type: 'text', value });
const root = (...children) => ({ type: 'root', children });
const run = (tree) => {
  rehypeStripActiveContent()(tree);
  return tree;
};

describe('rehypeStripActiveContent', () => {
  test.each([
    'script',
    'style',
    'iframe',
    'frame',
    'frameset',
    'object',
    'embed',
    'base',
    'link',
    'meta',
    'template',
    'animate',
    'animateMotion',
    'set',
  ])('[MD-SAFE-001] removes <%s> and its content', (tag) => {
    // Break this catches: an element the HTML format's policy removes surviving in Markdown.
    const tree = run(root(el('p', {}, [text('before')]), el(tag, {}, [text('payload')]), el('p', {}, [text('after')])));
    expect(tree.children.map((n) => n.tagName)).toEqual(['p', 'p']);
  });

  test('[MD-SAFE-002] removes nested active elements but keeps their safe siblings', () => {
    const tree = run(
      root(el('div', {}, [el('span', {}, [text('ok')]), el('iframe', { srcDoc: '<script>1</script>' })]))
    );
    expect(tree.children[0].children).toEqual([el('span', {}, [text('ok')])]);
  });

  test('[MD-SAFE-003] strips event-handler and srcdoc properties', () => {
    const tree = run(
      root(el('img', { src: 'https://x/y.png', onError: 'alert(1)', onLoad: 'x', srcDoc: 'x', alt: 'a' }))
    );
    expect(tree.children[0].properties).toEqual({ src: 'https://x/y.png', alt: 'a' });
  });

  test('[MD-SAFE-004] strips active-content URLs from every URL-bearing property, including SVG xlink:href', () => {
    const tree = run(
      root(
        el('a', { href: 'javascript:alert(1)', title: 't' }),
        el('svg', {}, [el('a', { xLinkHref: 'javascript:alert(1)' }), el('a', { href: ' java\tscript:x' })]),
        el('form', { action: 'javascript:x' }, [el('button', { formAction: 'data:text/html,x' })])
      )
    );
    expect(tree.children[0].properties).toEqual({ title: 't' });
    expect(tree.children[1].children[0].properties).toEqual({});
    expect(tree.children[1].children[1].properties).toEqual({});
    expect(tree.children[2].properties).toEqual({});
    expect(tree.children[2].children[0].properties).toEqual({});
  });

  test('[MD-SAFE-006] removes SVG animation that would set a link href after render', () => {
    // Break this catches: <set>/<animate attributeName="href"> changing a link to a script URL in the
    // browser, past the URL check on the link's own properties. DOMPurify drops both as well.
    const tree = run(
      root(
        el('svg', {}, [
          el('a', {}, [
            el('set', { attributeName: 'href', to: 'javascript:alert(1)' }),
            el('animate', { attributeName: 'href', values: 'javascript:alert(2)' }),
            el('text', { y: '20' }, [text('Open')]),
          ]),
        ])
      )
    );
    expect(tree.children[0].children[0].children).toEqual([el('text', { y: '20' }, [text('Open')])]);
  });

  test('[MD-SAFE-007] removes elements with a prefixed name, such as x:script and x:set inside an SVG', () => {
    // Break this catches: React creating `x:script` / `x:set` inside an SVG with createElementNS, which
    // splits off the prefix, so the browser gets a real SVG <script> (runs on render) or <set> (runs on click).
    const tree = run(
      root(
        el('svg', {}, [
          el('x:script', {}, [text('alert(document.domain)')]),
          el('a', {}, [
            el('X:Set', { attributeName: 'href', to: 'javascript:alert(1)' }),
            el('text', {}, [text('Go')]),
          ]),
        ])
      )
    );
    expect(tree.children[0].children).toEqual([el('a', {}, [el('text', {}, [text('Go')])])]);
  });

  test('[MD-SAFE-005] keeps formatting markup, styles, classes, ids, data attributes and safe links', () => {
    // Break this catches: a stricter-than-HTML-mode policy that strips attributes saved apps
    // rely on (D-02: no stricter than the HTML format's DOMPurify policy for these).
    const original = root(
      el('div', { className: ['card'], id: 'x', dataRow: '1', style: 'color: red' }, [
        el('a', { href: 'https://tooljet.com', target: '_blank' }, [text('docs')]),
        el('table', {}, [el('tbody', {}, [el('tr', {}, [el('td', {}, [text('1')])])])]),
        el('img', { src: '/logo.png', alt: 'logo' }),
      ])
    );
    const expected = JSON.parse(JSON.stringify(original));
    expect(run(original)).toEqual(expected);
  });
});
