import { randomBytes } from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { Confirmation } from './service';

/**
 * Cuts the confirm window off from the page that opened it. `same-origin` would not: every ToolJet page sends it
 * (helmet), and two same-origin pages with that same policy stay connected. App code on ToolJet's own address (the
 * editor, a member's app) that opened the window could then read the password as it is typed or change the action
 * shown. `noopener-allow-popups` cuts even a same-origin opener off. A browser that doesn't know it treats it as no
 * policy, which still cuts off any ToolJet page, since those send `same-origin`.
 */
export const CONFIRM_WINDOW_OPENER_POLICY = 'noopener-allow-popups';

function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** A field name as people read it: `firstName` and `first_name` become "First name", `id` becomes "ID". */
export function fieldLabel(name: string): string {
  const words = String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((word) => (word === 'id' ? 'ID' : word));
  const text = words.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** For a `<script>` block: JSON that can't close the tag. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

/**
 * Headers for the confirm window. The opening page can't reach into it (CONFIRM_WINDOW_OPENER_POLICY), nothing can
 * frame it, and it runs only its own script.
 */
export function confirmPageHeaders(nonce: string): Record<string, string> {
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    Pragma: 'no-cache',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': CONFIRM_WINDOW_OPENER_POLICY,
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': [
      "default-src 'none'",
      `script-src 'nonce-${nonce}'`,
      `style-src 'nonce-${nonce}'`,
      "connect-src 'self'",
      "form-action 'none'",
      "frame-ancestors 'none'",
      "base-uri 'none'",
    ].join('; '),
  };
}

export function newNonce(): string {
  return randomBytes(16).toString('base64');
}

function decodedPath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/**
 * Express middleware: the confirm window's opener policy on every response under its path, error pages included.
 * Otherwise app code could open one of those, keep its handle and draw a fake password form under a link that looks
 * like the confirm window's. `apiPrefix` is the API's path, e.g. `/api`. Register after helmet, whose policy it
 * replaces there.
 */
export function confirmWindowOpenerPolicy(apiPrefix: string) {
  const prefix = `${apiPrefix.replace(/\/+$/, '')}/action-confirmations/`.toLowerCase();
  return (req: Request, res: Response, next: NextFunction) => {
    const path = decodedPath(req.path)
      .replace(/\/{2,}/g, '/')
      .toLowerCase();
    if (path.startsWith(prefix)) res.setHeader('Cross-Origin-Opener-Policy', CONFIRM_WINDOW_OPENER_POLICY);
    next();
  };
}

const STYLE = `
  :root { color-scheme: light dark; --fg: #11181c; --muted: #687076; --line: #dfe3e6; --bg: #fff; --card: #f8f9fa;
    --accent: #3e63dd; --danger: #e5484d; }
  @media (prefers-color-scheme: dark) { :root { --fg: #ecedee; --muted: #9ba1a6; --line: #313538; --bg: #151718;
    --card: #1d2022; --accent: #6e8bf6; --danger: #ff6369; } }
  * { box-sizing: border-box; }
  body { margin: 0; font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: var(--fg);
    background: var(--bg); }
  main { max-width: 440px; margin: 0 auto; padding: 28px 24px; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  .muted { color: var(--muted); }
  .action { margin: 20px 0; padding: 14px 16px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); }
  .action strong { display: block; font-size: 15px; margin-bottom: 8px; }
  dl { margin: 0; display: grid; grid-template-columns: max-content 1fr; gap: 4px 12px; font-size: 13px; }
  dt { color: var(--muted); }
  dd { margin: 0; word-break: break-word; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  label { display: block; font-weight: 600; margin: 16px 0 6px; }
  input { width: 100%; padding: 8px 10px; font: inherit; color: inherit; background: var(--bg);
    border: 1px solid var(--line); border-radius: 6px; }
  input:focus { outline: 2px solid var(--accent); outline-offset: -1px; }
  .buttons { display: flex; gap: 8px; margin-top: 16px; }
  button { padding: 8px 14px; font: inherit; font-weight: 600; border-radius: 6px; cursor: pointer;
    border: 1px solid var(--line); background: var(--bg); color: inherit; }
  button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  button:disabled { opacity: .6; cursor: default; }
  .error { color: var(--danger); margin-top: 10px; min-height: 1.5em; }
  .warning { font-size: 13px; margin-top: 20px; }
`;

const SCRIPT = `
  const { approveUrl, pageKey } = JSON.parse(document.getElementById('confirmation').textContent);
  const form = document.getElementById('form');
  const error = document.getElementById('error');
  const submit = document.getElementById('submit');
  const done = (text) => {
    document.getElementById('content').innerHTML = '';
    const p = document.createElement('p');
    p.textContent = text;
    document.getElementById('content').appendChild(p);
  };
  document.getElementById('cancel').addEventListener('click', () => {
    done('Cancelled. You can close this window.');
    window.close();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    error.textContent = '';
    try {
      const response = await fetch(approveUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'omit',
        body: JSON.stringify({ password: document.getElementById('password').value, pageKey }),
      });
      if (response.ok) {
        done('Confirmed. ToolJet will finish the action. You can close this window.');
        setTimeout(() => window.close(), 800);
        return;
      }
      const { message } = await response.json().catch(() => ({}));
      error.textContent = message || 'Could not confirm. Try again.';
      if (response.status === 410) done(message || 'This confirmation has ended. Start the action again.');
    } catch {
      error.textContent = 'Could not reach ToolJet. Try again.';
    } finally {
      submit.disabled = false;
    }
  });
`;

export function renderConfirmPage(input: {
  nonce: string;
  confirmation: Confirmation;
  pageKey: string;
  approveUrl: string;
}): string {
  const { nonce, confirmation, pageKey, approveUrl } = input;
  const { summary } = confirmation;
  const details = summary.details
    .map((d) => `<dt>${escapeHtml(fieldLabel(d.name))}</dt><dd>${escapeHtml(d.value)}</dd>`)
    .join('');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Confirm: ${escapeHtml(summary.action)}</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<main>
  <h1>Confirm this action</h1>
  <p class="muted">Signed in as ${escapeHtml(confirmation.email)}</p>
  <div id="content">
    <div class="action">
      <strong>${escapeHtml(summary.action)}</strong>
      <dl>
        ${details}
      </dl>
    </div>
    <form id="form">
      <label for="password">Your password</label>
      <input id="password" type="password" autocomplete="current-password" required autofocus>
      <div id="error" class="error" role="alert"></div>
      <div class="buttons">
        <button id="submit" class="primary" type="submit">Confirm</button>
        <button id="cancel" type="button">Cancel</button>
      </div>
    </form>
    <p class="warning muted">Only confirm if you just did this yourself. If you didn't, an app you opened may be
    trying to act as you: cancel, and tell your workspace admin.</p>
  </div>
</main>
<script type="application/json" id="confirmation">${scriptJson({ approveUrl, pageKey })}</script>
<script nonce="${nonce}">${SCRIPT}</script>
</body>
</html>`;
}

export function renderMessagePage(nonce: string, title: string, text: string): string {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title><style nonce="${nonce}">${STYLE}</style></head>
<body><main><h1>${escapeHtml(title)}</h1><p class="muted">${escapeHtml(text)}</p></main></body></html>`;
}
