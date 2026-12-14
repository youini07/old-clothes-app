/* Lucian UX/UI Prompt #044 · #212 · #419 · #420 · #422 · #426 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/ */
import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Star } from 'lucide-react';

/* #212 스크롤 반응형 스마트 헤더 */
export const LucianSmartHeader: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => {
  const [isSolid, setIsSolid] = useState(false);
  const [isHidden, setIsHidden] = useState(false);
  const [progress, setProgress] = useState(0);
  const lastYRef = useRef(0);
  const accRef = useRef(0);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY || 0;
      const d = y - lastYRef.current;
      lastYRef.current = y;
      accRef.current = (d > 0) === (accRef.current > 0) ? accRef.current + d : d;

      setIsSolid(y > 20);
      if (y < 72) setIsHidden(false);
      else if (accRef.current > 18) setIsHidden(true);
      else if (accRef.current < -8) setIsHidden(false);

      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      setProgress(Math.min(100, Math.round((y / maxScroll) * 1000) / 10));
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header className={`ux u212-hd ${isSolid ? 'is-solid' : ''} ${isHidden ? 'is-hide' : ''} ${className}`}>
      {children}
      <span className="u212-pg" aria-hidden="true" style={{ width: `${progress}%`, opacity: isSolid ? 1 : 0 }} />
    </header>
  );
};

/* #419 단어 단위 상승 히어로 헤드라인 */
export const LucianHeroHeadline: React.FC<{
  lines: string[];
  accentWordCount?: number;
  className?: string;
}> = ({ lines, accentWordCount = 1, className = '' }) => {
  let wordCounter = 0;
  const totalWords = lines.reduce((sum, ln) => sum + ln.trim().split(/\s+/).length, 0);

  return (
    <h1 className={`ux ${className}`} aria-label={lines.join(' ')}>
      {lines.map((line, li) => {
        const words = line.trim().split(/\s+/);
        return (
          <span key={li} className="block" aria-hidden="true">
            {words.map((word, wi) => {
              const globalIdx = wordCounter++;
              const isGradientAccent = globalIdx >= totalWords - accentWordCount;
              return (
                <React.Fragment key={`${li}-${wi}`}>
                  <span className={`u419-w ${isGradientAccent ? 'gr' : ''}`}>
                    <span style={{ '--i': globalIdx } as React.CSSProperties}>{word}</span>
                  </span>
                  {wi < words.length - 1 ? ' ' : ''}
                </React.Fragment>
              );
            })}
          </span>
        );
      })}
    </h1>
  );
};

/* #426 숫자 통계 스트립 */
export const LucianStatsCounter: React.FC<{
  items: { value: number; suffix?: string; decimals?: number; label: string }[];
  className?: string;
}> = ({ items, className = '' }) => {
  const rootRef = useRef<HTMLUListElement>(null);
  const [ratio, setRatio] = useState(0);

  useEffect(() => {
    const rm = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (rm) {
      setRatio(1);
      return;
    }

    let rafId = 0;
    let started = false;

    const startAnimate = () => {
      if (started) return;
      started = true;
      const t0 = performance.now();
      const dur = 950;
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / dur);
        const eased = 1 - Math.pow(1 - k, 3);
        setRatio(eased);
        if (k < 1) rafId = requestAnimationFrame(step);
      };
      rafId = requestAnimationFrame(step);
    };

    if (typeof IntersectionObserver !== 'undefined' && rootRef.current) {
      const io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            io.disconnect();
            startAnimate();
          }
        },
        { threshold: 0.35 }
      );
      io.observe(rootRef.current);
      return () => {
        io.disconnect();
        if (rafId) cancelAnimationFrame(rafId);
      };
    }

    startAnimate();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <ul
      ref={rootRef}
      className={`ux u426-cd grid grid-cols-3 divide-x divide-slate-200/80 py-4 px-2 list-none m-0 ${className}`}
    >
      {items.map((item) => {
        const current = item.value * ratio;
        const formatted = item.decimals
          ? current.toFixed(item.decimals)
          : Math.round(current).toLocaleString('ko-KR');
        return (
          <li key={item.label} className="flex flex-col items-center text-center px-2">
            <span className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 ux-num">
              {formatted}
              {item.suffix && <span className="text-blue-600 ml-0.5">{item.suffix}</span>}
            </span>
            <span className="text-[11px] sm:text-xs font-bold text-slate-500 mt-1">{item.label}</span>
          </li>
        );
      })}
    </ul>
  );
};

/* #420 기능 타일 카드 */
export const LucianFeatureTile: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  accentClass?: string;
  className?: string;
}> = ({ icon, title, description, accentClass = 'bg-blue-50 text-blue-600', className = '' }) => (
  <div className={`ux u420-t ${className}`}>
    <span className={`w-10 h-10 rounded-xl grid place-items-center mb-3 ${accentClass}`} aria-hidden="true">
      {icon}
    </span>
    <b className="text-sm font-extrabold text-slate-900 tracking-tight">{title}</b>
    <small className="text-xs font-medium text-slate-500 mt-1 leading-relaxed">{description}</small>
  </div>
);

/* #422 후기 카드 더미 */
export const LucianReviewDeck: React.FC<{
  reviews: { id: string; text: string; authorName: string; region: string; stars: number }[];
  className?: string;
}> = ({ reviews, className = '' }) => {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || reviews.length <= 1) return;
    const rm = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (rm) return;
    const timer = setInterval(() => {
      setIndex((prev) => (prev + 1) % reviews.length);
    }, 3600);
    return () => clearInterval(timer);
  }, [paused, reviews.length]);

  if (reviews.length === 0) return null;

  const prev = () => setIndex((i) => (i - 1 + reviews.length) % reviews.length);
  const next = () => setIndex((i) => (i + 1) % reviews.length);

  return (
    <div
      className={`ux flex flex-col items-center gap-3 ${className}`}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
    >
      <div
        className="u422-st"
        tabIndex={0}
        role="region"
        aria-roledescription="carousel"
        aria-label="고객 후기 하이라이트"
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            next();
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            prev();
          }
        }}
      >
        {reviews.map((item, idx) => {
          const depth = (idx - index + reviews.length) % reviews.length;
          const visibleDepth = Math.min(depth, 3);
          const dy = visibleDepth * 10;
          const scale = depth === 0 ? 1 : depth === 1 ? 0.95 : depth === 2 ? 0.9 : 0.86;
          const opacity = depth <= 2 ? 1 : 0;

          return (
            <figure
              key={item.id}
              aria-hidden={depth !== 0}
              className="u422-cd m-0"
              style={{
                zIndex: 10 - visibleDepth,
                transform: `translateY(${dy}px) scale(${scale})`,
                opacity,
              }}
            >
              <div className="flex items-center gap-0.5 mb-2" aria-label={`별 ${item.stars}점`}>
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star
                    key={s}
                    size={13}
                    className={s <= item.stars ? 'fill-amber-400 text-amber-400' : 'fill-slate-200 text-slate-200'}
                  />
                ))}
              </div>
              <blockquote className="text-sm font-bold text-slate-800 leading-relaxed line-clamp-3 m-0">
                “{item.text}”
              </blockquote>
              <figcaption className="mt-auto pt-3 flex items-center justify-between text-xs text-slate-500 font-semibold">
                <span>{item.authorName} 고객님</span>
                <span className="text-blue-600">{item.region}</span>
              </figcaption>
            </figure>
          );
        })}
      </div>

      {reviews.length > 1 && (
        <div className="flex items-center gap-2 pt-2">
          <button
            type="button"
            onClick={prev}
            aria-label="이전 후기"
            className="w-8 h-8 rounded-full bg-white border border-slate-200 grid place-items-center text-slate-600 hover:bg-slate-50"
          >
            <ChevronLeft size={15} />
          </button>
          <span className="text-xs font-bold text-slate-500 ux-num">
            {index + 1} / {reviews.length}
          </span>
          <button
            type="button"
            onClick={next}
            aria-label="다음 후기"
            className="w-8 h-8 rounded-full bg-white border border-slate-200 grid place-items-center text-slate-600 hover:bg-slate-50"
          >
            <ChevronRight size={15} />
          </button>
        </div>
      )}
    </div>
  );
};

/* #044 부드러운 FAQ 아코디언 */
export const LucianFaqAccordion: React.FC<{
  items: { q: string; a: string }[];
  className?: string;
}> = ({ items, className = '' }) => {
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);

  return (
    <div className={`ux u044-wrap ${className}`}>
      {items.map((item, idx) => {
        const isOpen = openIdx === idx;
        return (
          <div key={item.q} className={`u044-it ${isOpen ? 'open' : ''}`}>
            <button
              ref={(el) => {
                btnRefs.current[idx] = el;
              }}
              type="button"
              className="u044-q"
              aria-expanded={isOpen}
              onClick={() => setOpenIdx(isOpen ? null : idx)}
              onKeyDown={(e) => {
                let target: number | null = null;
                if (e.key === 'ArrowDown') target = (idx + 1) % items.length;
                else if (e.key === 'ArrowUp') target = (idx - 1 + items.length) % items.length;
                else if (e.key === 'Home') target = 0;
                else if (e.key === 'End') target = items.length - 1;
                if (target !== null) {
                  e.preventDefault();
                  btnRefs.current[target]?.focus();
                }
              }}
            >
              <span className="u044-n">{String(idx + 1).padStart(2, '0')}</span>
              <span className="u044-t">{item.q}</span>
              <span className="u044-pm" aria-hidden="true" />
            </button>
            <div className="u044-body" role="region">
              <div>
                <div className="u044-a">
                  <p className="m-0">{item.a}</p>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
