import type { CSSProperties } from 'react';

// The tables panel's slide and the strip's expand button share one motion, so they read as a single gesture: 300ms like
// the drawers, on the strong ease-out drawer curve instead of the weak built-in `ease`. Movement drops out under reduced
// motion. The curve is inline because Tailwind has no class for it that the build picks up.
export const PANEL_MOTION = 'tw-duration-300 motion-reduce:tw-transition-none';
export const PANEL_EASING: CSSProperties = { transitionTimingFunction: 'cubic-bezier(0.32, 0.72, 0, 1)' };
