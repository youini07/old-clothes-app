import { formatPhoneNumber } from '../utils/phone';
import { LucianCopyButton, useLucianToast } from './lucian';

interface ReviewCustomerContactProps {
  customerPhone?: string | null;
  customerName?: string | null;
  authorName?: string;
  maskedPhone?: string | null;
  showMaskedFallback?: boolean;
}

/**
 * 왜 별도 컴포넌트로 분리했는가:
 * 사장님 대시보드(AdminDashboard)와 게시판(BoardPage) 후기 카드에서
 * 관리자용 고객 실명/전화번호 표시 및 원터치 복사 UI를 중복 없이 재사용하기 위함입니다.
 */
export default function ReviewCustomerContact({
  customerPhone,
  customerName,
  authorName,
  maskedPhone,
  showMaskedFallback = false,
}: ReviewCustomerContactProps) {
  const toast = useLucianToast();

  if (!customerPhone) {
    if (!showMaskedFallback || !maskedPhone) return null;
    return (
      <div className="mt-2 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-500 flex items-center gap-1.5 ux-num">
        <span>{maskedPhone}</span>
        <span className="text-slate-400">(원본 수거내역 없음)</span>
      </div>
    );
  }

  const formattedPhone = formatPhoneNumber(customerPhone);
  const cleanedPhone = customerPhone.replace(/\D/g, '') || customerPhone;
  const showRealName = Boolean(customerName && customerName !== authorName);

  return (
    <div className="mt-2 px-3 py-2 bg-blue-50/80 border border-blue-100 rounded-xl flex items-center justify-between gap-2 flex-wrap">
      <div className="flex items-center gap-2 flex-wrap text-xs">
        {showRealName && (
          <span className="font-bold text-slate-800">{customerName}</span>
        )}
        <a
          href={`tel:${cleanedPhone}`}
          className="font-bold text-blue-700 hover:underline ux-num"
        >
          {formattedPhone}
        </a>
      </div>
      <LucianCopyButton
        text={formattedPhone}
        ariaLabel="고객 전화번호 복사"
        onCopied={() => toast.success('고객 전화번호가 복사되었습니다.')}
      />
    </div>
  );
}
