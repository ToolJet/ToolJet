import React, { useState } from 'react';
import useStore from '@/AppBuilder/_stores/store';

type Button = {
  label: string;
  confirmation?: () => string | undefined;
  isRunning?: () => boolean;
  run: () => unknown;
};

type Props = {
  primary?: Button;
  secondary?: React.ReactNode;
  // Quiet links that sit on the card's last line, before Open in Inspector.
  tail?: React.ReactNode;
  inspectorPath?: string;
};

// The tinted mark that says what kind of thing a row, card or value is. The icons are drawn in styles.scss.
export function Mark({ kind, small }: { kind: string; small?: boolean }) {
  return (
    <span
      className={'codehinter-mark codehinter-mark-' + kind + (small ? ' codehinter-mark-small' : '')}
      aria-hidden="true"
    />
  );
}

export function PreviewButtons({ primary, secondary, tail, inspectorPath }: Props) {
  const [confirmation, setConfirmation] = useState<string>();
  const [running, setRunning] = useState(false);

  const run = async () => {
    if (!primary) return;
    setConfirmation(undefined);
    if (primary.confirmation || primary.isRunning) setRunning(true);
    try {
      await primary.run();
    } catch {
      // The query runner reports execution failures through its existing error UI.
    } finally {
      setRunning(false);
    }
  };

  const disabled = running || primary?.isRunning?.();
  const primaryClass = 'codehinter-button-primary';
  return (
    <>
      {(primary || secondary) && (
        <div className="codehinter-card-buttons">
          {primary &&
            (confirmation ? (
              <>
                <span>{confirmation}</span>
                <button type="button" className={primaryClass} disabled={disabled} onClick={run}>
                  Run
                </button>
                <button type="button" onClick={() => setConfirmation(undefined)}>
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                className={primaryClass}
                disabled={disabled}
                onClick={() => {
                  const message = primary.confirmation?.();
                  if (message) setConfirmation(message);
                  else void run();
                }}
              >
                {disabled ? 'Running…' : primary.label}
              </button>
            ))}
          {secondary}
        </div>
      )}
      {(tail || inspectorPath) && (
        <div className="codehinter-card-tail">
          {tail}
          {inspectorPath && (
            <button
              type="button"
              className="codehinter-inspector-link"
              onClick={() => useStore.getState().queryPanel.openRuntimeInspector(inspectorPath)}
            >
              Open in Inspector
            </button>
          )}
        </div>
      )}
    </>
  );
}
