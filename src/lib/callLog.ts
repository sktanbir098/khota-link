import { AppLanguage, CallMode, CallSession } from '../types/chat';
import { t } from './i18n';

export const CALL_LOG_PREFIX = '[[LOOPLY_CALL]]';

export type CallLogOutcome = 'ended' | 'missed' | 'declined';

export interface CallLogPayload {
  v: 1;
  callId: string;
  mode: CallMode;
  outcome: CallLogOutcome;
  callerUid: string;
  callerName: string;
  calleeUid: string;
  calleeName: string;
  startMs: number;
  endMs: number;
  durationSec: number;
}

export function encodeCallLogText(payload: CallLogPayload): string {
  return `${CALL_LOG_PREFIX}${JSON.stringify({
    v: 1,
    callId: payload.callId,
    mode: payload.mode === 'video' ? 'video' : 'audio',
    outcome:
      payload.outcome === 'missed' || payload.outcome === 'declined'
        ? payload.outcome
        : 'ended',
    callerUid: String(payload.callerUid || '').slice(0, 128),
    callerName: String(payload.callerName || 'Caller').slice(0, 80),
    calleeUid: String(payload.calleeUid || '').slice(0, 128),
    calleeName: String(payload.calleeName || 'Friend').slice(0, 80),
    startMs: Math.max(0, Math.round(Number(payload.startMs) || 0)),
    endMs: Math.max(0, Math.round(Number(payload.endMs) || 0)),
    durationSec: Math.max(0, Math.min(86400, Math.round(Number(payload.durationSec) || 0))),
  } satisfies CallLogPayload)}`;
}

export function parseCallLogText(text?: string | null): CallLogPayload | null {
  if (!text || !text.startsWith(CALL_LOG_PREFIX)) return null;
  const rawJson = text.slice(CALL_LOG_PREFIX.length).trim();
  if (!rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson) as Partial<CallLogPayload>;
    if (!parsed || typeof parsed !== 'object' || !parsed.callId) return null;
    const startMs = Math.max(0, Number(parsed.startMs) || 0);
    const endMs = Math.max(startMs, Number(parsed.endMs) || startMs);
    return {
      v: 1,
      callId: String(parsed.callId),
      mode: parsed.mode === 'video' ? 'video' : 'audio',
      outcome:
        parsed.outcome === 'missed' || parsed.outcome === 'declined' ? parsed.outcome : 'ended',
      callerUid: String(parsed.callerUid || ''),
      callerName: String(parsed.callerName || 'Caller'),
      calleeUid: String(parsed.calleeUid || ''),
      calleeName: String(parsed.calleeName || 'Friend'),
      startMs,
      endMs,
      durationSec: Math.max(0, Math.round(Number(parsed.durationSec) || 0)),
    };
  } catch {
    return null;
  }
}

export function formatCallDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatCallDurationWords(totalSeconds: number, lang: AppLanguage): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (lang === 'bn') {
    if (hrs > 0) return `${hrs} ঘণ্টা ${mins} মি. ${secs} সে.`;
    if (mins > 0) return `${mins} মি. ${secs} সে.`;
    return `${secs} সেকেন্ড`;
  }
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function formatCallClockTime(ms: number, lang: AppLanguage): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  const locale = lang === 'bn' ? 'bn-BD' : undefined;
  return new Date(ms).toLocaleTimeString(locale, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatCallTimeRange(startMs: number, endMs: number, lang: AppLanguage): string {
  const safeStart = startMs || endMs;
  const safeEnd = Math.max(safeStart, endMs || safeStart);
  if (!safeStart) return '—';
  return `${formatCallClockTime(safeStart, lang)} – ${formatCallClockTime(safeEnd, lang)}`;
}

export function formatCallDateLabel(ms: number, lang: AppLanguage): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const dKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  if (dKey === todayKey) {
    return t(lang, 'callTodayLabel');
  }
  const yest = new Date(now);
  yest.setDate(yest.getDate() - 1);
  const yKey = `${yest.getFullYear()}-${yest.getMonth()}-${yest.getDate()}`;
  if (dKey === yKey) {
    return t(lang, 'callYesterdayLabel');
  }
  const locale = lang === 'bn' ? 'bn-BD' : undefined;
  return d.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}

export function formatCallLogSummaryText(
  payload: CallLogPayload,
  lang: AppLanguage,
  currentUid?: string
): string {
  const icon = payload.mode === 'video' ? '🎥' : payload.outcome === 'missed' ? '📵' : '📞';
  const modeLabel = t(lang, payload.mode === 'video' ? 'videoCall' : 'voiceCall');
  const range = formatCallTimeRange(payload.startMs, payload.endMs, lang);
  const isOutgoing = currentUid ? payload.callerUid === currentUid : false;

  if (payload.outcome === 'missed') {
    return `${icon} ${t(lang, 'callMissed')} (${modeLabel}) · ${range}`;
  }
  if (payload.outcome === 'declined') {
    return `${icon} ${t(lang, 'callDeclined')} (${modeLabel}) · ${range}`;
  }
  const dirPrefix = currentUid
    ? `${isOutgoing ? t(lang, 'callOutgoingLabel') : t(lang, 'callIncomingLabel')} `
    : '';
  const dur = formatCallDurationClock(payload.durationSec);
  return `${icon} ${dirPrefix}${modeLabel} · ${range} · ${dur}`;
}

export function extractSessionTiming(session: CallSession): {
  startMs: number;
  endMs: number;
  durationSec: number;
  connected: boolean;
} {
  const createdMs = session.createdAt?.toMillis?.() ?? 0;
  const updatedMs = session.updatedAt?.toMillis?.() ?? createdMs;
  const connMs =
    typeof session.connectedAtMs === 'number' && session.connectedAtMs > 0
      ? session.connectedAtMs
      : 0;
  const endMs =
    typeof session.endedAtMs === 'number' && session.endedAtMs > 0
      ? session.endedAtMs
      : updatedMs || connMs || createdMs;

  const connected =
    connMs > 0 ||
    session.status === 'connected' ||
    (session.status === 'ended' && Boolean(session.answerSdp));

  const startMs = connMs > 0 ? connMs : createdMs || endMs;

  let durationSec = 0;
  if (typeof session.durationSec === 'number' && session.durationSec >= 0) {
    durationSec = session.durationSec;
  } else if (connected && startMs > 0 && endMs >= startMs && session.status === 'ended') {
    durationSec = Math.floor((endMs - startMs) / 1000);
  }

  return {
    startMs,
    endMs: Math.max(startMs, endMs),
    durationSec,
    connected,
  };
}
