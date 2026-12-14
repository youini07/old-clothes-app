/* Lucian UX/UI Prompt #025 · #433 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/ */
import React, { useId, useLayoutEffect, useRef, useState } from 'react';

/* #025 테두리로 떠오르는 라벨 입력 */
export interface LucianFloatingFieldProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label: string;
  error?: string;
  valid?: boolean;
  rightSlot?: React.ReactNode;
}

export const LucianFloatingField: React.FC<LucianFloatingFieldProps> = ({
  label,
  error,
  valid,
  rightSlot,
  value,
  onFocus,
  onBlur,
  className = '',
  id,
  ...rest
}) => {
  const autoId = useId();
  const fieldId = id || autoId;
  const labelRef = useRef<HTMLLabelElement>(null);
  const [focused, setFocused] = useState(false);
  const [gapPx, setGapPx] = useState(0);

  const hasValue = value !== undefined && value !== null && String(value).length > 0;
  const isUp = focused || hasValue || rest.type === 'date';

  useLayoutEffect(() => {
    if (!isUp) {
      setGapPx(0);
      return;
    }
    const width = labelRef.current?.offsetWidth || 0;
    setGapPx(Math.ceil(width * 0.8 + 4));
  }, [isUp, label]);

  return (
    <div className={`ux u025-f ${isUp ? 'is-up' : ''} ${focused ? 'is-focus' : ''} ${error ? 'is-bad' : valid ? 'is-ok' : ''} ${className}`}>
      <div className="u025-box">
        <input
          {...rest}
          id={fieldId}
          value={value}
          className="u025-in"
          aria-invalid={Boolean(error)}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
        />
        <span className="u025-line" aria-hidden="true" style={{ '--gap': `${gapPx}px` } as React.CSSProperties}>
          <i className="l" />
          <i className="g" />
          <i className="r" />
        </span>
        <label ref={labelRef} htmlFor={fieldId} className="u025-lab">
          {label}
        </label>
        {rightSlot && (
          <div className="absolute right-2.5 top-1/2 -translate-y-1/2 z-10">{rightSlot}</div>
        )}
      </div>
      {error && <p className="mt-1.5 text-xs font-bold text-rose-600 px-1">{error}</p>}
    </div>
  );
};

/* #433 토글 스위치 */
export const LucianSwitch: React.FC<{
  id?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  className?: string;
}> = ({ id, checked, onChange, label, className = '' }) => (
  <label className={`ux u433-row ${className}`}>
    {label && <span className="text-sm font-semibold text-slate-700">{label}</span>}
    <input
      id={id}
      className="u433-in"
      type="checkbox"
      role="switch"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
    />
    <span className="u433-sw" aria-hidden="true" />
  </label>
);
