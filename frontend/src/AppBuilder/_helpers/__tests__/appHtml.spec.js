import { AppBuilderTestSession, defineAppBuilderScenario } from '@/test/app-builder';
import { sanitizeAppHtml } from '@/AppBuilder/_helpers/appHtml';

// Apps created from now on are saved with `stripHtmlStyleTags: true` in their global settings, and
// every App Builder HTML sink (Table HTML/Text/Markdown cells, Key-Value fields, ReorderableList,
// PopoverMenu options, tooltips, Text in HTML mode, the HTML widget) sanitises through this helper.
// Apps saved before the flag existed keep their <style> blocks.
const scenario = defineAppBuilderScenario({
  id: 'app-html-style-policy',
  name: 'App HTML drops <style> only for apps saved with stripHtmlStyleTags',
  primarySeam: 'store',
  surface: 'app-editor',
  edition: 'ce',
  environment: 'development',
  layout: 'desktop',
  version: 'draft',
  transferPath: 'not-applicable',
  access: 'authenticated',
  capabilities: {},
});

// The <style> is not first, so DOMPurify keeps it unless told otherwise (a leading one is hoisted out).
const STYLED = '<p class="flag" style="font-weight: 600">Styled</p><style>.flag { color: red }</style>';

describe('sanitizeAppHtml', () => {
  let session;
  beforeEach(() => {
    session = new AppBuilderTestSession({ scenario });
  });
  afterEach(() => session?.teardown?.());

  test('[AppHtml-STYLE-001] an app saved without the flag keeps its <style> blocks', () => {
    // Break this catches: stripping styles from every app, which would change apps saved before the flag.
    expect(sanitizeAppHtml(STYLED)).toContain('<style>.flag { color: red }</style>');
  });

  test('[AppHtml-STYLE-002] an app saved with stripHtmlStyleTags renders without <style>, keeping the rest', async () => {
    // Break this catches: a sink that ignores the flag, letting HTML content restyle the whole page.
    await session.store.act('setGlobalSettings', { stripHtmlStyleTags: true });

    const out = sanitizeAppHtml(STYLED);

    expect(out).not.toContain('<style');
    expect(out).not.toContain('color: red'); // the CSS does not leak in as visible text either
    expect(out).toContain('<p class="flag" style="font-weight: 600">Styled</p>');
  });

  test('[AppHtml-STYLE-003] scripts and event handlers are removed with and without the flag', async () => {
    const hostile = '<b>ok</b><img src="x" onerror="alert(1)"><script>alert(2)</script>';
    expect(sanitizeAppHtml(hostile)).toBe('<b>ok</b><img src="x">');

    await session.store.act('setGlobalSettings', { stripHtmlStyleTags: true });
    expect(sanitizeAppHtml(hostile)).toBe('<b>ok</b><img src="x">');
  });

  test('[AppHtml-STYLE-004] caller config is kept, and the flag adds to its forbidden tags', async () => {
    await session.store.act('setGlobalSettings', { stripHtmlStyleTags: true });

    const out = sanitizeAppHtml('<p>a</p><u>b</u><style>p{}</style>', { FORBID_TAGS: ['u'] });

    // <u> is removed with its text kept, as DOMPurify does for any forbidden tag; <style> goes entirely.
    expect(out).toBe('<p>a</p>b');
  });
});
