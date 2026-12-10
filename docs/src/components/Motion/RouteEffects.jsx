import React from 'react';
import { useLocation } from '@docusaurus/router';
import { m, useScroll, useSpring } from 'motion/react';
import { ease } from './presets';
import { useScrollTimelines } from './index';

const reduceMotion = () =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Soft cross-fade of the page content on client-side navigation.
 * The first page load is never animated, so server-rendered content
 * (and SEO) is untouched. Hash changes on the same page are ignored.
 */
function usePageTransition() {
    const { pathname } = useLocation();
    const first = React.useRef(true);
    React.useEffect(() => {
        if (first.current) {
            first.current = false;
            return;
        }
        if (reduceMotion()) return;
        const el = document.querySelector('.main-wrapper main') || document.querySelector('.main-wrapper');
        if (!el || typeof el.animate !== 'function') return;
        el.animate(
            [
                { opacity: 0, transform: 'translateY(10px)' },
                { opacity: 1, transform: 'none' },
            ],
            { duration: 420, easing: `cubic-bezier(${ease.out.join(',')})` },
        );
    }, [pathname]);
}

/**
 * Thin reading-progress line under the navbar on long pages. Where the
 * browser supports scroll timelines it is pure CSS and runs off the main
 * thread (see .tj-progress); elsewhere Motion drives it.
 */
function ReadingProgress() {
    const css = useScrollTimelines();
    return css ? <div aria-hidden="true" className="tj-progress tj-progress--css" /> : <ProgressFallback />;
}

function ProgressFallback() {
    const { scrollYProgress } = useScroll();
    const scaleX = useSpring(scrollYProgress, { stiffness: 200, damping: 30, restDelta: 0.001 });
    return <m.div aria-hidden="true" className="tj-progress" style={{ scaleX }} />;
}

export default function RouteEffects() {
    usePageTransition();
    return <ReadingProgress />;
}
