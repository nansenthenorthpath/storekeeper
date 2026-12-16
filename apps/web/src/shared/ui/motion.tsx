import { motion } from 'motion/react';

export const springs = {
  snappy: { type: 'spring', stiffness: 520, damping: 40, mass: 0.9 },
  soft: { type: 'spring', stiffness: 320, damping: 34, mass: 1 },
  gentle: { type: 'spring', stiffness: 170, damping: 26, mass: 1 },
} as const;
export const fades = {
  quick: { duration: 0.12, ease: [0.2, 0.8, 0.2, 1] },
  base: { duration: 0.2, ease: [0.2, 0.8, 0.2, 1] },
} as const;
export const materialize = {
  initial: { opacity: 0, scale: 0.96, filter: 'blur(6px)' },
  animate: { opacity: 1, scale: 1, filter: 'blur(0px)', transitionEnd: { filter: 'none' } },
  exit: { opacity: 0, scale: 0.97, filter: 'blur(4px)', transition: fades.quick },
};

export function Thumb({ id }: { id: string }) {
  return <motion.span className="thumb" layoutId={id} transition={springs.snappy} aria-hidden="true" />;
}
