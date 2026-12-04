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

export const fadeUp = {
    hidden: { opacity: 0, y: distance.md },
    show: { opacity: 1, y: 0, transition: spring.soft },
};

export const fadeIn = {
    hidden: { opacity: 0 },
    show: { opacity: 1, transition: { duration: duration.slow, ease: ease.out } },
};

export const scaleIn = {
    hidden: { opacity: 0, scale: 0.96, y: distance.sm },
    show: { opacity: 1, scale: 1, y: 0, transition: spring.soft },
};

export const stagger = (gap = 0.08, delay = 0) => ({
    hidden: {},
    show: { transition: { staggerChildren: gap, delayChildren: delay } },
});

// Trigger reveals slightly before an element is fully on screen, once.
export const viewport = { once: true, amount: 0.2, margin: '0px 0px -8% 0px' };
