import { fetchEventSource as defaultFetchEventSource } from '@microsoft/fetch-event-source';
import { authHeader, handleResponse } from '@/_helpers';

const MAX_BACKOFF_MS = 30000;
// The backoff starts over only once a stream proved healthy: a messages frame, or this long open. An open frame
// alone does not count: a source can open and then fail at once (e.g. a topic the user may not read).
const STABLE_OPEN_MS = 30000;

class StreamHttpError extends Error {
  constructor(status, body) {
    super(body?.message || `HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One live query stream: POST + text/event-stream, read with fetch-event-source. The library's own retry is
 * turned off (onerror rethrows). This loop decides: reconnect with backoff on network loss and on
 * end max_duration / server_shutdown, a retryable error frame or a 5xx. Stop on a 4xx, a non-retryable
 * error frame, end source_closed, end max_duration with stopOnMaxDuration (status 'ended'), or close().
 * Each reconnect sends resumeFrom so the server fills the gap.
 *
 * `reconnectBody`, when given, replaces `body` once the server has accepted a connection: the editor sends the
 * authored options (which the server saves) only then, so a reconnect cannot overwrite later edits.
 */
export function openQueryStream({
  url,
  body,
  reconnectBody,
  stopOnMaxDuration = false,
  offsets,
  onStatus,
  onOpen,
  onMessages,
  onError,
  headers,
  fetchEventSource = defaultFetchEventSource,
  sleep = defaultSleep,
  now = Date.now,
}) {
  let closed = false;
  let current = null;
  let attempt = 0;
  let accepted = false; // the server answered a connect with 200

  const connectOnce = async () => {
    let outcome = { retry: true };
    let openedAt = null;
    const controller = new AbortController();
    current = controller;
    const resumeFrom = offsets && Object.keys(offsets).length ? { ...offsets } : undefined;
    const payload = accepted && reconnectBody ? reconnectBody : body;
    try {
      await fetchEventSource(url, {
        method: 'POST',
        // Read per connect: an embed token or workspace can change while a stream stays open.
        headers: { ...(headers ?? authHeader()), 'Content-Type': 'application/json' },
        body: JSON.stringify(resumeFrom ? { ...payload, resumeFrom } : payload),
        credentials: 'include',
        signal: controller.signal,
        openWhenHidden: true,
        onopen: async (response) => {
          if (!response.ok) {
            // A 401 gets the same session-expiry handling as a query run; handleResponse always rejects here.
            const data =
              response.status === 401
                ? await handleResponse(response).catch((rejection) => rejection?.data)
                : await response.json().catch(() => ({}));
            throw new StreamHttpError(response.status, data);
          }
          accepted = true;
        },
        onmessage: (event) => {
          if (closed || !event.data) return;
          let data;
          try {
            data = JSON.parse(event.data);
          } catch {
            return;
          }
          if (event.event === 'open') {
            openedAt = now();
            onStatus('open');
            onOpen(data);
          } else if (event.event === 'messages') {
            attempt = 0;
            for (const m of data.messages || []) {
              if (offsets && typeof m?.partition === 'number' && typeof m?.offset === 'number')
                offsets[m.partition] = m.offset;
            }
            onMessages(data.messages || [], data.dropped || 0);
          } else if (event.event === 'error') {
            outcome = data.retryable ? { retry: true } : { stop: true, error: data };
          } else if (event.event === 'end') {
            if (data.reason === 'source_closed') outcome = { stop: true };
            else if (data.reason === 'max_duration' && stopOnMaxDuration) outcome = { stop: true, status: 'ended' };
            else outcome = { retry: true };
          }
        },
        onerror: (err) => {
          throw err; // no library retries
        },
      });
    } catch (err) {
      if (openedAt !== null && now() - openedAt >= STABLE_OPEN_MS) attempt = 0;
      if (closed) return { stop: true, silent: true };
      // 4xx is final; a 5xx (e.g. a load balancer mid-deploy) reconnects like a network error.
      if (err instanceof StreamHttpError && err.status >= 400 && err.status < 500) {
        const { code, limit } = err.body || {};
        return { stop: true, error: { status: err.status, code, limit, message: err.message } };
      }
      // A stop already read from a frame still counts if the connection then breaks.
      return outcome;
    }
    if (openedAt !== null && now() - openedAt >= STABLE_OPEN_MS) attempt = 0;
    return closed ? { stop: true, silent: true } : outcome;
  };

  const loop = async () => {
    onStatus('connecting');
    for (;;) {
      const outcome = await connectOnce();
      if (outcome.silent || closed) return;
      if (outcome.stop) {
        if (outcome.error) {
          onStatus('error');
          onError(outcome.error);
        } else {
          onStatus(outcome.status ?? 'closed');
        }
        return;
      }
      onStatus('reconnecting');
      await sleep(Math.min(MAX_BACKOFF_MS, 1000 * 2 ** attempt));
      attempt++;
      if (closed) return;
    }
  };

  loop();

  return {
    close() {
      closed = true;
      current?.abort();
    },
  };
}
