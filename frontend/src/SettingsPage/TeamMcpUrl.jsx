import React, { useRef, useState } from 'react';
import './TeamMcpUrl.scss';

export default function TeamMcpUrl({ teamUrl, className, description }) {
  const [copied, setCopied] = useState(false);
  const input = useRef(null);
  return (
    <div className={className}>
      <label htmlFor="mcp-team-url" className="form-label">
        Team MCP URL
      </label>
      {description && <p className="color-slate11 mb-2">{description}</p>}
      <div className="team-mcp-url-controls">
        <input
          ref={input}
          id="mcp-team-url"
          className="form-control"
          value={teamUrl}
          readOnly
          onFocus={(event) => event.target.select()}
        />
        <button
          type="button"
          className="btn btn-light"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(teamUrl);
              setCopied(true);
            } catch {
              input.current?.focus();
              input.current?.select();
            }
          }}
        >
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
    </div>
  );
}
