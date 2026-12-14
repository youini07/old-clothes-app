/* Lucian UX/UI Prompt #039 · #416 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#039 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface LucianTabOption<T extends string = string> {
  id: T;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

interface LucianSlidingTabsProps<T extends string = string> {
  items: LucianTabOption<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  variant?: 'pill' | 'segmented';
  className?: string;
}

export function LucianSlidingTabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel = '탭 메뉴',
  variant = 'pill',
  className = '',
}: LucianSlidingTabsProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [pillStyle, setPillStyle] = useState<{ left: number; width: number }>({ left: 5, width: 80 });
  const [segStyle, setSegStyle] = useState<{ left: number; right: number; dir: number }>({
    left: 4,
    right: 4,
    dir: 1,
  });
  const prevIdxRef = useRef<number>(0);

  const measure = useCallback(() => {
    const activeIdx = Math.max(
      0,
      items.findIndex((item) => item.id === value)
    );
    const btn = btnRefs.current[activeIdx];
    const container = containerRef.current;
    if (!btn || !container) return;

    const dir = activeIdx >= prevIdxRef.current ? 1 : -1;
    prevIdxRef.current = activeIdx;

    if (variant === 'pill') {
      setPillStyle({ left: btn.offsetLeft, width: btn.offsetWidth });
    } else {
      const right = Math.max(4, container.clientWidth - btn.offsetLeft - btn.offsetWidth);
      setSegStyle({ left: btn.offsetLeft, right, dir });
    }
  }, [items, value, variant]);

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    const handleResize = () => measure();
    window.addEventListener('resize', handleResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      ro = new ResizeObserver(() => measure());
      ro.observe(containerRef.current);
    }
    return () => {
      window.removeEventListener('resize', handleResize);
      ro?.disconnect();
    };
  }, [measure]);

  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let targetIdx: number | null = null;
    if (e.key === 'ArrowRight') targetIdx = (idx + 1) % items.length;
    else if (e.key === 'ArrowLeft') targetIdx = (idx - 1 + items.length) % items.length;
    else if (e.key === 'Home') targetIdx = 0;
    else if (e.key === 'End') targetIdx = items.length - 1;

    if (targetIdx !== null && items[targetIdx]) {
      e.preventDefault();
      onChange(items[targetIdx].id);
      btnRefs.current[targetIdx]?.focus();
    }
  };

  if (variant === 'segmented') {
    return (
      <div
        ref={containerRef}
        className={`ux u416-tl ${className}`}
        role="tablist"
        aria-label={ariaLabel}
      >
        <span
          className="u416-th"
          aria-hidden="true"
          style={
            {
              '--l': `${segStyle.left}px`,
              '--r': `${segStyle.right}px`,
              '--tl': segStyle.dir > 0 ? '.55s' : '.34s',
              '--tr': segStyle.dir > 0 ? '.34s' : '.55s',
            } as React.CSSProperties
          }
        />
        {items.map((item, idx) => {
          const selected = item.id === value;
          return (
            <button
              key={item.id}
              ref={(el) => {
                btnRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              className="u416-tab"
              onClick={() => onChange(item.id)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
            >
              {item.icon}
              <span>{item.label}</span>
              {typeof item.count === 'number' && (
                <span className="u039-tab-count ux-num">{item.count}</span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`ux u039-tabs ${className}`}
      role="tablist"
      aria-label={ariaLabel}
    >
      <span
        className="u039-pill"
        aria-hidden="true"
        style={
          {
            '--x': `${pillStyle.left}px`,
            '--w': `${pillStyle.width}px`,
          } as React.CSSProperties
        }
      />
      {items.map((item, idx) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            className="u039-tab"
            onClick={() => onChange(item.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
          >
            {item.icon}
            <span>{item.label}</span>
            {typeof item.count === 'number' && (
              <span className="u039-tab-count ux-num">{item.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
