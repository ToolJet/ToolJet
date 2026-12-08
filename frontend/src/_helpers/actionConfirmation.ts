/**
 * Password confirmation for admin and credential actions (server: src/modules/action-confirmations).
 *
 * The server holds back such an action with 428 and a confirmation id. This wraps `window.fetch` once, for every
 * caller: on that 428 it asks the user to review the action in ToolJet's confirm window, waits until they confirm
 * there, and sends the same request again with the id. The caller just gets the final response. If the user cancels,
 * the caller gets the 428.
 *
 * The confirm window shuts out the page that opened it, so this page learns the result by asking the server.
 */
import config from 'config';

export const CONFIRMATION_HEADER = 'tj-action-confirmation';
const CONFIRMATION_REQUIRED = 'action_confirmation_required';
const POLL_INTERVAL_MS = 1000;
const GIVE_UP_AFTER_MS = 5 * 60 * 1000;

type ConfirmationStatus = 'pending' | 'approved' | 'used' | 'expired';

let realFetch: typeof window.fetch | undefined;

/** One dialog at a time: actions that arrive while one is open wait their turn. */
let queue: Promise<unknown> = Promise.resolve();

function apiUrl(path: string): string {
  return `${String(config.apiUrl).replace(/\/$/, '')}${path}`;
}

async function readConfirmationId(response: Response): Promise<string | undefined> {
  if (response.status !== 428) return undefined;
  try {
    const body = await response.clone().json();
    return body?.reason === CONFIRMATION_REQUIRED && typeof body.confirmationId === 'string'
      ? body.confirmationId
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The headers that say which login and workspace asked, copied from the held-back request. Imports nothing: this
 * module loads before the app's services.
 */
const SESSION_HEADERS = ['tj-workspace-id', 'tj_auth_token'];

function sessionHeaders(from: Headers): Headers {
  const headers = new Headers();
  for (const name of SESSION_HEADERS) {
    const value = from.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

async function fetchStatus(id: string, headers: Headers): Promise<ConfirmationStatus | undefined> {
  try {
    const response = await (realFetch ?? window.fetch)(apiUrl(`/action-confirmations/${id}`), {
      method: 'GET',
      headers,
      credentials: 'include',
    });
    if (!response.ok) return undefined;
    return (await response.json())?.status;
  } catch {
    return undefined;
  }
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  style: Partial<CSSStyleDeclaration>,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  Object.assign(node.style, style);
  if (text !== undefined) node.textContent = text;
  return node;
}

const buttonStyle: Partial<CSSStyleDeclaration> = {
  padding: '6px 14px',
  borderRadius: '6px',
  font: 'inherit',
  fontWeight: '500',
  cursor: 'pointer',
  border: '1px solid var(--slate7, #d7dbdf)',
  background: 'var(--base, #fff)',
  color: 'var(--slate12, #11181c)',
};

/**
 * Shows the dialog and resolves true once the user confirmed in the confirm window, false if they cancelled or it
 * ended. The popup opens from the button click, so browsers don't block it.
 */
export function confirmAction(id: string, headers: Headers = new Headers()): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = element('div', {
      position: 'fixed',
      inset: '0',
      zIndex: '2147483646',
      background: 'rgba(0, 0, 0, 0.4)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    });
    overlay.setAttribute('data-cy', 'action-confirmation-dialog');
    const dialog = element('div', {
      width: '400px',
      maxWidth: 'calc(100vw - 32px)',
      padding: '20px 24px',
      borderRadius: '8px',
      background: 'var(--base, #fff)',
      color: 'var(--slate12, #11181c)',
      boxShadow: '0 12px 32px rgba(0, 0, 0, 0.2)',
      font: '14px/1.5 var(--font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif)',
    });
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const title = element(
      'div',
      { fontSize: '16px', fontWeight: '600', marginBottom: '6px' },
      'Confirm with your password'
    );
    const text = element(
      'p',
      { margin: '0 0 16px', color: 'var(--slate11, #687076)' },
      'This action changes access or credentials. Review it and enter your password in the ToolJet window.'
    );
    const buttons = element('div', { display: 'flex', gap: '8px', justifyContent: 'flex-end' });
    const cancel = element('button', buttonStyle, 'Cancel');
    const review = element(
      'button',
      { ...buttonStyle, background: 'var(--indigo9, #3e63dd)', borderColor: 'var(--indigo9, #3e63dd)', color: '#fff' },
      'Review and confirm'
    );
    cancel.type = review.type = 'button';
    review.setAttribute('data-cy', 'action-confirmation-review');
    cancel.setAttribute('data-cy', 'action-confirmation-cancel');
    buttons.append(cancel, review);
    dialog.append(title, text, buttons);
    overlay.append(dialog);
    document.body.append(overlay);
    review.focus();

    let timer: ReturnType<typeof setTimeout> | undefined;
    const startedAt = Date.now();
    const finish = (approved: boolean) => {
      if (timer) clearTimeout(timer);
      overlay.remove();
      resolve(approved);
    };

    const poll = async () => {
      const status = await fetchStatus(id, headers);
      if (!overlay.isConnected) return;
      if (status === 'approved') return finish(true);
      if (status === 'expired' || status === 'used' || Date.now() - startedAt > GIVE_UP_AFTER_MS) return finish(false);
      timer = setTimeout(poll, POLL_INTERVAL_MS);
    };

    cancel.addEventListener('click', () => finish(false));
    review.addEventListener('click', () => {
      const popup = window.open(
        apiUrl(`/action-confirmations/${id}/page`),
        `tj-confirm-${id}`,
        'popup,width=480,height=640'
      );
      if (!popup) {
        text.textContent = 'Your browser blocked the ToolJet window. Allow popups for this site, then try again.';
        return;
      }
      text.textContent = 'Waiting for you to confirm in the ToolJet window…';
      review.textContent = 'Open the window again';
      if (!timer) poll();
    });
  });
}

function withConfirmationHeader(headers: HeadersInit | undefined, id: string): Headers {
  const next = new Headers(headers ?? {});
  next.set(CONFIRMATION_HEADER, id);
  return next;
}

/** Installs the fetch wrapper. Safe to call more than once. */
export function installActionConfirmation(): void {
  if (realFetch || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  const original = window.fetch.bind(window);
  realFetch = original;

  window.fetch = async function fetchWithConfirmation(input: RequestInfo | URL, init?: RequestInit) {
    // A Request's body can be read once; keep a copy to send again.
    const retry = input instanceof Request ? input.clone() : undefined;
    const response = await original(input, init);
    const id = await readConfirmationId(response);
    if (!id) return response;

    const asked = sessionHeaders(retry ? retry.headers : new Headers(init?.headers ?? {}));
    const turn = queue.then(
      () => confirmAction(id, asked),
      () => confirmAction(id, asked)
    );
    queue = turn;
    if (!(await turn)) return response;

    if (retry) return original(new Request(retry, { headers: withConfirmationHeader(retry.headers, id) }));
    return original(input, { ...init, headers: withConfirmationHeader(init?.headers, id) });
  };
}
