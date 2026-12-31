import {
  cancelRecording,
  hasInput,
  isRecording,
  isSettled,
  markInput,
  startRecording,
  stopRecording,
} from './recorder';

let armed = null;
const listeners = new Set();

// A nested preview cannot bubble input events to the document that owns the recording.
export function subscribeToInteraction(listener) {
  listeners.add(listener);
  listener(Boolean(armed));
  return () => listeners.delete(listener);
}

export function recordInput(type) {
  if (!armed || (type !== 'click' && type !== 'keydown')) return;
  if (!isRecording()) startRecording('interaction', armed);
  markInput(type);
}

// Both standalone Preview and the editor's Preview own their capture in the app document.
// Nothing is attached until a recording is armed or started.
export function createPreviewCapture() {
  const input = (event) => {
    if (!event.repeat && !event.target?.closest?.('[data-preview-control]')) recordInput(event.type);
  };
  const detach = () => {
    if (!armed) return;
    armed = null;
    listeners.forEach((listener) => listener(false));
    document.removeEventListener('click', input, true);
    document.removeEventListener('keydown', input, true);
  };
  const stop = (endedBy) => {
    detach();
    return stopRecording(endedBy);
  };
  const cancel = () => {
    detach();
    cancelRecording();
  };
  const start = (type, isCodeMode) => {
    detach();
    if (type === 'load') {
      startRecording('load', { isCodeMode, fromNavigation: true });
    } else {
      armed = { isCodeMode };
      listeners.forEach((listener) => listener(true));
      document.addEventListener('click', input, true);
      document.addEventListener('keydown', input, true);
    }
  };
  return { start, stop, cancel, isRecording, isSettled, hasInput };
}

// Direct handshake with the owning iframe only. Cross-origin embeds have no frameElement.
export function connectPreview(frame, isPreview) {
  if (!frame || !isPreview) return;
  const api = createPreviewCapture();
  frame.dispatchEvent(new CustomEvent('tooljet:profile', { detail: api }));
  return api.cancel;
}
