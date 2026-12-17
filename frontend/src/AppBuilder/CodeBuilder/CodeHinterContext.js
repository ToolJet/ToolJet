import { createContext } from 'react';

export const CodeHinterContext = createContext(
  /** @type {{queryId?: string, parameters?: Record<string, unknown>}} */ ({})
);
