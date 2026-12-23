/**
 * Statistics: the approved contract at
 * frontend/ee/test/app-builder/widgets/Statistics/TESTING.md.
 * Shared setup lives in Widgets/widgetHarness.js.
 *
 * Real store, real RenderWidget, real Statistics component. Nothing about the
 * widget is mocked; the real @tabler/icons-react icon and the real
 * WidgetIcon up/down trend icons are exercised as-is.
 *
 * Test titles carry their approved scenario ID
 * (frontend/ee/test/app-builder/widgets/Statistics/TESTING.md) as a
 * `[Statistics-FAMILY-NNN]` prefix, per the widget-testing-contract validator.
 */
import React from 'react';
import { screen, waitFor } from '@testing-library/react';
import {
  AppBuilderTestSession,
  binding,
  componentDefinition,
  defineAppBuilderScenario,
  seedApp,
} from '@/test/app-builder';
import RenderWidget from '@/AppBuilder/AppCanvas/RenderWidget';
import {
  createWidgetHarness,
  MODULE_ID,
  store,
  widgetProps,
} from '@/AppBuilder/Widgets/__tests__/integration/widgetHarness';
import { themeColour } from '@/AppBuilder/Widgets/Statistics';
import { statisticsConfig } from '@tooljet/widget-definitions';
import { buildComponentMetaDefinition } from '@/_helpers/appUtils';

const ID = 'stats1';
const NAME = 'statistics1';

// Baseline is `statistics.js`'s own `definition.properties`, copied verbatim.
// `hideSecondary` is deliberately OMITTED: production's own seeding block
// omits it too (see the contract's research findings), so leaving it out
// here reproduces the real gap instead of papering over it.
const DEFAULT_PROPERTIES = {
  primaryValueLabel: binding('This months earnings'),
  primaryValue: binding('682.3'),
  primaryPrefixText: binding(''),
  primarySuffixText: binding(''),
  secondaryValueLabel: binding('Last month'),
  secondaryValue: binding('2.85'),
  secondaryPrefixText: binding(''),
  secondarySuffixText: binding(''),
  secondarySignDisplay: binding('positive'),
  dataAlignment: binding('left'),
  secondaryValueAlignment: binding('horizontal'),
  icon: binding('IconDatabaseDollar'),
  iconDirection: binding('right'),
  loadingState: binding('{{false}}'),
  visibility: binding('{{true}}'),
  dynamicHeight: binding('{{false}}'),
  collapseWhenHidden: binding('{{false}}'),
  tooltip: binding(''),
  tooltipFormat: binding('plainText'),
};

const DEFAULT_STYLES = {
  primaryLabelSize: binding('{{14}}'),
  primaryLabelColour: binding('var(--cc-placeholder-text)'),
  primaryValueSize: binding('{{34}}'),
  primaryTextColour: binding('var(--cc-primary-text)'),
  iconColor: binding('var(--cc-primary-brand)'),
  secondaryLabelSize: binding('{{14}}'),
  secondaryLabelColour: binding('var(--cc-placeholder-text)'),
  secondaryValueSize: binding('{{14}}'),
  positiveSecondaryValueColor: binding('var(--cc-success-systemStatus)'),
  negativeSecondaryValueColor: binding('var(--cc-error-systemStatus)'),
  backgroundColor: binding('var(--cc-surface1-surface)'),
  borderColor: binding('var(--cc-default-border)'),
  borderRadius: binding('{{6}}'),
  boxShadow: binding('0px 0px 0px 0px #00000040'),
  // Pinned to Custom: the registered definition now seeds new drops onto the theme.
  borderRadiusStyle: binding('custom'),
  boxShadowStyle: binding('custom'),
  padding: binding('default'),
  // Written by the Inspector Icon field's show/hide eye (contract D-08); production seeds a literal `true`.
  iconVisibility: binding(true),
};

const widget = createWidgetHarness({
  componentType: 'Statistics',
  handle: NAME,
  id: ID,
  defaultProperties: DEFAULT_PROPERTIES,
  defaultStyles: DEFAULT_STYLES,
});

const card = () => document.querySelector(`[data-cy="${NAME}"]`);
const exposed = (key) => widget.exposed()?.[key];
const spinner = () => document.querySelector('.spinner-border[role="status"]');

describe('Statistics: primary value', () => {
  beforeEach(widget.setup);
  afterEach(widget.teardown);

  test('[Statistics-PRI-001] renders the configured primary label and value on mount', async () => {
    widget.render();

    await waitFor(() => expect(card()).toBeInTheDocument());
    expect(screen.getByText('This months earnings')).toBeInTheDocument();
    expect(screen.getByText('682.3')).toBeInTheDocument();
  });

  test('[Statistics-PRI-002] a bound property change (not a CSA call) updates the rendered primary value and exposed variables', async () => {
    widget.render();
    await waitFor(() => expect(screen.getByText('682.3')).toBeInTheDocument());

    widget.render({ properties: { primaryValue: binding('999.1'), primaryValueLabel: binding('Renamed label') } });

    await waitFor(() => expect(screen.getByText('999.1')).toBeInTheDocument());
    expect(screen.getByText('Renamed label')).toBeInTheDocument();
    expect(exposed('primaryValue')).toBe('999.1');
    expect(exposed('primaryLabel')).toBe('Renamed label');
  });

  test('[Statistics-PRI-003] prefix and suffix text compose around the primary value with no separator', async () => {
    widget.render({ properties: { primaryPrefixText: binding('$'), primarySuffixText: binding('/mo') } });

    await waitFor(() => expect(screen.getByText('$682.3/mo')).toBeInTheDocument());
  });

  test('[Statistics-PRI-003] empty prefix/suffix defaults produce no visible decoration', async () => {
    widget.render();

    await waitFor(() => expect(screen.getByText('682.3')).toBeInTheDocument());
    expect(screen.queryByText('$682.3')).not.toBeInTheDocument();
  });
});

describe('Statistics: secondary value', () => {
  beforeEach(widget.setup);
  afterEach(widget.teardown);

  test('[Statistics-SEC-001] hideSecondary: true hides the whole secondary block', async () => {
    widget.render({ properties: { hideSecondary: binding('{{true}}') } });

    await waitFor(() => expect(card()).toBeInTheDocument());
    expect(screen.queryByText('Last month')).not.toBeInTheDocument();
    expect(screen.queryByText('2.85')).not.toBeInTheDocument();
  });

  test('[Statistics-SEC-001] an omitted hideSecondary (the real missing-seed-default) renders the secondary block, same as false', async () => {
    // No `hideSecondary` in properties at all — reproduces the gap in
    // `definition.properties` the contract's research findings recorded.
    widget.render();
    await waitFor(() => expect(screen.getByText('Last month')).toBeInTheDocument());
    expect(screen.getByText('2.85')).toBeInTheDocument();
  });

  test('[Statistics-SEC-001] hideSecondary: false renders the secondary block, same as omitted', async () => {
    widget.render({ properties: { hideSecondary: binding('{{false}}') } });
    await waitFor(() => expect(screen.getByText('Last month')).toBeInTheDocument());
  });

  test('[Statistics-SEC-002] renders the configured secondary label and value', async () => {
    widget.render({ properties: { secondaryValueLabel: binding('vs last quarter'), secondaryValue: binding('7.4') } });

    await waitFor(() => expect(screen.getByText('vs last quarter')).toBeInTheDocument());
    expect(screen.getByText('7.4')).toBeInTheDocument();
  });

  test('[Statistics-SEC-003] secondary prefix and suffix text compose around the secondary value', async () => {
    widget.render({ properties: { secondaryPrefixText: binding('+'), secondarySuffixText: binding('%') } });

    await waitFor(() => expect(screen.getByText('+2.85%')).toBeInTheDocument());
  });

  test('[Statistics-SEC-004] secondarySignDisplay "positive" shows the up-trend icon with the positive color', async () => {
    widget.render({
      styles: { positiveSecondaryValueColor: binding('#0a7d2c'), negativeSecondaryValueColor: binding('#b00020') },
    });

    await waitFor(() => expect(card().querySelector('path[fill="#1E823B"]')).toBeInTheDocument());
    expect(card().querySelector('path[stroke="#D72D39"]')).not.toBeInTheDocument();
    expect(screen.getByText('2.85')).toHaveStyle({ color: '#0a7d2c' });
  });

  test('[Statistics-SEC-004] secondarySignDisplay "negative" shows the down-trend icon with the negative color', async () => {
    widget.render({
      properties: { secondarySignDisplay: binding('negative') },
      styles: { positiveSecondaryValueColor: binding('#0a7d2c'), negativeSecondaryValueColor: binding('#b00020') },
    });

    await waitFor(() => expect(card().querySelector('path[stroke="#D72D39"]')).toBeInTheDocument());
    expect(card().querySelector('path[fill="#1E823B"]')).not.toBeInTheDocument();
    expect(screen.getByText('2.85')).toHaveStyle({ color: '#b00020' });
  });

  test('[Statistics-SEC-004] secondarySignDisplay "none" hides the trend icon but still applies the positive color (characterized as-is)', async () => {
    widget.render({
      properties: { secondarySignDisplay: binding('none') },
      styles: { positiveSecondaryValueColor: binding('#0a7d2c'), negativeSecondaryValueColor: binding('#b00020') },
    });

    await waitFor(() => expect(screen.getByText('2.85')).toBeInTheDocument());
    expect(card().querySelector('path[fill="#1E823B"]')).not.toBeInTheDocument();
    expect(card().querySelector('path[stroke="#D72D39"]')).not.toBeInTheDocument();
    expect(screen.getByText('2.85')).toHaveStyle({ color: '#0a7d2c' });
  });
});

describe('Statistics: layout', () => {
  beforeEach(widget.setup);
  afterEach(widget.teardown);

  test('[Statistics-LAY-001] dataAlignment sets text alignment for left/center/right', async () => {
    widget.render({ properties: { dataAlignment: binding('left'), iconDirection: binding('left') } });
    await waitFor(() => expect(screen.getByText('682.3')).toHaveStyle({ textAlign: 'left' }));

    widget.render({ properties: { dataAlignment: binding('right'), iconDirection: binding('left') } });
    await waitFor(() => expect(screen.getByText('682.3')).toHaveStyle({ textAlign: 'right' }));

    widget.render({ properties: { dataAlignment: binding('center') } });
    await waitFor(() => expect(screen.getByText('682.3')).toHaveStyle({ textAlign: 'center' }));
  });

  test('[Statistics-LAY-001] dataAlignment: center switches the card to a centered column layout', async () => {
    widget.render({ properties: { dataAlignment: binding('center') } });

    await waitFor(() => expect(card()).toHaveStyle({ flexDirection: 'column', alignItems: 'center' }));
  });

  test('[Statistics-LAY-002] secondaryValueAlignment switches the secondary block between vertical and horizontal', async () => {
    widget.render({ properties: { secondaryValueAlignment: binding('vertical') } });
    await waitFor(() => {
      const label = screen.getByText('Last month');
      expect(label.closest('div')).toHaveClass('tw-flex-col');
    });

    widget.render({ properties: { secondaryValueAlignment: binding('horizontal') } });
    await waitFor(() => {
      const label = screen.getByText('Last month');
      expect(label.closest('div')).not.toHaveClass('tw-flex-col');
    });
  });

  test('[Statistics-LAY-003] the configured icon renders, and changing the icon property renders a different icon', async () => {
    // The real @tabler/icons-react icon component's own identifying
    // `tabler-icon-<name>` class is overwritten (not merged) by the
    // `className="tw-shrink-0"` Statistics.jsx passes in, so the icon is
    // identified here by its real, distinct SVG path data instead.
    widget.render();

    await waitFor(() =>
      expect(card().querySelector('svg.tw-shrink-0 path')).toHaveAttribute(
        'd',
        'M4 6c0 1.657 3.582 3 8 3s8 -1.343 8 -3s-3.582 -3 -8 -3s-8 1.343 -8 3'
      )
    );

    widget.render({ properties: { icon: binding('IconHome2') } });

    await waitFor(() =>
      expect(card().querySelector('svg.tw-shrink-0 path')).toHaveAttribute('d', 'M5 12l-2 0l9 -9l9 9l-2 0')
    );
  });

  test('[Statistics-LAY-004] iconDirection "right" reverses layout only when dataAlignment is left/right, not center', async () => {
    widget.render({ properties: { dataAlignment: binding('left'), iconDirection: binding('right') } });
    await waitFor(() => expect(card()).toHaveStyle({ flexDirection: 'row-reverse' }));

    widget.render({ properties: { dataAlignment: binding('left'), iconDirection: binding('left') } });
    await waitFor(() => expect(card()).not.toHaveStyle({ flexDirection: 'row-reverse' }));

    widget.render({ properties: { dataAlignment: binding('center'), iconDirection: binding('right') } });
    await waitFor(() => expect(card()).toHaveStyle({ flexDirection: 'column' }));
    expect(card()).not.toHaveStyle({ flexDirection: 'row-reverse' });
  });

  test('[Statistics-LAY-005] loadingState: true centers content regardless of dataAlignment and renders only the spinner', async () => {
    widget.render({
      properties: { dataAlignment: binding('left'), iconDirection: binding('left'), loadingState: binding('{{true}}') },
    });

    await waitFor(() => expect(spinner()).toBeInTheDocument());
    expect(card()).toHaveStyle({ flexDirection: 'column', alignItems: 'center' });
    expect(screen.queryByText('682.3')).not.toBeInTheDocument();
    expect(screen.queryByText('Last month')).not.toBeInTheDocument();
    expect(card().querySelector('svg.tabler-icon-database-dollar')).not.toBeInTheDocument();
  });

  test('[Statistics-LAY-005] loadingState: true centers alignment but a default iconDirection: "right" still wins the flex-direction', async () => {
    // Real interaction discovered while characterizing this widget: the loading
    // spread (`dataAlignment === 'center' || isLoading`) and the iconDirection
    // spread (`iconDirection === 'right' && dataAlignment !== 'center'`) both
    // touch `flexDirection`, and the iconDirection spread is applied SECOND in
    // `Statistics.jsx`'s `baseStyle`, so it silently wins whenever both are
    // active — only `alignItems`/`justifyContent` end up centered.
    widget.render({ properties: { dataAlignment: binding('left'), loadingState: binding('{{true}}') } });

    await waitFor(() => expect(spinner()).toBeInTheDocument());
    expect(card()).toHaveStyle({ flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'center' });
  });
});

describe('Statistics: styles', () => {
  beforeEach(widget.setup);
  afterEach(widget.teardown);

  test('[Statistics-STY-001] primary label/value size and color styles apply as configured', async () => {
    widget.render({
      styles: {
        primaryLabelSize: binding('{{20}}'),
        primaryLabelColour: binding('#222222'),
        primaryValueSize: binding('{{48}}'),
        primaryTextColour: binding('#333333'),
      },
    });

    await waitFor(() =>
      expect(screen.getByText('This months earnings')).toHaveStyle({ fontSize: '20px', color: '#222222' })
    );
    expect(screen.getByText('682.3')).toHaveStyle({ fontSize: '48px', color: '#333333' });
  });

  test('[Statistics-STY-001] a saved colour that is not a legacy default is used as is in dark mode', async () => {
    // Legacy default hexes map to theme variables: Statistics-BUG-007.
    widget.render({ styles: { primaryTextColour: binding('#ABCDEF') }, darkMode: true });
    await waitFor(() => expect(screen.getByText('682.3')).toHaveStyle({ color: '#ABCDEF' }));
  });

  test('[Statistics-STY-002] icon color style applies to the rendered icon', async () => {
    widget.render({ styles: { iconColor: binding('#00aabb') } });

    await waitFor(() => expect(card().querySelector('svg.tw-shrink-0')).toHaveAttribute('stroke', '#00aabb'));
  });

  test('[Statistics-STY-003] secondary label/value size and color styles apply as configured', async () => {
    widget.render({
      styles: {
        secondaryLabelSize: binding('{{18}}'),
        secondaryLabelColour: binding('#444444'),
        secondaryValueSize: binding('{{22}}'),
      },
    });

    await waitFor(() => expect(screen.getByText('Last month')).toHaveStyle({ fontSize: '18px', color: '#444444' }));
    expect(screen.getByText('2.85')).toHaveStyle({ fontSize: '22px' });
  });

  test('[Statistics-STY-004] container styles apply, and padding: none changes the computed card height', async () => {
    widget.render({
      styles: { backgroundColor: binding('#101010'), borderColor: binding('#202020'), borderRadius: binding('{{10}}') },
    });

    await waitFor(() =>
      expect(card()).toHaveStyle({ backgroundColor: '#101010', borderRadius: '10px', border: '1px solid #202020' })
    );

    widget.render({ styles: { padding: binding('none') } });
    await waitFor(() => expect(card()).toHaveStyle({ height: '40px' }));

    widget.render({ styles: { padding: binding('default') } });
    await waitFor(() => expect(card()).not.toHaveStyle({ height: '40px' }));
  });
});

describe('Statistics: component-specific actions and state precedence', () => {
  beforeEach(widget.setup);
  afterEach(widget.teardown);

  test('[Statistics-CSA-001] setPrimaryValue updates the value, survives an unrelated property re-resolve, but yields to a genuine property change', async () => {
    widget.render();
    await waitFor(() => expect(screen.getByText('682.3')).toBeInTheDocument());

    await widget.act('setPrimaryValue', '1234');
    await waitFor(() => expect(screen.getByText('1234')).toBeInTheDocument());
    expect(exposed('primaryValue')).toBe('1234');

    // Unrelated re-resolve: primaryValue property stays the same, an unrelated
    // property (the label) changes.
    widget.render({ properties: { primaryValueLabel: binding('changed label') } });
    await waitFor(() => expect(screen.getByText('changed label')).toBeInTheDocument());
    expect(screen.getByText('1234')).toBeInTheDocument();

    // Genuine change: primaryValue itself is reconfigured and must win.
    widget.render({ properties: { primaryValue: binding('555') } });
    await waitFor(() => expect(screen.getByText('555')).toBeInTheDocument());
    expect(screen.queryByText('1234')).not.toBeInTheDocument();
  });

  test('[Statistics-CSA-002] setSecondaryValue updates the value, survives an unrelated property re-resolve, but yields to a genuine property change', async () => {
    widget.render();
    await waitFor(() => expect(screen.getByText('2.85')).toBeInTheDocument());

    await widget.act('setSecondaryValue', '42');
    await waitFor(() => expect(screen.getByText('42')).toBeInTheDocument());
    expect(exposed('secondaryValue')).toBe('42');

    widget.render({ properties: { secondaryValueLabel: binding('changed label') } });
    await waitFor(() => expect(screen.getByText('changed label')).toBeInTheDocument());
    expect(screen.getByText('42')).toBeInTheDocument();

    widget.render({ properties: { secondaryValue: binding('9') } });
    await waitFor(() => expect(screen.getByText('9')).toBeInTheDocument());
    expect(screen.queryByText('42')).not.toBeInTheDocument();
  });

  test('[Statistics-CSA-003] setLoading toggles the spinner, survives an unrelated property re-resolve, but yields to a genuine property change', async () => {
    widget.render({ properties: { loadingState: binding('{{false}}') } });
    await waitFor(() => expect(screen.getByText('682.3')).toBeInTheDocument());
    expect(spinner()).not.toBeInTheDocument();

    // CSA sets loading ON while the loadingState property stays false.
    await widget.act('setLoading', true);
    await waitFor(() => expect(spinner()).toBeInTheDocument());
    expect(exposed('isLoading')).toBe(true);

    // Unrelated re-resolve: loadingState property is UNCHANGED (still false);
    // a naive implementation that resyncs on every render would wrongly hide
    // the spinner here. (The label itself isn't in the DOM while loading —
    // the whole non-spinner branch is unrendered — so the unrelated change is
    // confirmed via the exposed variable instead of DOM text.)
    widget.render({ properties: { loadingState: binding('{{false}}'), primaryValueLabel: binding('changed label') } });
    await waitFor(() => expect(exposed('primaryLabel')).toBe('changed label'));
    expect(spinner()).toBeInTheDocument();

    // Genuine change #1: loadingState actually flips false -> true.
    widget.render({ properties: { loadingState: binding('{{true}}') } });
    await waitFor(() => expect(spinner()).toBeInTheDocument());

    // Genuine change #2: loadingState actually flips true -> false. This is
    // the discriminating assertion — it only passes if the property change is
    // still driving local state, not merely coinciding with the CSA's earlier
    // (opposite-direction) value.
    widget.render({ properties: { loadingState: binding('{{false}}') } });
    await waitFor(() => expect(spinner()).not.toBeInTheDocument());
  });

  test('[Statistics-CSA-004] setVisibility hides the card without unmounting it, survives an unrelated property re-resolve, but yields to a genuine property change', async () => {
    widget.render({ properties: { visibility: binding('{{true}}') } });
    await waitFor(() => expect(card()).toHaveStyle({ display: 'flex' }));

    // CSA hides the card while the visibility property stays true.
    await widget.act('setVisibility', false);
    await waitFor(() => expect(card()).toHaveStyle({ display: 'none' }));
    expect(card()).toBeInTheDocument();
    expect(exposed('isVisible')).toBe(false);

    // Unrelated re-resolve: visibility property is UNCHANGED (still true); a
    // naive implementation that resyncs on every render would wrongly reveal
    // the card here.
    widget.render({ properties: { visibility: binding('{{true}}'), primaryValueLabel: binding('changed label') } });
    await waitFor(() => expect(screen.getByText('changed label')).toBeInTheDocument());
    expect(card()).toHaveStyle({ display: 'none' });

    // Genuine change #1: visibility actually flips true -> false.
    widget.render({ properties: { visibility: binding('{{false}}') } });
    await waitFor(() => expect(card()).toHaveStyle({ display: 'none' }));

    // Genuine change #2: visibility actually flips false -> true. Discriminating
    // assertion, same reasoning as CSA-003.
    widget.render({ properties: { visibility: binding('{{true}}') } });
    await waitFor(() => expect(card()).toHaveStyle({ display: 'flex' }));
  });
});

describe('Statistics: exposed variables', () => {
  beforeEach(widget.setup);
  afterEach(widget.teardown);

  test('[Statistics-VAR-001] primaryLabel, secondaryLabel, and secondarySignDisplay exposed variables track their properties', async () => {
    widget.render();
    await waitFor(() => expect(exposed('primaryLabel')).toBe('This months earnings'));
    expect(exposed('secondaryLabel')).toBe('Last month');
    expect(exposed('secondarySignDisplay')).toBe('positive');

    widget.render({
      properties: {
        primaryValueLabel: binding('new primary label'),
        secondaryValueLabel: binding('new secondary label'),
        secondarySignDisplay: binding('negative'),
      },
    });

    await waitFor(() => expect(exposed('primaryLabel')).toBe('new primary label'));
    expect(exposed('secondaryLabel')).toBe('new secondary label');
    expect(exposed('secondarySignDisplay')).toBe('negative');
  });
});

const primaryValueEl = () => card().querySelector('h2');
const secondaryValueEl = () => screen.getByText('Last month').previousElementSibling.querySelector('p');

describe('Statistics: bug fixes', () => {
  beforeEach(widget.setup);
  afterEach(widget.teardown);

  // Values the Value property path turns into '' (component-properties-validation.js findDefault).
  const NON_TEXT = [
    ['null', null],
    ['undefined', undefined],
    ['an object', { a: 1 }],
    ['an array', [1, 2]],
    ['a boolean', true],
    ['NaN', NaN],
  ];

  test.each(NON_TEXT)(
    '[Statistics-BUG-001] setPrimaryValue with %s shows blank and exposes ""',
    async (_label, value) => {
      // Break this catches: the setter stores the raw value and the card prints "null"/"[object Object]"/"1,2".
      widget.render();
      await waitFor(() => expect(screen.getByText('682.3')).toBeInTheDocument());

      await widget.act('setPrimaryValue', value);

      await waitFor(() => expect(primaryValueEl().textContent.trim()).toBe(''));
      expect(exposed('primaryValue')).toBe('');
    }
  );

  test('[Statistics-BUG-001] setPrimaryValue with a number shows it as text, same as the Value property', async () => {
    widget.render();
    await waitFor(() => expect(screen.getByText('682.3')).toBeInTheDocument());

    await widget.act('setPrimaryValue', 42);

    await waitFor(() => expect(primaryValueEl().textContent.trim()).toBe('42'));
    expect(exposed('primaryValue')).toBe('42');
  });

  test('[Statistics-BUG-001] the Value property {{null}} shows blank (reference path)', async () => {
    widget.render({ properties: { primaryValue: binding('{{null}}') } });

    await waitFor(() => expect(card()).toBeInTheDocument());
    expect(primaryValueEl().textContent.trim()).toBe('');
  });

  test.each(NON_TEXT)(
    '[Statistics-BUG-002] setSecondaryValue with %s shows blank and exposes ""',
    async (_label, value) => {
      // Break this catches: the secondary setter stores the raw value and the card prints it.
      widget.render();
      await waitFor(() => expect(screen.getByText('2.85')).toBeInTheDocument());

      await widget.act('setSecondaryValue', value);

      await waitFor(() => expect(secondaryValueEl().textContent.trim()).toBe(''));
      expect(exposed('secondaryValue')).toBe('');
    }
  );

  test('[Statistics-BUG-002] setSecondaryValue with a number shows it as text', async () => {
    widget.render();
    await waitFor(() => expect(screen.getByText('2.85')).toBeInTheDocument());

    await widget.act('setSecondaryValue', 7);

    await waitFor(() => expect(secondaryValueEl().textContent.trim()).toBe('7'));
    expect(exposed('secondaryValue')).toBe('7');
  });

  test('[Statistics-BUG-003] setSecondaryValue with a Symbol shows blank instead of crashing the card', async () => {
    // Break this catches: a template literal on a Symbol throws and the card renders "Something went wrong".
    widget.render();
    await waitFor(() => expect(screen.getByText('2.85')).toBeInTheDocument());

    await widget.act('setSecondaryValue', Symbol('s'));

    await waitFor(() => expect(secondaryValueEl().textContent.trim()).toBe(''));
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument();
    expect(screen.getByText('682.3')).toBeInTheDocument();
  });

  test('[Statistics-BUG-003] setPrimaryValue with a Symbol shows blank instead of "Symbol(s)"', async () => {
    widget.render();
    await waitFor(() => expect(screen.getByText('682.3')).toBeInTheDocument());

    await widget.act('setPrimaryValue', Symbol('s'));

    await waitFor(() => expect(primaryValueEl().textContent.trim()).toBe(''));
    expect(screen.queryByText('Symbol(s)')).not.toBeInTheDocument();
  });

  test.each([
    ['#000000', 'var(--cc-primary-text)'],
    ['#8092AB', 'var(--cc-placeholder-text)'],
    ['#123456', '#123456'],
    ['var(--cc-primary-text)', 'var(--cc-primary-text)'],
  ])('[Statistics-BUG-007] saved colour %s renders as %s', (saved, rendered) => {
    // Break this catches: an old 2022 default hex is used literally (or dropped) instead of the theme default.
    // Pure seam: jsdom's cssstyle rejects var() colours, so the rendered style cannot show the mapping.
    expect(themeColour(saved)).toBe(rendered);
  });

  test('[Statistics-BUG-007] dark mode no longer forces #FFFFFC on the old default colours', async () => {
    widget.render({
      darkMode: true,
      styles: {
        primaryTextColour: binding('#000000'),
        primaryLabelColour: binding('#8092AB'),
        secondaryLabelColour: binding('#8092AB'),
      },
    });

    await waitFor(() => expect(primaryValueEl()).toBeInTheDocument());
    expect(primaryValueEl()).not.toHaveStyle({ color: '#FFFFFC' });
    expect(screen.getByText('This months earnings')).not.toHaveStyle({ color: '#FFFFFC' });
    expect(screen.getByText('Last month')).not.toHaveStyle({ color: '#FFFFFC' });
  });

  // Mounts the card inside a real Container, the parent from the QA report.
  const renderInsideContainer = () => {
    const session = new AppBuilderTestSession({
      scenario: defineAppBuilderScenario({
        id: 'statistics-inside-container',
        name: 'Statistics inside a Container',
        primarySeam: 'rtl',
        surface: 'app-editor',
        edition: 'ce',
        environment: 'development',
        layout: 'desktop',
        version: 'draft',
        transferPath: 'not-applicable',
        access: 'authenticated',
        capabilities: { observers: true, media: { matches: false }, dnd: true },
      }),
    });
    const container = componentDefinition('container1', 'container1', 'Container', {
      loadingState: binding('{{false}}'),
      visibility: binding('{{true}}'),
      disabledState: binding('{{false}}'),
      showHeader: binding('{{false}}'),
    });
    const child = componentDefinition(ID, NAME, 'Statistics', DEFAULT_PROPERTIES);
    child.component.parent = 'container1';
    child.component.definition.styles = { ...DEFAULT_STYLES };
    child.component.definition.others = { showOnDesktop: binding('{{true}}'), showOnMobile: binding('{{false}}') };
    seedApp({ container1: container, [ID]: child }, { moduleId: MODULE_ID });
    store().setEditorLoading(false, MODULE_ID);
    store().setCurrentMode('view', MODULE_ID);
    session.render(<RenderWidget {...widgetProps('container1', 'Container', { currentMode: 'view' })} />);
    return session;
  };
  const setParentLoading = (session, loading, parentId = 'container1') =>
    session.store.act(() =>
      store().setComponentProperty(
        parentId,
        'loadingState',
        `{{${loading}}}`,
        'properties',
        'value',
        false,
        MODULE_ID,
        { saveAfterAction: false }
      )
    );

  test('[Statistics-BUG-004] a value set by setPrimaryValue survives the parent Container showing its loader', async () => {
    // Break this catches: the card remounts after the loader and re-seeds its value from the property.
    const session = renderInsideContainer();
    await waitFor(() => expect(screen.getByText('682.3')).toBeInTheDocument());

    await widget.act('setPrimaryValue', '777');
    await waitFor(() => expect(screen.getByText('777')).toBeInTheDocument());

    await setParentLoading(session, true);
    await waitFor(() => expect(screen.queryByText('777')).not.toBeInTheDocument());
    await setParentLoading(session, false);

    await waitFor(() => expect(screen.getByText('777')).toBeInTheDocument());
    expect(screen.queryByText('682.3')).not.toBeInTheDocument();
    expect(exposed('primaryValue')).toBe('777');
  });

  test('[Statistics-BUG-004] setSecondaryValue and setLoading values also survive the parent Container loader', async () => {
    const session = renderInsideContainer();
    await waitFor(() => expect(screen.getByText('2.85')).toBeInTheDocument());

    await widget.act('setSecondaryValue', '42');
    await widget.act('setLoading', true);
    await waitFor(() => expect(spinner()).toBeInTheDocument());

    await setParentLoading(session, true);
    await setParentLoading(session, false);

    await waitFor(() => expect(card()).toBeInTheDocument());
    expect(spinner()).toBeInTheDocument();
    expect(exposed('isLoading')).toBe(true);
    expect(exposed('secondaryValue')).toBe('42');
  });

  test('[Statistics-BUG-004] a card hidden by setVisibility stays hidden after the parent Container loader', async () => {
    const session = renderInsideContainer();
    await waitFor(() => expect(card()).toHaveStyle({ display: 'flex' }));

    await widget.act('setVisibility', false);
    await waitFor(() => expect(card()).toHaveStyle({ display: 'none' }));

    await setParentLoading(session, true);
    await setParentLoading(session, false);

    await waitFor(() => expect(card()).toBeInTheDocument());
    expect(card()).toHaveStyle({ display: 'none' });
    expect(exposed('isVisible')).toBe(false);
  });

  test('[Statistics-BUG-004] a value set by setPrimaryValue survives the parent Form loader', async () => {
    widget.renderInsideForm();
    await waitFor(() => expect(screen.getByText('682.3')).toBeInTheDocument());

    await widget.act('setPrimaryValue', '777');
    await waitFor(() => expect(screen.getByText('777')).toBeInTheDocument());

    await setParentLoading(widget.session, true, 'form1');
    await waitFor(() => expect(screen.queryByText('777')).not.toBeInTheDocument());
    await setParentLoading(widget.session, false, 'form1');

    await waitFor(() => expect(card()).toBeInTheDocument());
    expect(screen.getByText('777')).toBeInTheDocument();
  });

  test('[Statistics-BUG-004] a Value property change while the parent is loading wins over the earlier action value', async () => {
    // Break this catches: restoring the action value even though the query refreshed the property meanwhile.
    const session = renderInsideContainer();
    await waitFor(() => expect(screen.getByText('682.3')).toBeInTheDocument());

    await widget.act('setPrimaryValue', '777');
    await setParentLoading(session, true);
    await session.store.act(() =>
      store().setComponentProperty(ID, 'primaryValue', '999', 'properties', 'value', false, MODULE_ID, {
        saveAfterAction: false,
      })
    );
    await setParentLoading(session, false);

    await waitFor(() => expect(screen.getByText('999')).toBeInTheDocument());
    expect(screen.queryByText('777')).not.toBeInTheDocument();
    expect(exposed('primaryValue')).toBe('999');
  });

  describe('text that does not fit', () => {
    const LONG_VALUE = 'LONG-123456789012345678901234567890';
    const LONG_LABEL = 'LONG label that is wider than the card';
    let restoreGeometry;

    // jsdom has no layout: any element whose text contains "LONG" is wider than its box.
    beforeEach(() => {
      const scrollWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth');
      const clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
      Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
        configurable: true,
        get() {
          return this.textContent.includes('LONG') ? 500 : 100;
        },
      });
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 100 });
      // jsdom defines these on Element.prototype, so there is usually nothing to put back here.
      restoreGeometry = () => {
        if (scrollWidth) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', scrollWidth);
        else delete HTMLElement.prototype.scrollWidth;
        if (clientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', clientWidth);
        else delete HTMLElement.prototype.clientWidth;
      };
    });
    afterEach(() => restoreGeometry());

    const tooltipsWithText = (text) =>
      [...document.querySelectorAll('[data-cy="widget-tooltip"]')].filter((el) => el.textContent.includes(text));

    test('[Statistics-BUG-005] labels and values stay on one line and end in an ellipsis', async () => {
      // Break this catches: text wraps (word-break) and the card cuts the last line with no sign.
      widget.render();
      await waitFor(() => expect(primaryValueEl()).toBeInTheDocument());

      for (const el of [
        screen.getByText('This months earnings'),
        primaryValueEl(),
        secondaryValueEl(),
        screen.getByText('Last month'),
      ]) {
        expect(el).toHaveStyle({ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' });
      }
    });

    test('[Statistics-BUG-005] hovering a cut-off value shows its full text, prefix and suffix included', async () => {
      widget.render({
        properties: {
          primaryValue: binding(LONG_VALUE),
          primaryPrefixText: binding('$'),
          primarySuffixText: binding('/mo'),
        },
      });
      await waitFor(() => expect(primaryValueEl()).toBeInTheDocument());

      await widget.session.user.hover(primaryValueEl());

      await waitFor(() => expect(tooltipsWithText(`$${LONG_VALUE}/mo`).length).toBeGreaterThan(0));
    });

    test('[Statistics-BUG-005] hovering a cut-off label shows its full text', async () => {
      widget.render({ properties: { secondaryValueLabel: binding(LONG_LABEL) } });
      await waitFor(() => expect(screen.getByText(LONG_LABEL)).toBeInTheDocument());

      await widget.session.user.hover(screen.getByText(LONG_LABEL));

      await waitFor(() => expect(tooltipsWithText(LONG_LABEL).length).toBeGreaterThan(0));
    });

    test('[Statistics-BUG-006] over cut-off text only the text tooltip shows, not the component tooltip', async () => {
      // Break this catches: the card's own tooltip opens on top of (or instead of) the full-text tooltip.
      widget.render({ properties: { primaryValue: binding(LONG_VALUE), tooltip: binding('Card hint') } });
      await waitFor(() => expect(primaryValueEl()).toBeInTheDocument());

      await widget.session.user.hover(primaryValueEl());

      await waitFor(() => expect(tooltipsWithText(LONG_VALUE).length).toBeGreaterThan(0));
      expect(tooltipsWithText('Card hint')).toHaveLength(0);
    });

    test('[Statistics-BUG-006] elsewhere on the card, and over text that fits, only the component tooltip shows', async () => {
      widget.render({ properties: { primaryValue: binding(LONG_VALUE), tooltip: binding('Card hint') } });
      await waitFor(() => expect(primaryValueEl()).toBeInTheDocument());

      await widget.session.user.hover(screen.getByText('This months earnings'));

      await waitFor(() => expect(tooltipsWithText('Card hint').length).toBeGreaterThan(0));
      expect(tooltipsWithText(LONG_VALUE)).toHaveLength(0);
    });

    test('[Statistics-BUG-006] moving from cut-off text back to the card shows the component tooltip again', async () => {
      widget.render({ properties: { primaryValue: binding(LONG_VALUE), tooltip: binding('Card hint') } });
      await waitFor(() => expect(primaryValueEl()).toBeInTheDocument());

      await widget.session.user.hover(primaryValueEl());
      await waitFor(() => expect(tooltipsWithText(LONG_VALUE).length).toBeGreaterThan(0));
      await widget.session.user.hover(card());

      await waitFor(() => expect(tooltipsWithText('Card hint').length).toBeGreaterThan(0));
      await waitFor(() => expect(tooltipsWithText(LONG_VALUE)).toHaveLength(0));
    });

    const dynamicHeightOn = { dynamicHeight: binding('{{true}}') };

    test('[Statistics-BUG-008] with dynamic height on, labels and values wrap instead of ending in an ellipsis', async () => {
      // Break this catches: one-line ellipsis applied even when the card can grow to fit the text.
      widget.render({ properties: dynamicHeightOn, currentMode: 'view' });
      await waitFor(() => expect(primaryValueEl()).toBeInTheDocument());

      for (const el of [
        screen.getByText('This months earnings'),
        primaryValueEl(),
        secondaryValueEl(),
        screen.getByText('Last month'),
      ]) {
        expect(el).not.toHaveStyle({ whiteSpace: 'nowrap' });
        expect(el).not.toHaveStyle({ textOverflow: 'ellipsis' });
        expect(el).toHaveStyle({ wordBreak: 'break-all' });
      }
    });

    test('[Statistics-BUG-008] with dynamic height on, hovering long text shows the component tooltip, not a full-text tooltip', async () => {
      // Break this catches: wrapped text still treated as cut off, hiding the card tooltip behind a duplicate.
      widget.render({
        properties: { ...dynamicHeightOn, primaryValue: binding(LONG_VALUE), tooltip: binding('Card hint') },
        currentMode: 'view',
      });
      await waitFor(() => expect(primaryValueEl()).toBeInTheDocument());

      await widget.session.user.hover(primaryValueEl());

      await waitFor(() => expect(tooltipsWithText('Card hint').length).toBeGreaterThan(0));
      expect(tooltipsWithText(LONG_VALUE)).toHaveLength(0);
    });

    test('[Statistics-BUG-008] with dynamic height on, a horizontal secondary label moves to the next line when it does not fit', async () => {
      // Break this catches: the non-shrinking secondary value squeezes its wrapped label into a one-letter column.
      widget.render({ properties: dynamicHeightOn, currentMode: 'view' });
      await waitFor(() => expect(screen.getByText('Last month')).toBeInTheDocument());
      expect(screen.getByText('Last month').closest('div')).toHaveClass('tw-flex-wrap');

      widget.render({ properties: { dynamicHeight: binding('{{false}}') }, currentMode: 'view' });
      await waitFor(() => expect(screen.getByText('Last month').closest('div')).not.toHaveClass('tw-flex-wrap'));
    });

    test('[Statistics-BUG-008] in the editor, where the card cannot grow, dynamic height on keeps the ellipsis', async () => {
      // Break this catches: wrapping keyed on the toggle alone, clipping extra lines in the fixed-height editor card.
      widget.render({ properties: dynamicHeightOn, currentMode: 'edit' });
      await waitFor(() => expect(primaryValueEl()).toBeInTheDocument());

      expect(primaryValueEl()).toHaveStyle({ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' });
    });
  });
});

// The Inspector's Icon field offers its show/hide eye (IconField-EYE-001), which writes styles.iconVisibility.
describe('Statistics: icon visibility', () => {
  beforeEach(widget.setup);
  afterEach(widget.teardown);

  test('[Statistics-STY-005] with iconVisibility off, the icon does not render', async () => {
    widget.render({ styles: { iconVisibility: binding(false) } });

    await waitFor(() => expect(screen.getByText('682.3')).toBeInTheDocument());
    expect(card().querySelector('svg.tw-shrink-0')).toBeNull();
  });
});

// Theme border radius and box shadow (contract D-08; Button's D-03..D-06 transferred).
describe('Statistics: theme border radius and box shadow', () => {
  beforeEach(() => widget.setup());
  afterEach(() => widget.teardown());
  const radiusBox = () => document.querySelector('[data-cy="statistics1"]');
  const shadowBox = () => document.querySelector('[data-cy="statistics1"]');

  test('[Statistics-THEME-001] a newly dropped Statistics starts on the theme Large radius and no shadow, with the theme dropdowns', () => {
    // Break this catches: the config losing the new-drop defaults or the inspector's theme dropdowns.
    expect(statisticsConfig.definition.styles.borderRadiusStyle).toEqual({ value: 'large' });
    expect(statisticsConfig.definition.styles.boxShadowStyle).toEqual({ value: 'none' });
    expect(statisticsConfig.styles.borderRadius.themeTokens).toBe('borderRadius');
    expect(statisticsConfig.styles.boxShadow.themeTokens).toBe('shadows');
  });

  test('[Statistics-THEME-002] a Statistics saved before theme styles keeps its own radius and shadow after load', async () => {
    // Break this catches: the load merge stamping the new-drop defaults onto saved widgets.
    const saved = componentDefinition(
      'stats1',
      'stats1',
      'Statistics',
      {},
      {
        styles: { borderRadius: binding('{{10}}'), boxShadow: binding('5px 5px 0px 0px #00000040') },
        seedFromRegisteredDefinition: false,
      }
    );
    const { styles, generalStyles } = buildComponentMetaDefinition({ stats1: saved })['stats1'].component.definition;
    expect(styles).not.toHaveProperty('borderRadiusStyle');
    expect(styles).not.toHaveProperty('boxShadowStyle');
    expect(generalStyles ?? {}).not.toHaveProperty('boxShadowStyle');

    widget.render({
      styles: { ...generalStyles, ...styles, borderRadiusStyle: binding('custom'), boxShadowStyle: binding('custom') },
    });
    await waitFor(() => expect(radiusBox()).toBeTruthy());
    expect(getComputedStyle(radiusBox()).borderRadius).toBe('10px');
    expect(getComputedStyle(shadowBox()).boxShadow).toBe('5px 5px 0px 0px #00000040');
  });

  test('[Statistics-THEME-003] a theme item renders its variable with the saved value as fallback; custom renders the saved value', async () => {
    // Break this catches: the widget rendering its raw value whatever the theme style.
    widget.render({
      styles: {
        borderRadius: binding('{{6}}'),
        borderRadiusStyle: binding('medium'),
        boxShadow: binding('0px 0px 0px 0px #00000040'),
        boxShadowStyle: binding('b300'),
      },
    });
    await waitFor(() => expect(radiusBox()).toBeTruthy());
    expect(getComputedStyle(radiusBox()).borderRadius).toBe('var(--cc-border-radius-medium, 6px)');
    expect(getComputedStyle(shadowBox()).boxShadow).toBe('var(--cc-box-shadow-b300, 0px 0px 0px 0px #00000040)');

    widget.setComponentProperty('stats1', 'borderRadiusStyle', 'custom', 'styles');
    widget.setComponentProperty('stats1', 'borderRadius', '{{10}}', 'styles');
    await waitFor(() => expect(getComputedStyle(radiusBox()).borderRadius).toBe('10px'));
  });
});
