// A dropdown in the app's own style (in place of the system's <select>, which
// Android shows as its own dialog).
import { type ReactNode } from 'react';
import { Icon, Popover, usePopover } from './common';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

export function Select<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = '—',
  footer,
  className = '',
  disabled,
}: {
  value: T | undefined;
  options: SelectOption<T>[];
  onChange: (v: T) => void;
  ariaLabel?: string;
  placeholder?: string;
  /** An extra row under the options (e.g. "show all"); it keeps the menu open. */
  footer?: { label: string; onClick: () => void };
  className?: string;
  disabled?: boolean;
}) {
  const pop = usePopover();
  const current = options.find((o) => o.value === value);
  return (
    <>
      <button
        type="button"
        className={`input select-btn ${className}`}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={!!pop.anchor}
        disabled={disabled}
        onClick={pop.open}
      >
        {current?.icon && <span className="select-icon">{current.icon}</span>}
        <span className="select-label">{current?.label ?? placeholder}</span>
        <Icon name="down" size={14} />
      </button>
      {pop.anchor && (
        // No history entry of its own (backClose off): a dropdown opens and closes in quick
        // succession inside another panel, and back closes that panel, dropdown included.
        <Popover anchor={pop.anchor} onClose={pop.close} width={Math.max(200, pop.anchor.w ?? 0)} backClose={false}>
          <div className="menu" role="listbox" aria-label={ariaLabel}>
            {options.map((o) => (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={o.value === value}
                className={`menu-item ${o.value === value ? 'active' : ''}`}
                onClick={() => {
                  pop.close();
                  onChange(o.value);
                }}
              >
                {o.icon && <span className="menu-emoji">{o.icon}</span>}
                <span className="grow">{o.label}</span>
                {o.value === value && <Icon name="check" />}
              </button>
            ))}
            {footer && (
              <>
                <div className="menu-sep" />
                <button type="button" className="menu-item muted" onClick={footer.onClick}>
                  <span className="grow">{footer.label}</span>
                </button>
              </>
            )}
          </div>
        </Popover>
      )}
    </>
  );
}
