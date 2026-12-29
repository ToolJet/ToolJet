import config from 'config';
import { authHeader, handleResponse } from '@/_helpers';

/**
 * Comment threads pinned to an app being built, and their comments (EE; CE answers 501).
 * Create a thread with `{ anchor, comment }`: anchor `{ anchorType, componentId, anchors, anchorIndex, offsetX,
 * offsetY, pageCoRelationId, pageId (a canvas anchor: the page's uuid, so the server can mint its co_relation_id), route }`, comment `{ body, mentions }`.
 */
export const commentsService = {
  listThreads,
  createThread,
  getThread,
  updateThreadStatus,
  updateThreadAnchor,
  deleteThread,
  createComment,
  updateComment,
  deleteComment,
  people,
};

const request = (method, path, body) =>
  fetch(`${config.apiUrl}${path}`, {
    method,
    headers: authHeader(),
    credentials: 'include',
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).then(handleResponse);

/** `q` searches the text of every comment of a thread, replies included (on the server). */
function listThreads(appId, { status, q } = {}) {
  const query = new URLSearchParams({ ...(status && { status }), ...(q && { q }) }).toString();
  return request('GET', `/apps/${appId}/comment-threads${query ? `?${query}` : ''}`);
}

function createThread(appId, anchor, comment) {
  return request('POST', `/apps/${appId}/comment-threads`, { anchor, comment });
}

function getThread(threadId) {
  return request('GET', `/comment-threads/${threadId}`);
}

function updateThreadStatus(threadId, status) {
  return request('PATCH', `/comment-threads/${threadId}/status`, { status });
}

function updateThreadAnchor(threadId, anchor) {
  return request('PATCH', `/comment-threads/${threadId}/anchor`, anchor);
}

function deleteThread(threadId) {
  return request('DELETE', `/comment-threads/${threadId}`);
}

function createComment(threadId, comment) {
  return request('POST', `/comment-threads/${threadId}/comments`, comment);
}

function updateComment(commentId, comment) {
  return request('PATCH', `/comments/${commentId}`, comment);
}

function deleteComment(commentId) {
  return request('DELETE', `/comments/${commentId}`);
}

/** Workspace members the caller can mention in a comment on this app, matching `q`: `{ people: [{ id, name, email }] }`. */
function people(appId, q = '') {
  return request('GET', `/apps/${appId}/comment-people${q ? `?q=${encodeURIComponent(q)}` : ''}`);
}
