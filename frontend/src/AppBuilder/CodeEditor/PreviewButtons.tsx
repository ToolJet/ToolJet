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
  inspectorPath?: string;
};

export function PreviewButtons({ primary, secondary, inspectorPath }: Props) {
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
  if (!primary && !secondary && !inspectorPath) return null;
  return (
    <div className="codehinter-card-buttons">
      {primary &&
        (confirmation ? (
          <>
            <span>{confirmation}</span>
            <button type="button" disabled={disabled} onClick={run}>
              Run
            </button>
            <button type="button" onClick={() => setConfirmation(undefined)}>
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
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
  );
}
