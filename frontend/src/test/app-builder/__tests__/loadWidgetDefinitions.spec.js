const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

// The loader uses Node's native ESM import, which Jest's module system does not run, so each
// case loads the definitions in a plain Node process, the way the CLI does.
function loadKeys(files, paths) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'widget-definitions-'));
  try {
    for (const [file, source] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), source);
    }
    const script = `
      const { importDefinitions } = require(${JSON.stringify(require.resolve('../loadWidgetDefinitions'))});
      const { surfaceKeys } = require(${JSON.stringify(require.resolve('../widgetTestGate'))});
      importDefinitions(${JSON.stringify(root)}, ${JSON.stringify(paths)}).then((loaded) => {
        const out = {};
        for (const [file, configs] of loaded) {
          out[file] = configs && configs.map((config) => ({ component: config.component, keys: surfaceKeys(config) }));
        }
        process.stdout.write(JSON.stringify(out));
      });
    `;
    return JSON.parse(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const WIDGETS = 'packages/widget-definitions/src/widgets';

describe('loadWidgetDefinitions', () => {
  test('reads keys from a section written on one line', () => {
    const tabs = `${WIDGETS}/tabs.js`;
    const loaded = loadKeys(
      {
        [tabs]: `export const tabsConfig = {
  name: 'Tabs',
  component: 'Tabs',
  events: { onTabSwitch: { displayName: 'On tab switch' }, onTabClose: { displayName: 'On tab close' } },
};
`,
      },
      [tabs]
    );

    expect(loaded[tabs]).toEqual([{ component: 'Tabs', keys: ['events.onTabSwitch', 'events.onTabClose'] }]);
  });

  test('reads keys added through a spread from a shared helper', () => {
    const button = `${WIDGETS}/button.js`;
    const loaded = loadKeys(
      {
        'packages/widget-definitions/src/shared.js': 'export const iconProps = { icon: {}, iconAlign: {} };\n',
        [button]: `import { iconProps } from '../shared.js';
export const buttonConfig = { component: 'Button', properties: { text: {}, ...iconProps } };
export const BUTTON_TYPES = ['primary'];
`,
      },
      [button]
    );

    expect(loaded[button]).toEqual([
      { component: 'Button', keys: ['properties.text', 'properties.icon', 'properties.iconAlign'] },
    ]);
  });

  test('returns null for a definition that does not exist on that side', () => {
    const missing = `${WIDGETS}/missing.js`;

    expect(loadKeys({}, [missing])).toEqual({ [missing]: null });
  });
});
