import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { MoreIcon } from './icons/Icons';
import './MoreMenu.css';

type Props = {
  /** The button's accessible name, e.g. "פעולות לטיול קוסמוי". */
  label: string;
  className?: string;
  /** The panel's content (e.g. the delete button with its own confirmation). */
  children: ReactNode;
};

/**
 * A round "⋯" button that opens a small panel under it. Focus moves into the panel;
 * Escape or a click outside closes it and focus returns to the button.
 */
export function MoreMenu({ label, className = '', children }: Props) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    rootRef.current
      ?.querySelector<HTMLElement>('.more-menu-panel button:not(:disabled), .more-menu-panel a')
      ?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  return (
    <div
      ref={rootRef}
      className={`more-menu ${className}`}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          buttonRef.current?.focus();
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="more-menu-button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        <MoreIcon size={18} />
      </button>
      {open && (
        <div id={panelId} className="more-menu-panel" role="group" aria-label={label}>
          {children}
        </div>
      )}
    </div>
  );
}
