/**
 * Regression: copying or duplicating a widget saved before theme styles gave the copy the theme's Large radius.
 * pasteComponents() merges the widget's default config into the copy, which brought the new-drop-only
 * borderRadiusStyle / boxShadowStyle defaults that loading keeps off saved widgets.
 */
import { http, HttpResponse } from 'msw';
import config from 'config';
import '@/test/setupMsw';
import { server } from '@/test/msw/server';
import useStore from '@/AppBuilder/_stores/store';
import { componentTypeDefinitionMap } from '@/AppBuilder/WidgetManager';
import { pasteComponents } from '@/AppBuilder/AppCanvas/copyPasteWidgetsUtils';
import { seedApp } from '@/test/app-builder';
import { deepClone } from '@/_helpers/utilities/utils.helpers';

const state = () => useStore.getState();
const layouts = { desktop: { top: 0, left: 0, width: 8, height: 40 } };

const pasteCopyOf = async (component, { isCloning = false } = {}) => {
  seedApp({ button1: { id: 'button1', name: 'button1', component, layouts } });
  await pasteComponents(undefined, {
    newComponents: [{ component, layouts, parent: undefined, id: 'button1', events: [] }],
    isCut: false,
    isCloning,
    pageId: 'page-1',
  });
  return Object.values(state().getCurrentPageComponents()).find((c) => c.id !== 'button1').component.definition.styles;
};

describe('a copy keeps the source widget radius and shadow', () => {
  beforeEach(() => {
    server.use(
      http.put(`${config.apiUrl}/v2/apps/:appId/versions/:versionId/components/batch`, () => HttpResponse.json({}))
    );
  });

  // A Button saved before theme styles: its own radius, no borderRadiusStyle / boxShadowStyle.
  const savedBeforeThemeStyles = () => {
    const button = deepClone(componentTypeDefinitionMap.Button);
    button.name = 'button1';
    delete button.definition.styles.borderRadiusStyle;
    delete button.definition.styles.boxShadowStyle;
    button.definition.styles.borderRadius = { value: '{{14}}' };
    return button;
  };

  test.each([
    ['copy and paste', false],
    ['duplicate', true],
  ])('%s of a widget saved before theme styles adds no theme radius or shadow', async (_name, isCloning) => {
    const styles = await pasteCopyOf(savedBeforeThemeStyles(), { isCloning });

    expect(styles.borderRadius).toEqual({ value: '{{14}}' });
    expect(styles.borderRadiusStyle).toBeUndefined();
    expect(styles.boxShadowStyle).toBeUndefined();
  });

  test('a copy of a widget with theme styles keeps them', async () => {
    const button = deepClone(componentTypeDefinitionMap.Button);
    button.name = 'button1';
    button.definition.styles.borderRadiusStyle = { value: 'small' };
    button.definition.styles.boxShadowStyle = { value: '300' };

    const styles = await pasteCopyOf(button);

    expect(styles.borderRadiusStyle).toEqual({ value: 'small' });
    expect(styles.boxShadowStyle).toEqual({ value: '300' });
  });
});
