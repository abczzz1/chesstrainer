import React, { useEffect, useId, useRef } from 'react';

export function Modal(props: {
  open: boolean;
  title: string;
  children: React.ReactNode;
  actions?: React.ReactNode;
  onClose?: () => void;
}) {
  const { open, title, children, actions, onClose } = props;
  const modalRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const getFocusableElements = (container: HTMLElement): HTMLElement[] => {
    const selectors = [
      'button:not([disabled])',
      '[href]',
      'input:not([disabled])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])',
    ].join(',');
    return Array.from(container.querySelectorAll<HTMLElement>(selectors));
  };

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const modalEl = modalRef.current;
    if (modalEl) {
      const focusables = getFocusableElements(modalEl);
      const preferred = modalEl.querySelector<HTMLElement>('[data-modal-initial-focus="true"], input:not([disabled]), textarea:not([disabled]), select:not([disabled])');
      (preferred || focusables[0] || modalEl).focus();
    }

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onCloseRef.current?.();
      if (ev.key !== 'Tab') return;
      const container = modalRef.current;
      if (!container) return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        ev.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (ev.shiftKey) {
        if (active === first || !container.contains(active)) {
          ev.preventDefault();
          last.focus();
        }
        return;
      }

      if (active === last || !container.contains(active)) {
        ev.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="app-modal-backdrop" onMouseDown={(ev) => {
      if (ev.target === ev.currentTarget) onClose?.();
    }}>
      <div
        ref={modalRef}
        className="app-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
      >
        <div className="app-modal-header">
          <h3 id={titleId} className="app-modal-title">{title}</h3>
          {onClose && (
            <button type="button" className="app-modal-close" onClick={onClose} aria-label="Cerrar">
              ×
            </button>
          )}
        </div>
        <div id={bodyId} className="app-modal-body">{children}</div>
        {actions && <div className="app-modal-actions">{actions}</div>}
      </div>
    </div>
  );
}
