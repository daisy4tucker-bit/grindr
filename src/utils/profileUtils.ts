import { Profile } from '../types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Pool of realistic month/year combinations starting from Jan 2023 up to Nov 2026
const MEMBER_SINCE_POOL: string[] = (() => {
  const list: string[] = [];
  for (let year = 2023; year <= 2026; year++) {
    const maxMonth = year === 2026 ? 10 : 11; // Jan..Nov for 2026, all months for 2023-2025
    for (let m = 0; m <= maxMonth; m++) {
      list.push(`${MONTHS[m]} ${year}`);
    }
  }
  return list;
})();

function fnv1aHash(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function getDeterministicMemberSince(profileId: string): string {
  const idx = fnv1aHash(profileId || 'member') % MEMBER_SINCE_POOL.length;
  return MEMBER_SINCE_POOL[idx];
}

export function randomizeMemberSince(): string {
  const idx = Math.floor(Math.random() * MEMBER_SINCE_POOL.length);
  return MEMBER_SINCE_POOL[idx];
}

export function resolveMemberSince(profile: Pick<Profile, 'id' | 'memberSince'>): string {
  if (typeof profile.memberSince === 'string' && profile.memberSince.trim()) {
    return profile.memberSince.trim();
  }
  return getDeterministicMemberSince(profile.id);
}

export function isProfilePhotoVerified(profile: Partial<Profile>): boolean {
  if (typeof profile.isPhotoVerified === 'boolean') return profile.isPhotoVerified;
  return profile.isIdVerified !== false;
}

export function isProfileVip(profile: Partial<Profile>): boolean {
  if (typeof profile.isVip === 'boolean') return profile.isVip;
  const text = `${profile.headline || ''}`.toLowerCase();
  return /\bvip\b/i.test(text);
}

export function isProfileFeatured(profile: Partial<Profile>): boolean {
  if (typeof profile.isFeatured === 'boolean') return profile.isFeatured;
  const idx = fnv1aHash(profile.id || '') % 5;
  return idx === 0 && !isProfileVip(profile);
}
