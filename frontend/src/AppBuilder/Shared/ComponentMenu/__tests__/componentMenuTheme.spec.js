/** @jest-environment node */
// Like panelSourceAudit, this guards theme wiring/style contracts that jsdom cannot compute.
import fs from 'fs';
import path from 'path';
import * as sass from 'sass';
import { parse } from 'postcss';

// Break this catches: a dark editor editing a light app renders a light context menu.
test('CONTEXT-09 the canvas menu uses the editor theme independently of the customer app theme', () => {
  const canvas = fs.readFileSync(path.join(__dirname, '../../../AppCanvas/AppCanvas.jsx'), 'utf8');
  const overlay = canvas.match(/<ComponentMenuOverlay\b[\s\S]*?>/)[0];
  expect(overlay).toMatch(/\bdarkMode=\{darkMode\}/);
  expect(overlay).not.toMatch(/\bdarkMode=\{isAppDarkMode\}/);
});

// Break this catches: native button text stays black while the menu surface turns dark.
test('CONTEXT-10 shared menu buttons explicitly use editor text and interaction tokens', () => {
  const css = parse(
    sass.compile(path.join(__dirname, '../componentContextMenu.scss'), { logger: sass.Logger.silent }).css
  );
  const declarations = (suffix) => {
    const values = {};
    css.walkRules((rule) => {
      if (rule.selector.endsWith(suffix))
        rule.walkDecls((declaration) => {
          values[declaration.prop] = declaration.value;
        });
    });
    return values;
  };
  expect(declarations('.list-item-popover-option:not(.tw-text-editor-text-danger)').color).toBe('var(--text-default)');
  expect(declarations('.list-item-popover-option:enabled:hover')['background-color']).toBe('var(--interactive-hover)');
  expect(declarations('.list-item-popover-option:disabled').color).toBe('var(--text-disabled)');
});

// Break this catches: the ellipsis keeps its legacy surface/shadow while the right-click menu uses the panel surface.
test('CONTEXT-11 both menu entry points share the same overlay surface through neutral wrappers', () => {
  const css = parse(
    sass.compile(path.join(__dirname, '../componentContextMenu.scss'), { logger: sass.Logger.silent }).css
  );
  const declarations = (selector) => {
    const values = {};
    css.walkRules(selector, (rule) =>
      rule.walkDecls((declaration) => {
        values[declaration.prop] = declaration.value;
      })
    );
    return values;
  };
  const surface = declarations('body.app-builder-chrome .inspector-header-actions-menu');
  expect(surface['background-color']).toBe('var(--background-surface-layer-01)');
  expect(surface['box-shadow']).toBe('var(--elevation-300-box-shadow)');
  expect(surface.border).toBe('1px solid var(--border-weak)');
  expect(
    declarations('body.app-builder-chrome .inspector-header-actions-menu .list-item-popover-body')['background-color']
  ).toBe('transparent');
});
