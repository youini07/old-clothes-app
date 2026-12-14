/* Lucian UX/UI Prompt #016 · #261 · #446 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#016 */
import React, { useEffect, useId, useState } from 'react';
import { Star } from 'lucide-react';

const STAR_LABELS = ['선택 안 함', '별로예요', '아쉬워요', '괜찮아요', '좋아요', '최고예요'];
const STAR_PATH =
  'M26 4.5l6.4 13.2 14.4 2-10.5 10.1 2.6 14.3L26 37.3l-12.9 6.8 2.6-14.3L5.2 19.7l14.4-2z';

/* #016 별점 인터랙티브 입력 */
export const LucianStarInput: React.FC<{
  label: string;
  value: number;
  onChange: (score: number) => void;
}> = ({ label, value, onChange }) => {
  const [hoverValue, setHoverValue] = useState(0);
  const [popped, setPopped] = useState<number | null>(null);
  const gradId = useId();
  const displayValue = hoverValue || value;

  useEffect(() => {
    if (popped === null) return;
    const t = setTimeout(() => setPopped(null), 500);
    return () => clearTimeout(t);
  }, [popped]);

  return (
    <div className="ux flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-2xl bg-slate-50/90 border border-slate-200/80">
      <div>
        <div className="text-xs font-extrabold text-slate-800">{label}</div>
        <div className="text-[11px] font-semibold text-slate-500 mt-0.5 ux-num">
          {value > 0 ? `${value}.0점 · ${STAR_LABELS[value] || ''}` : '별점을 눌러 주세요'}
        </div>
      </div>

      <div
        className="u016-stars"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={5}
        aria-valuenow={value}
        onPointerLeave={() => setHoverValue(0)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault();
            onChange(Math.min(5, (value || 0) + 1));
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(Math.max(1, (value || 1) - 1));
          }
        }}
      >
        <svg width="0" height="0" className="absolute" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2=".6" y2="1">
              <stop offset="0" stopColor="#FDE047" />
              <stop offset=".6" stopColor="#F59E0B" />
              <stop offset="1" stopColor="#EA580C" />
            </linearGradient>
          </defs>
        </svg>
        {[1, 2, 3, 4, 5].map((starNum) => {
          const active = starNum <= displayValue;
          return (
            <button
              key={starNum}
              type="button"
              className={`u016-s ${popped === starNum ? 'is-pop' : ''}`}
              aria-label={`${starNum}점`}
              onPointerEnter={() => setHoverValue(starNum)}
              onClick={() => {
                onChange(starNum);
                setPopped(starNum);
              }}
            >
              <svg viewBox="0 0 52 52" className="w-full h-full">
                <path
                  d={STAR_PATH}
                  fill={active ? `url(#${gradId})` : '#E2E8F0'}
                  stroke={active ? '#D97706' : '#CBD5E1'}
                  strokeWidth={1}
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* #446 + #261 별점 요약 및 클릭 필터링 막대 */
export const LucianReviewSummary: React.FC<{
  average: number;
  totalCount: number;
  distribution: Record<number, number>; // key: 5,4,3,2,1
  selectedStar: number | null;
  onSelectStar?: (star: number | null) => void;
  className?: string;
}> = ({ average, totalCount, distribution, selectedStar, onSelectStar, className = '' }) => {
  const maxCount = Math.max(1, ...[5, 4, 3, 2, 1].map((s) => distribution[s] || 0));

  return (
    <div
      className={`ux rounded-2xl bg-white p-5 border border-slate-200/80 shadow-sm flex flex-col sm:flex-row sm:items-center gap-6 ${className}`}
    >
      <div className="sm:w-36 shrink-0">
        <div className="text-4xl font-black tracking-tight text-slate-900 ux-num">
          {average.toFixed(1)}
        </div>
        <div className="flex items-center gap-0.5 mt-1.5" aria-hidden="true">
          {[1, 2, 3, 4, 5].map((s) => (
            <Star
              key={s}
              size={15}
              className={s <= Math.round(average) ? 'fill-amber-400 text-amber-400' : 'fill-slate-200 text-slate-200'}
            />
          ))}
        </div>
        <p className="text-xs font-bold text-slate-500 mt-1.5 ux-num">
          실제 수거 후기 {totalCount.toLocaleString()}건
        </p>
      </div>

      <ul className="flex-1 grid gap-1.5 m-0 p-0 list-none" aria-label="별점별 분포 필터">
        {[5, 4, 3, 2, 1].map((star) => {
          const count = distribution[star] || 0;
          const ratioPct = totalCount > 0 ? Math.round((count / totalCount) * 100) : 0;
          const barScale = count / maxCount;
          const isSelected = selectedStar === star;
          const isDimmed = selectedStar !== null && !isSelected;

          return (
            <li key={star}>
              <button
                type="button"
                disabled={!onSelectStar}
                onClick={() => onSelectStar?.(isSelected ? null : star)}
                aria-pressed={isSelected}
                className={`w-full grid grid-cols-[36px_1fr_auto] items-center gap-2.5 min-h-6 py-0.5 px-2 rounded-lg text-xs transition-all ${
                  isSelected
                    ? 'bg-amber-50 font-extrabold text-amber-900 ring-1 ring-amber-200'
                    : isDimmed
                      ? 'opacity-45 hover:opacity-85 hover:bg-slate-50'
                      : 'hover:bg-slate-50'
                }`}
              >
                <span className="flex items-center gap-1 font-bold text-slate-700 ux-num whitespace-nowrap">
                  {star}점
                </span>
                <span className="u446-bar">
                  <i style={{ transform: `scaleX(${barScale})` }} />
                </span>
                <span className="text-right font-semibold text-slate-500 ux-num whitespace-nowrap min-w-[68px]">
                  {count}건 ({ratioPct}%)
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
