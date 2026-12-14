export interface SortablePickupRequest {
  id?: string;
  confirmedDate?: string | Date | null;
  desiredDate?: string | Date | null;
  createdAt?: string | Date | null;
  orderIndex?: number | null;
}

const KST_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * 왜 Intl Asia/Seoul('en-CA')로 변환하는가:
 * UTC 자정 근처 날짜에 toISOString().split('T')[0]를 호출하면 KST 기준 하루 전날로 밀리는 버그가 발생하므로,
 * 항상 한국 표준시 날짜 문자열(YYYY-MM-DD)로 안전하게 변환합니다.
 */
export function formatDateInputValue(dateVal?: string | Date | null): string {
  if (!dateVal) return '';
  if (typeof dateVal === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateVal.trim())) {
    return dateVal.trim();
  }
  const parsed = new Date(dateVal);
  if (Number.isNaN(parsed.getTime())) return '';
  return KST_DATE_FORMATTER.format(parsed);
}

/**
 * 수거 건의 실질 방문 예정일 타임스탬프를 반환합니다.
 * 관리자가 변경한 방문 확정일(confirmedDate)을 최우선으로 사용하고, 없으면 고객 희망일(desiredDate)을 사용합니다.
 */
export function getEffectivePickupTimestamp(req: SortablePickupRequest): number | null {
  const rawDate = req.confirmedDate || req.desiredDate;
  if (!rawDate) return null;
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return null;

  // 날짜 변경 후 시간이 다르더라도 같은 날 우선순위를 깔끔히 맞추기 위해 일자 기준 + 실제 시간 가중치 결합
  const dateKey = formatDateInputValue(parsed);
  if (!dateKey) return parsed.getTime();
  return Date.parse(`${dateKey}T00:00:00Z`);
}

/**
 * 변경된 방문 예정일(confirmedDate || desiredDate) 기준으로 수거 리스트를 정렬합니다.
 * - respectManualOrderIndex: 기사별 동선처럼 수동 드래그 순서(orderIndex)가 존재할 때, orderIndex가 다르면 이를 우선하고 동률일 때 날짜순 적용
 */
export function sortRequestsByEffectiveDate<T extends SortablePickupRequest>(
  items: T[],
  direction: 'ASC' | 'DESC' = 'ASC',
  respectManualOrderIndex = false
): T[] {
  const list = [...items];
  list.sort((a, b) => {
    if (respectManualOrderIndex) {
      const idxA = typeof a.orderIndex === 'number' ? a.orderIndex : 0;
      const idxB = typeof b.orderIndex === 'number' ? b.orderIndex : 0;
      if (idxA !== idxB) {
        return idxA - idxB;
      }
    }

    const effA = getEffectivePickupTimestamp(a);
    const effB = getEffectivePickupTimestamp(b);

    if (effA !== null && effB !== null && effA !== effB) {
      return direction === 'ASC' ? effA - effB : effB - effA;
    }
    if (effA !== null && effB === null) return -1;
    if (effA === null && effB !== null) return 1;

    // 같은 날짜 내에서는 생성 시각 순으로 안정 정렬
    const createdA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const createdB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return direction === 'ASC' ? createdA - createdB : createdB - createdA;
  });
  return list;
}
