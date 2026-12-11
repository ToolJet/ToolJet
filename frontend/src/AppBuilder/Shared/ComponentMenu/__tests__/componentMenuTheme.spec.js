/** @jest-environment node */
// Like panelSourceAudit, this guards theme wiring/style contracts that jsdom cannot compute.
import fs from 'fs';
import path from 'path';

// Break this catches: a dark editor editing a light app renders a light context menu.
test('CONTEXT-09 the canvas menu uses the editor theme independently of the customer app theme', () => {
  const canvas = fs.readFileSync(path.join(__dirname, '../../../AppCanvas/AppCanvas.jsx'), 'utf8');
  const overlay = canvas.match(/<ComponentMenuOverlay\b[\s\S]*?>/)[0];
  expect(overlay).toMatch(/\bdarkMode=\{darkMode\}/);
  expect(overlay).not.toMatch(/\bdarkMode=\{isAppDarkMode\}/);
});
