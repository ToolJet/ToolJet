// frontend/src/AppBuilder/_utils/queryStreamClient.js
import { fetchEventSource as defaultFetchEventSource } from '@microsoft/fetch-event-source';
import { authHeader, handleResponse } from '@/_helpers';

const MAX_BACKOFF_MS = 30000;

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
 * error frame, end source_closed, or close(). Each reconnect sends resumeFrom so the server fills the gap.
 */
export function openQueryStream({
  url,
  body,
  offsets,
  onStatus,
  onOpen,
  onMessages,
  onError,
  headers,
  fetchEventSource = defaultFetchEventSource,
  sleep = defaultSleep,
}) {
  let closed = false;
  let current = null;
  let attempt = 0;

  const connectOnce = async () => {
    let outcome = { retry: true };
    const controller = new AbortController();
    current = controller;
    const resumeFrom = offsets && Object.keys(offsets).length ? { ...offsets } : undefined;
    try {
      await fetchEventSource(url, {
        method: 'POST',
        // Read per connect: an embed token or workspace can change while a stream stays open.
        headers: { ...(headers ?? authHeader()), 'Content-Type': 'application/json' },
        body: JSON.stringify(resumeFrom ? { ...body, resumeFrom } : body),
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
            attempt = 0;
            onStatus('open');
            onOpen(data);
          } else if (event.event === 'messages') {
            for (const m of data.messages || []) {
              if (offsets && typeof m?.partition === 'number' && typeof m?.offset === 'number')
                offsets[m.partition] = m.offset;
            }
            onMessages(data.messages || [], data.dropped || 0);
          } else if (event.event === 'error') {
            outcome = data.retryable ? { retry: true } : { stop: true, error: data };
          } else if (event.event === 'end') {
            outcome = data.reason === 'source_closed' ? { stop: true } : { retry: true };
          }
        },
        onerror: (err) => {
          throw err; // no library retries
        },
      });
    } catch (err) {
      if (closed) return { stop: true, silent: true };
      // 4xx is final; a 5xx (e.g. a load balancer mid-deploy) reconnects like a network error.
      if (err instanceof StreamHttpError && err.status >= 400 && err.status < 500) {
        const { code, limit } = err.body || {};
        return { stop: true, error: { status: err.status, code, limit, message: err.message } };
      }
      // A stop already read from a frame still counts if the connection then breaks.
      return outcome;
    }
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
          onStatus('closed');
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
