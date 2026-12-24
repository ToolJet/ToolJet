import { useSyncExternalStore } from 'react';

// Two months side by side are about 500px wide.
const TOO_NARROW_FOR_TWO_MONTHS = '(max-width: 515px)';

const subscribe = (onChange) => {
  const media = window.matchMedia(TOO_NARROW_FOR_TWO_MONTHS);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
};
const getSnapshot = () => !window.matchMedia(TOO_NARROW_FOR_TWO_MONTHS).matches;

export const useFitsTwoMonths = () => useSyncExternalStore(subscribe, getSnapshot);
