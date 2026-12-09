import React from 'react';
import { LazyMotion, MotionConfig, m } from 'motion/react';
import { fadeUp, stagger, viewport } from './presets';
import './motion.css';

export * from './presets';
export { m };

const loadFeatures = () => import('./features').then((mod) => mod.default);

/**
 * Loads Motion's features once and respects the reader's
 * "reduce motion" setting: transforms are dropped, fades are kept.
 */
export function MotionProvider({ children }) {
    return (
        <LazyMotion features={loadFeatures} strict>
            <MotionConfig reducedMotion="user">
                {/* Without JavaScript, nothing is ever revealed, so show it all. */}
                <noscript>
                    <style>{'.tj-reveal{opacity:1!important;transform:none!important}'}</style>
                </noscript>
                {children}
            </MotionConfig>
        </LazyMotion>
    );
}

/** Fades and lifts its content in the first time it scrolls into view. */
export function Reveal({ as = 'div', variants = fadeUp, className = '', delay = 0, children, ...rest }) {
    const Tag = m[as];
    const v = delay
        ? { ...variants, show: { ...variants.show, transition: { ...variants.show.transition, delay } } }
        : variants;
    return (
        <Tag
            className={`tj-reveal ${className}`}
            initial="hidden"
            whileInView="show"
            viewport={viewport}
            variants={v}
            {...rest}
        >
            {children}
        </Tag>
    );
}

/** A container whose StaggerItem children reveal one after another. */
export function Stagger({ as = 'div', gap = 0.08, delay = 0, className = '', children, ...rest }) {
    const Tag = m[as];
    return (
        <Tag
            className={className}
            initial="hidden"
            whileInView="show"
            viewport={viewport}
            variants={stagger(gap, delay)}
            {...rest}
        >
            {children}
        </Tag>
    );
}

export function StaggerItem({ as = 'div', variants = fadeUp, className = '', children, ...rest }) {
    const Tag = m[as];
    return (
        <Tag className={`tj-reveal ${className}`} variants={variants} {...rest}>
            {children}
        </Tag>
    );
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
