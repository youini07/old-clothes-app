import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { getGlobalSettingsCached } from '../utils/globalSettingsCache';
import { useLucianToast } from './lucian';

export default function GlobalPopupBanner() {
  const toast = useLucianToast();
  const [popupImageUrl, setPopupImageUrl] = useState<string | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const location = useLocation();

  useEffect(() => {
    // Only show on the homepage (Landing page)
    if (location.pathname !== '/') return;

    const fetchPopup = () => {
      getGlobalSettingsCached()
        .then(data => {
          if (data?.popupIsActive && data?.popupImageUrl) {
            setPopupImageUrl(data.popupImageUrl);
            
            // Check cookie or localStorage for "Do not show for a week"
            const hideUntil = localStorage.getItem('hide_popup_until');
            if (hideUntil && new Date().getTime() < parseInt(hideUntil)) {
              setIsVisible(false);
            } else {
              setIsVisible(true);
            }
          } else {
            setPopupImageUrl(null);
            setIsVisible(false);
          }
        })
        .catch(err => console.error('팝업 설정 불러오기 실패:', err));
    };

    fetchPopup();
  }, [location.pathname]);

  const handleClose = () => {
    setIsVisible(false);
  };

  const handleHideForAWeek = () => {
    const oneWeekFromNow = new Date().getTime() + 7 * 24 * 60 * 60 * 1000;
    localStorage.setItem('hide_popup_until', oneWeekFromNow.toString());
    setIsVisible(false);
    toast.info('일주일 동안 팝업을 다시 표시하지 않습니다.');
  };

  if (!isVisible || !popupImageUrl) return null;

  return createPortal(
    <div className="ux fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/35 backdrop-blur-[2px] p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="이벤트 안내 팝업"
        className="relative bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col w-[280px] sm:w-[320px] animate-in fade-in zoom-in-95 duration-200"
      >
        
        {/* Popup Image */}
        <a href="#event" onClick={handleClose} className="relative w-full h-auto cursor-pointer block group">
          <img src={popupImageUrl} alt="팝업 배너" className="w-full h-auto block object-cover group-hover:opacity-95 transition-opacity" />
        </a>


        {/* Action Buttons */}
        <div className="bg-gray-50 flex items-center justify-between px-4 py-3 border-t border-gray-100">
          <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-600 hover:text-gray-900">
            <input type="checkbox" className="w-4 h-4 text-indigo-600 rounded border-gray-300 focus:ring-indigo-500" onChange={handleHideForAWeek} />
            일주일 동안 보지 않기
          </label>
          <button
            type="button"
            onClick={handleClose}
            className="text-sm font-medium text-gray-700 hover:text-gray-900 focus:outline-none flex items-center gap-1"
          >
            닫기
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
