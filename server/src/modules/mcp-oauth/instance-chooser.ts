// Server-rendered so the chooser also works on split frontend/API installations and subpaths.
const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function instanceChooser(issuer: string, request: string, csrf: string, client: string, error = '') {
  const action = escapeHtml(issuer + '/hosted/choose');
  const hidden =
    '<input type="hidden" name="request" value="' +
    escapeHtml(request) +
    '"><input type="hidden" name="csrf" value="' +
    escapeHtml(csrf) +
    '">';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Connect to ToolJet</title><style>
  *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f8fb;color:#172133;font:16px/1.5 system-ui,sans-serif}
  main{width:min(440px,calc(100% - 32px));padding:32px;border:1px solid #dce2eb;border-radius:14px;background:white}
  h1{font-size:26px;letter-spacing:-.035em;margin:20px 0 6px}p{color:#435168;overflow-wrap:anywhere;margin:0 0 22px}
  .brand{font-weight:750;color:#324fc7}form{margin:0}button,summary,input{font:inherit}button,summary{cursor:pointer;font-weight:600}
  button,input{width:100%;padding:10px 14px;border-radius:7px}button{border:0;background:#304bc8;color:white}summary{color:#304bc8;padding:16px 0 0}
  label{display:block;margin:16px 0 4px;font-weight:600}input{border:1px solid #929eae;margin:0 0 12px}p[role=alert]{color:#a52626;margin:8px 0}
  </style></head><body><main><span class="brand">ToolJet</span><h1>Connect to ToolJet</h1>
  <p>Choose where you sign in to connect <strong>${escapeHtml(client)}</strong>.</p>
  <form method="post" action="${action}">${hidden}<button name="destination" value="cloud">Continue with ToolJet Cloud</button></form>
  <details ${error ? 'open' : ''}><summary>Use self-hosted ToolJet</summary>
  <form method="post" action="${action}">${hidden}<label for="instance">Company ToolJet URL</label>
  <input id="instance" name="url" type="url" placeholder="https://tooljet.company.com" required maxlength="2048" autocomplete="url">
  ${error ? '<p role="alert">' + escapeHtml(error) + '</p>' : ''}
  <button name="destination" value="instance">Continue to sign in</button></form></details></main></body></html>`;
}

// A form-action policy also applies to HTTP redirects from a form POST in Chromium.
// End the POST on this origin, then navigate to the operator-configured installation.
export function continueToInstance(location: string) {
  const url = escapeHtml(location);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Continue to ToolJet</title>
    <meta http-equiv="refresh" content="0;url=${url}"></head><body><a href="${url}">Continue to ToolJet</a></body></html>`;
}
