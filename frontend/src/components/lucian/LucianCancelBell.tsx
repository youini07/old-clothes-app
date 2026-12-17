/* Lucian UX/UI Prompt #074 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#074 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, CheckCheck, Volume2, VolumeX, X } from 'lucide-react';

export interface CancelAlertItem {
  id: string;
  requestId?: string | null;
  customerName: string;
  phone: string;
  address: string;
  sigungu?: string | null;
  visitDate?: string | null;
  isRead: boolean;
  createdAt: string;
}

interface LucianCancelBellProps {
  notifications: CancelAlertItem[];
  unreadCount: number;
  ringSignal: number;
  isMuted: boolean;
  onToggleMute: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return '방금 전';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}분 전`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}시간 전`;
  return new Date(iso).toLocaleDateString('ko-KR', { month: 'short', day: 'numeric' });
}

export const LucianCancelBell: React.FC<LucianCancelBellProps> = ({
  notifications,
  unreadCount,
  ringSignal,
  isMuted,
  onToggleMute,
  onMarkRead,
  onMarkAllRead,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [isRinging, setIsRinging] = useState(false);
  const [panelPos, setPanelPos] = useState<{ top: number; right: number; isMobile: boolean }>({
    top: 72,
    right: 12,
    isMobile: false,
  });
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const updatePanelPos = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const isMobile = window.innerWidth < 640;
    const top = Math.min(Math.max(rect.bottom + 10, 12), Math.max(12, window.innerHeight - 260));
    const right = Math.max(12, Math.min(window.innerWidth - rect.right, window.innerWidth - 372));
    setPanelPos({ top, right, isMobile });
  }, []);

  useEffect(() => {
    if (ringSignal <= 0) return;
    setIsRinging(true);
    const timer = setTimeout(() => setIsRinging(false), 950);
    return () => clearTimeout(timer);
  }, [ringSignal]);

  useEffect(() => {
    if (!isOpen) return;
    updatePanelPos();
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        !containerRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        setIsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('resize', updatePanelPos);
    window.addEventListener('scroll', updatePanelPos, true);
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', updatePanelPos);
      window.removeEventListener('scroll', updatePanelPos, true);
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, updatePanelPos]);

  const visibleList = useMemo(() => {
    return onlyUnread ? notifications.filter((n) => !n.isRead) : notifications;
  }, [notifications, onlyUnread]);

  const panelContent =
    isOpen && typeof document !== 'undefined'
      ? createPortal(
          <div className="ux u074-portal">
            <div
              className="u074-backdrop"
              aria-hidden="true"
              onClick={() => setIsOpen(false)}
            />
            <div
              ref={panelRef}
              className={`u074-pan ${panelPos.isMobile ? 'is-mobile' : ''}`}
              style={
                panelPos.isMobile
                  ? { top: panelPos.top }
                  : { top: panelPos.top, right: panelPos.right }
              }
              role="dialog"
              aria-modal={panelPos.isMobile}
              aria-label="고객 취소 알림 목록"
            >
              <div className="u074-ph" role="tablist" aria-label="취소 알림 필터">
                <button
                  type="button"
                  role="tab"
                  className="u074-tab"
                  aria-selected={!onlyUnread}
                  onClick={() => setOnlyUnread(false)}
                >
                  전체 ({notifications.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  className="u074-tab"
                  aria-selected={onlyUnread}
                  onClick={() => setOnlyUnread(true)}
                >
                  미확인 ({unreadCount})
                </button>

                <button
                  type="button"
                  onClick={onToggleMute}
                  title={isMuted ? '알림음 켜기' : '알림음 끄기'}
                  className="ml-auto p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                  aria-label={isMuted ? '알림음 켜기' : '알림음 끄기'}
                >
                  {isMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                </button>

                <button
                  type="button"
                  className="u074-all flex items-center gap-1"
                  disabled={unreadCount === 0}
                  onClick={onMarkAllRead}
                >
                  <CheckCheck size={14} /> 모두 읽음
                </button>

                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="알림 창 닫기"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors sm:hidden"
                >
                  <X size={16} />
                </button>
              </div>

              <ul className="u074-list" aria-live="polite">
                {visibleList.length === 0 ? (
                  <li className="py-10 px-4 text-center text-xs text-slate-400 font-medium">
                    {onlyUnread ? '확인하지 않은 고객 취소 알람이 없습니다.' : '최근 고객 취소 알람 내역이 없습니다.'}
                  </li>
                ) : (
                  visibleList.map((item) => {
                    const visitLabel = item.visitDate
                      ? new Date(item.visitDate).toLocaleDateString('ko-KR', {
                          timeZone: 'Asia/Seoul',
                          month: 'short',
                          day: 'numeric',
                        })
                      : null;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          className={`u074-row ${item.isRead ? 'read' : ''}`}
                          onClick={() => {
                            if (!item.isRead) onMarkRead(item.id);
                          }}
                        >
                          <span className="u074-av" aria-hidden="true">
                            취소
                          </span>
                          <span className="u074-tx">
                            <b>{item.customerName}</b> 님이 수거 신청을 취소했습니다.
                            <small>
                              {item.phone} · {item.address}
                              {visitLabel ? ` · 예정 ${visitLabel}` : ''} · {formatRelativeTime(item.createdAt)}
                            </small>
                          </span>
                          <span className="u074-dot" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={containerRef} className={`ux u074 ${isOpen ? '' : 'is-closed'}`}>
      <button
        ref={buttonRef}
        type="button"
        className={`u074-bell ${isRinging ? 'ring' : ''} ${unreadCount > 0 ? 'has-unread' : ''}`}
        aria-expanded={isOpen}
        aria-label={`고객 취소 알람, 읽지 않음 ${unreadCount}건`}
        onClick={() => setIsOpen((prev) => !prev)}
      >
        <Bell size={19} />
        <span className={`u074-badge ${unreadCount === 0 ? 'zero' : ''}`} aria-hidden="true">
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      </button>
      {panelContent}
    </div>
  );
};
