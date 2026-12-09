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
export const distance = { sm: 8, md: 20, lg: 36 };

// Reveals animate `transform` and `opacity` only. Motion hands those to the
// browser (Web Animations API), so they run on the compositor and keep
// moving even while the main thread is busy. The shorthand x / y / scale
// values would run in JavaScript on every frame instead.
const reduce =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const shift = (t) => (reduce ? 'none' : t);

export const fadeUp = {
    hidden: { opacity: 0, transform: shift(`translateY(${distance.md}px)`) },
    show: { opacity: 1, transform: 'translateY(0px)', transition: spring.soft },
};

export const fadeIn = {
    hidden: { opacity: 0 },
    show: { opacity: 1, transition: { duration: duration.slow, ease: ease.out } },
};

export const scaleIn = {
    hidden: { opacity: 0, transform: shift(`translateY(${distance.sm}px) scale(0.96)`) },
    show: { opacity: 1, transform: 'translateY(0px) scale(1)', transition: spring.soft },
};

// Draws a connector line from its left edge.
export const drawX = {
    hidden: { transform: shift('scaleX(0)') },
    show: { transform: 'scaleX(1)', transition: { duration: 0.9, ease: ease.out } },
};

export const stagger = (gap = 0.08, delay = 0) => ({
    hidden: {},
    show: { transition: { staggerChildren: gap, delayChildren: delay } },
});

// Trigger reveals slightly before an element is fully on screen, once.
export const viewport = { once: true, amount: 0.2, margin: '0px 0px -8% 0px' };
