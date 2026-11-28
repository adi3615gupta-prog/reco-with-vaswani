// Blur-to-clear entrance for suite and module cards (same idea as the catalog's blur-fade entry), built on framer-motion.
export const cardReveal = (index: number) => ({
    initial: { opacity: 0, y: 12, filter: 'blur(6px)' },
    animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
    transition: { delay: index * 0.06, duration: 0.45, ease: [0.2, 0.7, 0.2, 1] as const },
});
