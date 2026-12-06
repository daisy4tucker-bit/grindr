export interface ReferralAttribution {
  source?: string;
  medium?: string;
  campaign?: string;
  referrer?: string;
  capturedAt?: number;
}

const REFERRAL_STORAGE_KEY = 'grindr_referral_attribution_v1';

function sanitizeUtmPart(value: string | null | undefined, maxLen = 48): string | undefined {
  if (!value) return undefined;
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, maxLen);
  return cleaned || undefined;
}

export function captureReferralAttributionFromLocation(): ReferralAttribution {
  if (typeof window === 'undefined') return {};

  let existing: ReferralAttribution = {};
  try {
    const raw = localStorage.getItem(REFERRAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ReferralAttribution;
      if (parsed && typeof parsed === 'object') {
        existing = parsed;
      }
    }
  } catch {
    /* ignore */
  }

  const params = new URLSearchParams(window.location.search);
  const utmSource =
    sanitizeUtmPart(params.get('utm_source')) ||
    sanitizeUtmPart(params.get('partner')) ||
    sanitizeUtmPart(params.get('ref'));
  const utmMedium = sanitizeUtmPart(params.get('utm_medium'));
  const utmCampaign = sanitizeUtmPart(params.get('utm_campaign'));

  let externalReferrer: string | undefined;
  try {
    if (document.referrer) {
      const refUrl = new URL(document.referrer);
      if (refUrl.hostname && refUrl.hostname !== window.location.hostname) {
        externalReferrer = refUrl.hostname.slice(0, 120);
      }
    }
  } catch {
    /* ignore */
  }

  if (utmSource || utmMedium || utmCampaign || externalReferrer) {
    const next: ReferralAttribution = {
      source: utmSource || externalReferrer || existing.source,
      medium: utmMedium || (utmSource ? existing.medium : externalReferrer ? 'referral' : existing.medium),
      campaign: utmCampaign || existing.campaign,
      referrer: externalReferrer || existing.referrer,
      capturedAt: Date.now(),
    };
    try {
      localStorage.setItem(REFERRAL_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    return next;
  }

  return existing;
}

export function getStoredReferralAttribution(): ReferralAttribution {
  return captureReferralAttributionFromLocation();
}

export interface PartnerLinkOptions {
  baseUrl?: string;
  profileId?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
}

export function buildPartnerShareUrl({
  baseUrl = 'https://www.grindr.site',
  profileId,
  utmSource,
  utmMedium,
  utmCampaign,
}: PartnerLinkOptions): string {
  const normalizedBase = /^https?:\/\//i.test(baseUrl.trim())
    ? baseUrl.trim()
    : `https://${baseUrl.trim() || 'www.grindr.site'}`;
  try {
    const url = new URL(normalizedBase);
    if (profileId?.trim()) {
      url.searchParams.set('profile', profileId.trim());
    }
    const cleanSource = sanitizeUtmPart(utmSource);
    const cleanMedium = sanitizeUtmPart(utmMedium);
    const cleanCampaign = sanitizeUtmPart(utmCampaign);
    if (cleanSource) url.searchParams.set('utm_source', cleanSource);
    if (cleanMedium) url.searchParams.set('utm_medium', cleanMedium);
    if (cleanCampaign) url.searchParams.set('utm_campaign', cleanCampaign);
    return url.toString();
  } catch {
    return 'https://www.grindr.site/';
  }
}

export function buildPartnerHtmlSnippet(options: {
  url: string;
  anchorText?: string;
  isSponsored?: boolean;
}): string {
  const safeHref = options.url.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeText = (options.anchorText || 'Grindr.site – Live Radar & Verified Profiles')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const relAttr = options.isSponsored ? 'sponsored noopener noreferrer' : 'noopener noreferrer';
  return `<a href="${safeHref}" target="_blank" rel="${relAttr}">${safeText}</a>`;
}
