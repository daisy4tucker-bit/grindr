/**
 * Live Response-Time & "Last Active" Cues
 * Uses real aggregate reply timestamps computed by the server from actual conversations.
 * Zero fake/hardcoded timings; omits cues gracefully when no replies have been recorded yet.
 */

export interface ProfileResponseMetrics {
  medianReplyMs: number | null;
  lastReplyAt: number | null;
  sampleCount: number;
}

export interface ResponseMetricsPayload {
  byProfile: Record<string, ProfileResponseMetrics>;
  overall: ProfileResponseMetrics;
}

export interface ResolvedResponseCue {
  replySpeedLabel: string | null;
  shortReplyLabel: string | null;
  lastActiveLabel: string | null;
  isFastReply: boolean;
  isEstimateFromOverall: boolean;
}

export function resolveProfileMetrics(
  profileId: string,
  payload?: ResponseMetricsPayload | null
): { metrics: ProfileResponseMetrics; isEstimateFromOverall: boolean } | null {
  if (!payload) return null;
  const direct = payload.byProfile?.[profileId];
  if (direct && (direct.medianReplyMs !== null || direct.lastReplyAt !== null)) {
    return { metrics: direct, isEstimateFromOverall: false };
  }
  const overall = payload.overall;
  if (overall && (overall.medianReplyMs !== null || overall.lastReplyAt !== null)) {
    return {
      metrics: {
        medianReplyMs: overall.medianReplyMs,
        lastReplyAt: direct?.lastReplyAt ?? null,
        sampleCount: overall.sampleCount,
      },
      isEstimateFromOverall: true,
    };
  }
  return null;
}

export function formatMedianReplyLabel(medianReplyMs: number | null): {
  full: string | null;
  short: string | null;
  isFast: boolean;
} {
  if (typeof medianReplyMs !== 'number' || !Number.isFinite(medianReplyMs) || medianReplyMs <= 0) {
    return { full: null, short: null, isFast: false };
  }
  const mins = Math.max(1, Math.round(medianReplyMs / 60000));
  if (mins <= 2) {
    return { full: 'Replies in ~2 min', short: '~2m reply', isFast: true };
  }
  if (mins < 60) {
    return {
      full: `Replies in ~${mins} min`,
      short: `~${mins}m reply`,
      isFast: mins <= 20,
    };
  }
  const hrs = Math.round(mins / 60);
  if (hrs < 24) {
    return {
      full: `Replies in ~${hrs} hr`,
      short: `~${hrs}h reply`,
      isFast: false,
    };
  }
  return { full: null, short: null, isFast: false };
}

export function formatRelativeActiveTime(
  lastReplyAt: number | null,
  nowMs: number = Date.now()
): string | null {
  if (typeof lastReplyAt !== 'number' || !Number.isFinite(lastReplyAt) || lastReplyAt <= 0) {
    return null;
  }
  const diffMs = Math.max(0, nowMs - lastReplyAt);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 2) return 'Active just now';
  if (mins < 60) return `Active ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Active ${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Active yesterday';
  if (days <= 7) return `Active ${days}d ago`;
  return null;
}

export function buildResponseCue(
  profile: {
    id: string;
    isOnline?: boolean;
    availabilityStatus?: string;
    lastActive?: string;
  },
  payload?: ResponseMetricsPayload | null,
  nowMs: number = Date.now()
): ResolvedResponseCue {
  const resolved = resolveProfileMetrics(profile.id, payload);
  const speed = formatMedianReplyLabel(resolved?.metrics.medianReplyMs ?? null);
  const relativeFromReply = formatRelativeActiveTime(resolved?.metrics.lastReplyAt ?? null, nowMs);

  let lastActiveLabel: string | null = null;
  if (profile.availabilityStatus === 'in_session') {
    lastActiveLabel = 'In Session';
  } else if (profile.availabilityStatus !== 'offline' && profile.isOnline) {
    lastActiveLabel = 'Active now';
  } else if (relativeFromReply) {
    lastActiveLabel = relativeFromReply;
  } else if (profile.lastActive) {
    lastActiveLabel = profile.lastActive;
  }

  return {
    replySpeedLabel: speed.full,
    shortReplyLabel: speed.short,
    lastActiveLabel,
    isFastReply: speed.isFast,
    isEstimateFromOverall: Boolean(resolved?.isEstimateFromOverall),
  };
}

let cachedMetrics: ResponseMetricsPayload | null = null;
let cachedAt = 0;

export async function fetchResponseMetrics(
  force = false
): Promise<ResponseMetricsPayload | null> {
  const now = Date.now();
  if (!force && cachedMetrics && now - cachedAt < 20000) {
    return cachedMetrics;
  }
  try {
    const res = await fetch('/api/profiles/response-metrics', {
      cache: 'default',
    });
    if (!res.ok) return cachedMetrics;
    const data = (await res.json()) as ResponseMetricsPayload;
    if (data && typeof data === 'object' && data.byProfile && data.overall) {
      cachedMetrics = data;
      cachedAt = Date.now();
      return data;
    }
    return cachedMetrics;
  } catch {
    return cachedMetrics;
  }
}
