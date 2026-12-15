import { useEffect, useId, useRef, useState } from 'react';

/**
 * A small menu: a trigger button and a panel. Closes on an outside click, on Escape and when an item inside is
 * clicked. `panelClassName` places the panel (below the trigger by default).
 */
export function Dropdown({ trigger, triggerLabel, triggerClassName = '', panelClassName = '', className = '', align = 'start', children }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const button = useRef(null);
  const id = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!root.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div
      ref={root}
      className={`relative ${className}`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={triggerLabel}
        onClick={() => setOpen((o) => !o)}
        className={triggerClassName}
      >
        {trigger}
      </button>
      <div
        id={id}
        hidden={!open}
        onClick={(e) => {
          if (e.target.closest('a,button')) setOpen(false);
        }}
        className={`absolute top-full z-50 mt-2 min-w-64 rounded-xl bg-surface p-1.5 shadow-pop border border-line ${align === 'end' ? 'right-0' : 'left-0'} ${panelClassName}`}
      >
        {children}
      </div>
    </div>
  );
}

export default Dropdown;
