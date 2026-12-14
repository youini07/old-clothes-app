/* Lucian UX/UI Prompt #087 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#087 */
import React from 'react';
import { Check } from 'lucide-react';

interface LucianTruckTrackerProps {
  status: string;
  etaMinutes?: number | null;
  confirmedDate?: string | null;
  desiredDate?: string | null;
}

const STEPS = [
  { key: 'PENDING', label: '예약접수' },
  { key: 'ASSIGNED', label: '업체수락' },
  { key: 'SCHEDULED', label: '기사배정' },
  { key: 'COMPLETED', label: '수거완료' },
];

function getStepIndex(status: string): number {
  if (status === 'COMPLETED') return 3;
  if (status === 'SCHEDULED' || status === 'IN_PROGRESS') return 2;
  if (status === 'ASSIGNED') return 1;
  return 0;
}

export const LucianTruckTracker: React.FC<LucianTruckTrackerProps> = ({
  status,
  etaMinutes,
  confirmedDate,
  desiredDate,
}) => {
  if (status === 'CANCELLED') {
    return (
      <div className="ux rounded-2xl bg-slate-50 border border-slate-200 px-4 py-3 text-xs font-semibold text-slate-500">
        고객 요청으로 취소된 수거 건입니다.
      </div>
    );
  }

  const activeStep = getStepIndex(status);
  const progressRatio = activeStep / (STEPS.length - 1);
  const leftPercent = `${Math.round(progressRatio * 100)}%`;

  const headline =
    activeStep === 3
      ? '수거 및 정산이 완료되었습니다'
      : activeStep === 2
        ? etaMinutes
          ? `기사님이 출발했습니다 (약 ${etaMinutes}분 후 도착 예정)`
          : '방문 기사님과 수거 일정이 확정되었습니다'
        : activeStep === 1
          ? '담당 업체가 수거를 수락해 일정을 조율 중입니다'
          : '수거 신청이 접수되어 업체 매칭을 기다리고 있습니다';

  const dateHint = confirmedDate || desiredDate;
  const dateText = dateHint
    ? new Date(dateHint).toLocaleDateString('ko-KR', {
        timeZone: 'Asia/Seoul',
        month: 'long',
        day: 'numeric',
        weekday: 'short',
      })
    : '';

  return (
    <div className="ux u087-card">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
        <span className="text-xs font-extrabold text-slate-900">{headline}</span>
        {dateText && (
          <span className="text-[11px] font-bold text-blue-600 bg-blue-50 px-2.5 py-0.5 rounded-full">
            {confirmedDate ? '방문 확정' : '방문 희망'} {dateText}
          </span>
        )}
      </div>

      <div
        className="u087-trk"
        role="progressbar"
        aria-label="수거 진행 단계"
        aria-valuemin={1}
        aria-valuemax={STEPS.length}
        aria-valuenow={activeStep + 1}
        aria-valuetext={STEPS[activeStep].label}
      >
        <span className="u087-line" aria-hidden="true">
          <i style={{ '--p': progressRatio } as React.CSSProperties} />
        </span>
        <span className="u087-dots" aria-hidden="true">
          {STEPS.map((step, idx) => (
            <span key={step.key} className={idx <= activeStep ? 'on' : ''} />
          ))}
        </span>
        <span className="u087-truck flex items-center justify-center" aria-hidden="true" style={{ '--pct': leftPercent } as React.CSSProperties}>
          {activeStep === 3 ? (
            <span className="w-7 h-7 rounded-full bg-emerald-600 text-white grid place-items-center shadow-sm">
              <Check size={15} strokeWidth={3} />
            </span>
          ) : (
            <svg viewBox="0 0 44 34" className="w-10 h-8">
              <rect x="2" y="6" width="24" height="18" rx="3" fill="#2563EB" />
              <path d="M26 11h8l6 7v6H26z" fill="#0F9F76" />
              <path d="M29 13.5h4l3.5 4H29z" fill="#E6FBF7" />
              <circle cx="10" cy="26" r="4" fill="#0F172A" stroke="#fff" strokeWidth="2" />
              <circle cx="33" cy="26" r="4" fill="#0F172A" stroke="#fff" strokeWidth="2" />
              <rect x="6" y="10" width="10" height="3" rx="1.5" fill="#fff" opacity=".75" />
            </svg>
          )}
        </span>
      </div>

      <div className="u087-labs" aria-hidden="true">
        {STEPS.map((step, idx) => (
          <span key={step.key} className={idx <= activeStep ? 'on' : ''}>
            {step.label}
          </span>
        ))}
      </div>
    </div>
  );
};
