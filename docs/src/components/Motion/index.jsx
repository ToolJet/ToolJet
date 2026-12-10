import React from 'react';
import { LazyMotion, MotionConfig, m } from 'motion/react';
import { fadeUp } from './presets';
import './motion.css';
import './reveal.css';

export * from './presets';
export { m };

const loadFeatures = () => import('./features').then((mod) => mod.default);

/**
 * Loads Motion's features once (used for the hover glide and the live
 * console) and respects the reader's "reduce motion" setting.
 */
export function MotionProvider({ children }) {
    return (
        <LazyMotion features={loadFeatures} strict>
            <MotionConfig reducedMotion="user">
                {children}
            </MotionConfig>
        </LazyMotion>
    );
}

/* ------------------------------------------------------------------ */
/* Scroll reveals                                                      */
/* ------------------------------------------------------------------ */

// One IntersectionObserver for the whole page. When an element with
// data-rv scrolls into view it gets data-in, and CSS (reveal.css) plays its
// animation. No React state changes and no per-element animation objects.
let observer = null;
const pending = new Set();
let frame = 0;

function getObserver() {
    if (!observer) {
        observer = new IntersectionObserver(
            (entries) => {
                for (const e of entries) {
                    if (e.isIntersecting) {
                        e.target.setAttribute('data-in', '');
                        observer.unobserve(e.target);
                    }
                }
            },
            // Start just before the element enters, so it is already settling as it appears.
            { rootMargin: '0px 0px 80px 0px' },
        );
    }
    return observer;
}

// Registered elements are handled together once per frame: read every
// position first, then write, so there is a single layout pass.
function flush() {
    frame = 0;
    const els = [...pending];
    pending.clear();
    const fold = window.innerHeight + 80;
    const rects = els.map((el) => el.getBoundingClientRect());
    els.forEach((el, i) => {
        // Already on screen when it mounts: show it as is, no animation.
        // A zero-size box sits in a section that hasn't rendered yet
        // (content-visibility), so it is off screen.
        const r = rects[i];
        if (r.height > 0 && r.top < fold && r.bottom > 0) {
            el.removeAttribute('data-rv');
        } else {
            // Only now is it hidden: without JavaScript, data-rv stays "" and
            // everything is visible.
            el.setAttribute('data-rv', 'wait');
            getObserver().observe(el);
        }
    });
}

function useReveal() {
    const current = React.useRef(null);
    return React.useCallback((el) => {
        if (current.current && observer) observer.unobserve(current.current);
        current.current = el;
        if (!el) return;
        if (typeof IntersectionObserver === 'undefined') {
            el.removeAttribute('data-rv');
            return;
        }
        pending.add(el);
        if (!frame) frame = requestAnimationFrame(flush);
    }, []);
}

const secs = (n) => `${n}s`;

/** Fades and lifts itself in the first time it scrolls into view. */
export const Reveal = React.forwardRef(function Reveal(
    { as: Tag = 'div', variants = fadeUp, className = '', delay = 0, style, children, ...rest },
    _ref,
) {
    const ref = useReveal();
    return (
        <Tag
            ref={ref}
            data-rv=""
            className={`${variants} ${className}`}
            style={delay ? { ...style, '--rv-delay': secs(delay) } : style}
            {...rest}
        >
            {children}
        </Tag>
    );
});

/** A container whose direct children with a reveal class play one after another. */
export function Stagger({ as: Tag = 'div', gap = 0.04, delay = 0, className = '', style, children, ...rest }) {
    const ref = useReveal();
    return (
        <Tag
            ref={ref}
            data-rv=""
            className={className}
            style={{ ...style, '--rv-gap': secs(Math.min(gap, 0.05)), '--rv-delay': secs(Math.min(delay, 0.08)) }}
            {...rest}
        >
            {children}
        </Tag>
    );
}

export function StaggerItem({ as: Tag = 'div', variants = fadeUp, className = '', children, ...rest }) {
    return <Tag className={`${variants} ${className}`} {...rest}>{children}</Tag>;
}

/**
 * Pointer-tracking spotlight. Sets --mx / --my on the element so CSS
 * can paint a soft glow that follows the cursor (see .tj-spot).
 * Updates at most once per frame, however fast the pointer events come.
 */
export function useSpotlight() {
    return React.useCallback((event) => {
        const el = event.currentTarget;
        el.__tjPoint = [event.clientX, event.clientY];
        if (el.__tjFrame) return;
        el.__tjFrame = requestAnimationFrame(() => {
            el.__tjFrame = 0;
            const [x, y] = el.__tjPoint;
            const r = el.getBoundingClientRect();
            el.style.setProperty('--mx', `${x - r.left}px`);
            el.style.setProperty('--my', `${y - r.top}px`);
        });
    }, []);
}

/**
 * Whether the browser can run scroll-linked CSS animations on the
 * compositor (animation-timeline). Starts true so the server render and
 * first client render match, then settles on the real answer.
 */
export function useScrollTimelines() {
    const [supported, setSupported] = React.useState(true);
    React.useEffect(() => {
        setSupported(typeof CSS !== 'undefined' && CSS.supports('animation-timeline: view()'));
    }, []);
    return supported;
}
