/**
 * 고객 수거 취소 알람 수신 시 Web Audio API 기반 2음 차임 알림음을 재생합니다.
 * 외부 오디오 파일 로딩 실패나 CORS 문제 없이 브라우저 내장 신스로 깔끔한 경고음을 냅니다.
 */
export function playCancelChime(isMuted: boolean) {
  if (isMuted || typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    [587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0.001, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.3);
    });

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 650);
  } catch {
    // 오디오 자동재생 정책으로 차단된 경우 안전 무시
  }
}

export function showBrowserCancelNotification(customerName: string, address: string) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    try {
      new Notification('고객 수거 신청 취소 알림', {
        body: `${customerName} 님 (${address})이 수거 신청을 취소했습니다. 리스트에서 제외되었습니다.`,
        tag: `cancel-${customerName}-${address}`,
      });
    } catch {
      // 일부 모바일 인앱 웹뷰 미지원 시 무시
    }
  }
}
