import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Megaphone, X } from 'lucide-react';
import { getGlobalSettingsCached, invalidateGlobalSettingsCache } from '../utils/globalSettingsCache';

export default function GlobalNoticeBanner() {
  const [notice, setNotice] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [isVisible, setIsVisible] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {
    const fetchNotice = (forceRefresh = false) => {
      getGlobalSettingsCached(forceRefresh)
        .then(data => {
          if (data?.noticeIsActive && data?.globalNotice) {
            // 줄바꿈 문자를 공백으로 치환하여 무조건 한 줄로 보이게 처리
            setNotice(data.globalNotice.replace(/\n/g, ' '));
            setDetail(data.globalNoticeDetail || null);
            
            const currentHash = data.globalNotice + (data.globalNoticeDetail || '');
            const dismissedHash = sessionStorage.getItem('dismissed_notice_hash');
            if (dismissedHash === currentHash) {
              setIsVisible(false);
            } else {
              setIsVisible(true);
            }
          } else {
            setNotice(null);
            setDetail(null);
            setIsVisible(false);
          }
        })
        .catch(err => console.error('공지사항 불러오기 실패:', err));
    };

    fetchNotice(false);

    const handleUpdate = () => {
      invalidateGlobalSettingsCache();
      fetchNotice(true);
    };
    window.addEventListener('globalNoticeUpdated', handleUpdate);
    
    return () => {
      window.removeEventListener('globalNoticeUpdated', handleUpdate);
    };
  }, []);

  const handleDismiss = (e: React.MouseEvent) => {
    e.stopPropagation(); // prevent opening the modal
    setIsVisible(false);
    if (notice) {
      sessionStorage.setItem('dismissed_notice_hash', notice + (detail || ''));
    }
  };

  const handleClickBanner = () => {
    if (detail) {
      setIsModalOpen(true);
    }
  };

  if (!notice || !isVisible) return null;

  return (
    <>
      <div 
        onClick={handleClickBanner}
        className={`ux u073-bar shadow-sm z-40 ${detail ? 'cursor-pointer' : ''}`}
      >
        <div className="max-w-7xl mx-auto w-full px-2 sm:px-4 flex items-center justify-between gap-2">
          <div className="flex-1 flex items-center min-w-0 gap-2.5">
            <span className="u073-tag">NOTICE</span>
            <p className="font-semibold text-xs sm:text-sm whitespace-nowrap truncate flex items-center gap-2 m-0">
              <span className="truncate">{notice}</span>
              {detail && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-white/20 text-white shrink-0">
                  자세히 보기
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            className="w-7 h-7 rounded-lg grid place-items-center hover:bg-white/20 focus:outline-none transition-colors shrink-0"
            aria-label="공지 닫기"
          >
            <X className="h-4 w-4 text-white" aria-hidden="true" />
          </button>
        </div>
      </div>

      {isModalOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm transition-opacity" onClick={() => setIsModalOpen(false)}></div>
          
          <div className="relative bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col z-10 m-4 sm:m-8">
            
            {/* 모달 헤더 (아이콘 + 제목) */}
            <div className="px-5 pt-6 pb-4 sm:px-8 sm:pt-8 sm:pb-5 shrink-0 flex items-center gap-3 border-b border-gray-100">
              <div className="flex-shrink-0 flex items-center justify-center h-10 w-10 sm:h-12 sm:w-12 rounded-full bg-indigo-50 border border-indigo-100">
                <Megaphone className="h-5 w-5 sm:h-6 sm:w-6 text-indigo-600" aria-hidden="true" />
              </div>
              <h3 className="text-lg sm:text-xl font-bold text-gray-900 tracking-tight" id="modal-title">
                공지사항 상세 내용
              </h3>
            </div>
            
            {/* 모달 본문 (텍스트 영역 전체 폭 활용) */}
            <div className="px-5 sm:px-8 py-6 overflow-y-auto flex-1">
              <div className="bg-gray-50 p-5 sm:p-7 rounded-xl border border-gray-100">
                <p className="text-sm sm:text-base text-gray-700 whitespace-pre-wrap leading-relaxed break-keep">
                  {detail}
                </p>
              </div>
            </div>

            {/* 하단 버튼 */}
            <div className="bg-white px-5 py-4 sm:px-8 sm:flex sm:flex-row-reverse rounded-b-xl shrink-0 border-t border-gray-100">
              <button
                type="button"
                className="w-full inline-flex justify-center rounded-md border border-transparent shadow-sm px-4 py-2 bg-indigo-600 text-base font-medium text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 sm:ml-3 sm:w-auto sm:text-sm"
                onClick={() => setIsModalOpen(false)}
              >
                닫기
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
