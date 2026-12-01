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

  test('every widget folder and file under Widgets/ names a definition, directly or through an alias', () => {
    const repo = path.resolve(__dirname, '../../../../..');
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'widget-names-'));
    try {
      fs.cpSync(
        path.join(repo, 'packages/widget-definitions/src'),
        path.join(scratch, 'packages/widget-definitions/src'),
        {
          recursive: true,
        }
      );
      const script = `
        const fs = require('fs');
        const { importDefinitions } = require(${JSON.stringify(require.resolve('../loadWidgetDefinitions'))});
        const { runtimeWidgetNames, normalizeWidgetName } = require(${JSON.stringify(require.resolve('../widgetTestGate'))});
        const dir = 'packages/widget-definitions/src/widgets';
        const files = fs.readdirSync(${JSON.stringify(scratch)} + '/' + dir).map((file) => dir + '/' + file);
        importDefinitions(${JSON.stringify(scratch)}, files).then((loaded) => {
          const known = new Set();
          for (const [file, configs] of loaded) {
            known.add(normalizeWidgetName(file.split('/').pop().split('.')[0]));
            for (const { component } of configs) known.add(normalizeWidgetName(component));
          }
          const entries = fs.readdirSync(${JSON.stringify(path.join(repo, 'frontend/src/AppBuilder/Widgets'))})
            .filter((entry) => /^[A-Z]/.test(entry) && entry !== 'BaseComponents' && /^[^.]+(\\.[jt]sx?)?$/.test(entry))
            .map((entry) => entry.split('.')[0]);
          const unnamed = entries.filter((entry) => !runtimeWidgetNames(entry).some((name) => known.has(normalizeWidgetName(name))));
          process.stdout.write(JSON.stringify(unnamed));
        });
      `;
      const unnamed = JSON.parse(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }));

      // Anything listed here needs an entry in RUNTIME_WIDGET_ALIASES (widgetTestGate.js).
      expect(unnamed).toEqual([]);
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true });
    }
  });

  test('returns null for a definition that does not exist on that side', () => {
    const missing = `${WIDGETS}/missing.js`;

    expect(loadKeys({}, [missing])).toEqual({ [missing]: null });
  });
});
