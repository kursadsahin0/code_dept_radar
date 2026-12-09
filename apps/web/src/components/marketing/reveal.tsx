'use client';

import { motion } from 'motion/react';
import type { ReactNode } from 'react';

type RevealProps = {
  children: ReactNode;
  /** Stagger offset in seconds. */
  delay?: number | undefined;
  className?: string | undefined;
};

/**
 * Fades and lifts content in once when it scrolls into view.
 * Below-the-fold only — never wrap the hero/LCP element. Reduced motion is handled globally by
 * MotionConfig (reducedMotion="user"), which drops the transform and keeps the fade instant.
 */
export function Reveal({ children, delay = 0, className }: RevealProps) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px 0px -10% 0px' }}
      transition={{ duration: 0.5, delay, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}
