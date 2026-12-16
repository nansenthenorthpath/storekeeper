import { AnimatePresence, motion } from 'motion/react';
import { HTMLAttributes, ReactNode, useEffect, useState } from 'react';
import { materialize, springs } from './motion';

interface Props extends HTMLAttributes<HTMLDivElement> {
  strong?: boolean;
}

export function Glass({ className = '', strong, ...props }: Props) {
  return <div className={`glass${strong ? ' glass-strong' : ''} ${className}`} {...props} />;
}

interface PopoverProps {
  label: string;
  triggerClass: string;
  trigger: ReactNode;
  children: ReactNode;
}

export function Popover({ label, triggerClass, trigger, children }: PopoverProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [open]);

  return (
    <div className="menu" onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node) && setOpen(false)}>
      <button type="button" className={triggerClass} aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        {trigger}
      </button>
      <AnimatePresence>
        {open && (
          <>
            <div className="menu-dismiss" aria-hidden="true" onPointerDown={() => setOpen(false)} />
            <motion.div className="menu-anchor" {...materialize} transition={springs.snappy}>
              <Glass strong className="menu-panel">
                {children}
              </Glass>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
