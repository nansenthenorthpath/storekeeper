import type { Blocker } from 'react-router-dom';
import { text } from '../i18n/text';
import { motion } from 'motion/react';
import { useEffect, useId, useRef } from 'react';
import { Glass } from './Glass';
import { materialize, springs } from './motion';

interface Props {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog(props: Props) {
  return props.open ? <Modal {...props} /> : null;
}

function Modal({ title, message, confirmLabel, cancelLabel, destructive, onConfirm, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    const element = dialog.current!;
    const opener = document.activeElement as HTMLElement | null;
    if (!element.open) element.showModal();
    cancel.current?.focus();
    return () => {
      if (element.open) element.close();
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-message`}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <motion.div initial={materialize.initial} animate={materialize.animate} transition={springs.soft}>
        <Glass strong className="dialog-body">
          <h2 id={`${id}-title`}>{title}</h2>
          <p id={`${id}-message`}>{message}</p>
          <div className="dialog-actions">
            <button ref={cancel} type="button" className="btn" onClick={onCancel}>
              {cancelLabel}
            </button>
            <button type="button" className={`btn ${destructive ? 'btn-destructive' : 'btn-primary'}`} onClick={onConfirm}>
              {confirmLabel}
            </button>
          </div>
        </Glass>
      </motion.div>
    </dialog>
  );
}

export function LeaveDialog({ blocker }: { blocker: Blocker }) {
  const t = text.confirm;
  return (
    <ConfirmDialog
      open={blocker.state === 'blocked'}
      title={t.leaveTitle}
      message={t.leaveMessage}
      confirmLabel={t.leaveConfirm}
      cancelLabel={t.stay}
      destructive
      onConfirm={() => blocker.proceed?.()}
      onCancel={() => blocker.reset?.()}
    />
  );
}
