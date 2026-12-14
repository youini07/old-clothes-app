/* Lucian UX/UI Prompt #008 · #438 · #439 · #440 · #449 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/ */
import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/* #008 복사 버튼 체크 전환 */
export const LucianCopyButton: React.FC<{
  text: string;
  label?: string;
  copiedLabel?: string;
  ariaLabel?: string;
  className?: string;
  onCopied?: () => void;
}> = ({
  text,
  label = '복사',
  copiedLabel = '복사됨',
  ariaLabel = '내용 복사',
  className = '',
  onCopied,
}) => {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const area = document.createElement('textarea');
        area.value = text;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      }
    } catch {
      // 클립보드 권한 차단 환경에서도 UI 피드백 유지
    }
    setCopied(true);
    onCopied?.();
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), 1800);
  };

  return (
    <span className={`ux u008-inline ${copied ? 'is-copied' : ''} ${className}`}>
      <button type="button" className="u008-btn" onClick={handleCopy} aria-label={ariaLabel}>
        <span className="u008-ic" aria-hidden="true">
          <svg className="u008-cp" viewBox="0 0 24 24">
            <rect x="8.5" y="8.5" width="11" height="11" rx="2.5" />
            <path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
          </svg>
          <svg className="u008-ok" viewBox="0 0 24 24">
            <path d="M5.5 12.5l4.2 4.2L18.5 8" />
          </svg>
        </span>
        <span>{copied ? copiedLabel : label}</span>
      </button>
      <span className="u008-tip" role="status">
        {copied ? copiedLabel : ''}
      </span>
    </span>
  );
};

/* #438 로딩→완료 버튼 */
export const LucianActionButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    loading?: boolean;
    succeeded?: boolean;
    loadingText?: string;
    successText?: string;
  }
> = ({
  loading = false,
  succeeded = false,
  loadingText = '처리 중...',
  successText = '완료되었습니다',
  children,
  className = '',
  disabled,
  ...rest
}) => {
  const status = succeeded ? 'ok' : loading ? 'busy' : 'idle';
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      data-s={status}
      aria-busy={loading}
      className={`ux u438-b ${className}`}
    >
      {loading && <i className="u438-sp" aria-hidden="true" />}
      {succeeded ? successText : loading ? loadingText : children}
    </button>
  );
};

/* #439 스켈레톤 카드 */
export const LucianSkeletonCard: React.FC<{ count?: number; className?: string }> = ({
  count = 3,
  className = '',
}) => (
  <div className={`ux grid gap-3 ${className}`} aria-busy="true" aria-label="데이터를 불러오는 중입니다">
    {Array.from({ length: count }).map((_, idx) => (
      <div key={idx} className="u439-sk-card">
        <div className="flex items-center justify-between mb-3">
          <i className="u439-line h-4 w-24" />
          <i className="u439-line h-5 w-16 rounded-full" />
        </div>
        <i className="u439-line h-4 w-4/5 mb-2" />
        <i className="u439-line h-3.5 w-3/5 mb-3" />
        <div className="flex gap-2">
          <i className="u439-line h-7 w-20 rounded-lg" />
          <i className="u439-line h-7 w-20 rounded-lg" />
        </div>
      </div>
    ))}
  </div>
);

/* #440 빈 상태 일러스트 블록 */
export const LucianEmptyState: React.FC<{
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}> = ({ title, description, actionLabel, onAction, className = '' }) => (
  <div className={`ux u440-wrap ${className}`}>
    <svg className="u440-il" viewBox="0 0 160 120" aria-hidden="true">
      <ellipse cx="80" cy="112" rx="46" ry="5" fill="rgba(15,23,42,0.08)" />
      <path
        d="M28 34a8 8 0 0 1 8-8h22a6 6 0 0 1 4.6 2.2l4.6 5.8H124a8 8 0 0 1 8 8v54a8 8 0 0 1-8 8H36a8 8 0 0 1-8-8z"
        fill="rgba(37,99,235,0.22)"
      />
      <rect x="52" y="24" width="56" height="52" rx="6" fill="#fff" stroke="rgba(15,23,42,0.14)" />
      <rect x="60" y="33" width="20" height="5" rx="2.5" fill="var(--ux-mint)" />
      <rect x="60" y="43" width="40" height="3.5" rx="1.75" fill="rgba(15,23,42,0.16)" />
      <path
        d="M22 56a8 8 0 0 1 8-8h100a8 8 0 0 1 8 8.6l-4.4 41a8 8 0 0 1-8 7.4H34.4a8 8 0 0 1-8-7.4z"
        fill="var(--ux-accent)"
      />
    </svg>
    <h4>{title}</h4>
    {description && <p>{description}</p>}
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 transition-colors"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

/* #449 페이지네이션 번호 전환 */
export const LucianPagination: React.FC<{
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  className?: string;
}> = ({ currentPage, totalPages, onPageChange, className = '' }) => {
  if (totalPages <= 1) return null;

  const getWindow = (): (number | '')[] => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    if (currentPage <= 4) return [1, 2, 3, 4, 5, '', totalPages];
    if (currentPage >= totalPages - 3) {
      return [1, '', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
    }
    return [1, '', currentPage - 1, currentPage, currentPage + 1, '', totalPages];
  };

  const slots = getWindow();

  return (
    <nav className={`ux u449-nav ${className}`} aria-label="페이지 이동">
      <button
        type="button"
        className="u449-ar"
        disabled={currentPage <= 1}
        onClick={() => onPageChange(currentPage - 1)}
        aria-label="이전 페이지"
      >
        <ChevronLeft size={16} />
      </button>
      {slots.map((slot, idx) =>
        slot === '' ? (
          <span key={`dots-${idx}`} className="u449-n is-dots flex items-center justify-center" aria-hidden="true">
            …
          </span>
        ) : (
          <button
            key={slot}
            type="button"
            className="u449-n"
            aria-current={slot === currentPage ? 'page' : undefined}
            aria-label={`${slot}페이지`}
            onClick={() => onPageChange(slot)}
          >
            {slot}
          </button>
        )
      )}
      <button
        type="button"
        className="u449-ar"
        disabled={currentPage >= totalPages}
        onClick={() => onPageChange(currentPage + 1)}
        aria-label="다음 페이지"
      >
        <ChevronRight size={16} />
      </button>
    </nav>
  );
};
