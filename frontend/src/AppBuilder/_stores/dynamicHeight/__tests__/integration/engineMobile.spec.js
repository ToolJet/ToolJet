/**
 * Dynamic height on the mobile layout (dynamic height revamp C12). The editor solves the layout it shows: a hand-made
 * mobile layout or the one auto mobile layout stacks. What grows on mobile is placed from the mobile positions, and
 * leaves the desktop layout alone.
 *
 * Runs on the real composed store, seeded through `seedApp`. Saving goes to MSW.
 */
import { http, HttpResponse } from 'msw';
import config from 'config';
import '@/test/setupMsw';
import { server } from '@/test/msw/server';
import useStore from '@/AppBuilder/_stores/store';
import { seedApp, binding } from '@/test/app-builder';
import { flushDynamicHeight } from '../../engine';
import { widget } from './dynamicHeightPage';

const s = () => useStore.getState();
const pass = (changes) => flushDynamicHeight(useStore.getState, { changes });
const placeAll = () => flushDynamicHeight(useStore.getState, { fullModules: ['canvas'] });
const temps = () => s().temporaryLayouts;
const saved = (id, layout) => s().getCurrentPageComponents('canvas')[id].layouts[layout];

const DH = { dynamicHeight: binding('{{true}}') };

describe('dynamic height on the mobile layout (C12)', () => {
  beforeEach(() => {
    server.use(http.all(`${config.apiUrl}/v2/apps/*`, () => HttpResponse.json({})));
  });

  // t grows from 40 to 90. On desktop x sits beside it (t in columns 20–39, x in 0–9); on the hand-made mobile layout,
  // 20 px under it, in the same columns.
  const handMade = () =>
    seedApp({
      t: widget('t', 'Text', {
        top: 0,
        left: 20,
        width: 20,
        properties: DH,
        mobile: { top: 0, left: 0, width: 10, height: 40 },
      }),
      x: widget('x', 'Button', { top: 0, left: 0, width: 10, mobile: { top: 60, left: 0, width: 10, height: 40 } }),
    });

  it('[DynamicHeight-MOBILE-001] places what grows on a hand-made mobile layout from its mobile positions', () => {
    handMade();
    s().setCurrentLayout('mobile');
    pass([{ id: 't', height: 90 }]);
    expect(temps().x).toEqual({ top: 110, height: 40 });
  });

  it('[DynamicHeight-MOBILE-002] takes nothing placed on mobile to the desktop layout, which mobile left alone', () => {
    handMade();
    s().setCurrentLayout('mobile');
    pass([{ id: 't', height: 90 }]);
    // Back on desktop, solved again as the store does on a layout switch, before desktop reports any height: t is not
    // drawn at the height it took on mobile, and x beside it is not pushed.
    s().setCurrentLayout('desktop');
    s().getDynamicHeightScheduler().flush();
    expect(temps().t?.height ?? saved('t', 'desktop').height).toBe(40);
    expect(temps().x?.top ?? saved('x', 'desktop').top).toBe(0);
    expect(saved('t', 'desktop')).toMatchObject({ top: 0, left: 20, height: 40 });
    expect(saved('x', 'desktop')).toMatchObject({ top: 0, left: 0 });
  });

  it('[DynamicHeight-MOBILE-003] pushes what auto mobile layout stacks under a widget that grows', async () => {
    // Side by side on desktop; auto mobile layout stacks x under t (both shown on mobile).
    const onMobile = (definition) => {
      definition.component.definition.others = { showOnMobile: { value: '{{true}}' } };
      return definition;
    };
    seedApp({
      t: onMobile(
        widget('t', 'Text', { top: 0, left: 0, width: 20, properties: DH, mobile: { top: 0, left: 0, width: 10 } })
      ),
      x: onMobile(widget('x', 'Button', { top: 0, left: 20, width: 10, mobile: { top: 0, left: 0, width: 10 } })),
    });
    // Turned on from the mobile view, where its toolbar is.
    s().setCurrentLayout('mobile');
    await s().turnOnAutoComputeLayout('canvas');
    const [tMobile, xMobile] = [saved('t', 'mobile'), saved('x', 'mobile')];
    expect(xMobile.top).toBeGreaterThanOrEqual(tMobile.top + tMobile.height);

    pass([{ id: 't', height: tMobile.height + 50 }]);
    expect(temps().x.top).toBe(xMobile.top + 50);
  });

  it('[DynamicHeight-MOBILE-004] nudges from where a widget is on mobile, and saves to the mobile layout only', () => {
    handMade();
    s().setCurrentLayout('mobile');
    s().setSelectedComponents(['x']);
    s().moveComponentPosition('ArrowDown');
    placeAll();
    expect(saved('x', 'mobile').top).toBe(70);
    expect(saved('x', 'desktop')).toMatchObject({ top: 0, left: 0 });
  });

  it('[DynamicHeight-MOBILE-005] nudges a widget pushed on mobile one row from where it is drawn there (D2)', () => {
    handMade();
    s().setCurrentLayout('mobile');
    pass([{ id: 't', height: 90 }]);
    s().setSelectedComponents(['x']);
    s().moveComponentPosition('ArrowDown');
    placeAll();
    // Drawn at 110 under t on mobile, one row lower: 120. On desktop x is beside t, and stays as saved.
    expect(temps().x).toEqual({ top: 120, height: 40 });
    expect(saved('x', 'desktop')).toMatchObject({ top: 0, left: 0 });
  });
});
