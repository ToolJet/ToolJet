// Shared animation presets for the docs site. Use these instead of
// one-off timing values so every motion on the site feels related.

export const ease = {
    // Apple-style "ease out quint": quick start, long soft landing.
    out: [0.22, 1, 0.36, 1],
    inOut: [0.65, 0, 0.35, 1],
};

export const spring = {
    // Entrances and reveals: settles without visible overshoot.
    soft: { type: 'spring', stiffness: 140, damping: 22, mass: 0.9 },
    // Hover, press and small UI feedback.
    snappy: { type: 'spring', stiffness: 420, damping: 32, mass: 0.6 },
    // Shared-layout highlights that glide between items.
    glide: { type: 'spring', stiffness: 380, damping: 34 },
};

export const duration = { fast: 0.18, base: 0.32, slow: 0.6 };

// How far content travels when it fades in.
export const distance = { sm: 6, md: 12, lg: 24 };

// Reveal styles. Each is a CSS class (see reveal.css): the animation runs
// in the browser's compositor, and JavaScript only flips one attribute
// when the element scrolls into view. That keeps reveals smooth on slow
// phones and laptops, where per-element JavaScript animation stutters.
export const fadeUp = 'tj-rv-up';
export const fadeIn = 'tj-rv-fade';
export const scaleIn = 'tj-rv-scale';
export const slideIn = 'tj-rv-left';
// Draws a connector line from its left edge.
export const drawX = 'tj-rv-draw';
