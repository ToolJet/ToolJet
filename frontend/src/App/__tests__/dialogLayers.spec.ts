/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';

// Rocket dialogs open from side panels (drawer.scss). Their own layer is 50, below the panels, so the rule that lifts
// them has to load with the app: with a page or the App Builder it is missing wherever that code isn't loaded.

const STYLES = path.resolve(__dirname, '../../_styles');
const read = (file: string) => fs.readFileSync(path.join(STYLES, file), 'utf8');
const layers = (css: string) => [...css.matchAll(/z-index:\s*(\d+)/g)].map(([, layer]) => Number(layer));

const theme = read('theme.scss');
const loadedWithTheme = [...theme.matchAll(/^@import\s+['"](\.\/[^'"]+)['"]/gm)].map(([, file]) => read(file));
const rules = loadedWithTheme.flatMap((css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]);

test.each(['dialog-overlay', 'dialog-content', 'alert-dialog-overlay', 'alert-dialog-content'])(
  'should load a rule with the app that puts %s above the side panels',
  (slot) => {
    const lifted = rules
      .filter(([, selector]) => selector.includes(`[data-slot='${slot}']`))
      .flatMap(([, , body]) => layers(body));

    expect(Math.max(0, ...lifted)).toBeGreaterThan(Math.max(...layers(read('drawer.scss'))));
  }
);
