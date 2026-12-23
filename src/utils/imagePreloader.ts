import { Conversation, Profile } from '../types';

const decodedImageCache = new Map<string, HTMLImageElement>();
const inFlightUrls = new Map<string, Promise<void>>();
const MAX_CACHE_ENTRIES = 450;

function isValidImageUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('/') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('blob:')
  );
}

export function isImageCached(url: string | undefined): boolean {
  return Boolean(url && decodedImageCache.has(url));
}

export function preloadImageUrl(
  url: string | undefined,
  priority: 'high' | 'low' | 'auto' = 'auto'
): Promise<void> {
  if (typeof window === 'undefined' || !isValidImageUrl(url)) {
    return Promise.resolve();
  }
  if (decodedImageCache.has(url)) {
    return Promise.resolve();
  }
  const existing = inFlightUrls.get(url);
  if (existing) {
    return existing;
  }

  const promise = new Promise<void>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    if ('fetchPriority' in img) {
      (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = priority;
    }

    let settled = false;
    const finish = (cacheIt: boolean) => {
      if (settled) return;
      settled = true;
      inFlightUrls.delete(url);
      if (cacheIt) {
        if (decodedImageCache.size >= MAX_CACHE_ENTRIES) {
          const oldestKey = decodedImageCache.keys().next().value;
          if (oldestKey) decodedImageCache.delete(oldestKey);
        }
        decodedImageCache.set(url, img);
      }
      resolve();
    };

    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(
          () => finish(true),
          () => finish(true)
        );
      } else {
        finish(true);
      }
    };
    img.onerror = () => finish(false);
    img.src = url;

    if (img.complete && img.naturalWidth > 0) {
      if (typeof img.decode === 'function') {
        img.decode().then(
          () => finish(true),
          () => finish(true)
        );
      } else {
        finish(true);
      }
    }
  });

  inFlightUrls.set(url, promise);
  return promise;
}

async function runQueue(urls: string[], concurrency: number, priority: 'high' | 'low' | 'auto') {
  const queue = urls.filter((u) => isValidImageUrl(u) && !decodedImageCache.has(u));
  if (queue.length === 0) return;
  let index = 0;
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (index < queue.length) {
      const nextUrl = queue[index++];
      if (nextUrl) {
        await preloadImageUrl(nextUrl, priority);
      }
    }
  });
  await Promise.all(workers);
}

export function preloadProfileGallery(profile: Profile | null | undefined): void {
  if (!profile) return;
  const urls: string[] = [];
  if (isValidImageUrl(profile.image)) urls.push(profile.image);
  if (isValidImageUrl(profile.videoThumbnail)) urls.push(profile.videoThumbnail);
  if (Array.isArray(profile.album)) {
    for (const item of profile.album) {
      if (isValidImageUrl(item) && !urls.includes(item)) {
        urls.push(item);
      }
    }
  }
  for (const url of urls) {
    void preloadImageUrl(url, 'high');
  }
}

let activeCatalogPreloadRun = 0;

export function preloadProfileCatalog(profiles: Profile[]): void {
  if (typeof window === 'undefined' || !Array.isArray(profiles) || profiles.length === 0) return;

  const runId = ++activeCatalogPreloadRun;
  const visible = profiles.filter((p) => p && !p.isHidden);

  const primaryUrls: string[] = [];
  const secondaryUrls: string[] = [];

  for (const p of visible) {
    if (isValidImageUrl(p.image) && !primaryUrls.includes(p.image)) {
      primaryUrls.push(p.image);
    }
    if (isValidImageUrl(p.videoThumbnail) && !secondaryUrls.includes(p.videoThumbnail)) {
      secondaryUrls.push(p.videoThumbnail);
    }
    if (Array.isArray(p.album)) {
      for (const a of p.album) {
        if (isValidImageUrl(a) && !primaryUrls.includes(a) && !secondaryUrls.includes(a)) {
          secondaryUrls.push(a);
        }
      }
    }
  }

  const aboveFold = primaryUrls.slice(0, 12);
  const restPrimary = primaryUrls.slice(12);

  void (async () => {
    await runQueue(aboveFold, 8, 'high');
    if (runId !== activeCatalogPreloadRun) return;
    await runQueue(restPrimary, 6, 'auto');
    if (runId !== activeCatalogPreloadRun) return;

    // Defer inner album photos until the browser is idle so homepage covers stay ultra-fast
    const startSecondary = () => {
      if (runId !== activeCatalogPreloadRun) return;
      void runQueue(secondaryUrls, 3, 'low');
    };
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    };
    if (typeof w.requestIdleCallback === 'function') {
      w.requestIdleCallback(startSecondary, { timeout: 2500 });
    } else {
      window.setTimeout(startSecondary, 1500);
    }
  })();
}

export function preloadConversationMedia(
  conversations: Record<string, Conversation> | undefined
): void {
  if (!conversations) return;
  const urls: string[] = [];
  for (const conv of Object.values(conversations)) {
    for (const msg of conv?.messages || []) {
      if (isValidImageUrl(msg?.imageUrl) && !urls.includes(msg.imageUrl)) {
        urls.push(msg.imageUrl);
      }
      if (isValidImageUrl(msg?.thumbnailUrl) && !urls.includes(msg.thumbnailUrl)) {
        urls.push(msg.thumbnailUrl);
      }
    }
  }
  if (urls.length > 0) {
    void runQueue(urls, 4, 'low');
  }
}
