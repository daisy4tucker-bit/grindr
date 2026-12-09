/**
 * Cross-browser voice note recording & playback utilities.
 * Ensures voice notes record reliably across Chrome, Safari/iOS, Firefox, and Edge,
 * normalize into universally playable formats, preserve Safari user-gesture audio unlock,
 * and fall back cleanly to Web Audio decoding if <audio> hits a codec mismatch.
 */

export function formatVoiceDuration(sec: number): string {
  const safe = Math.max(1, Math.round(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // continue
    }
  }
  return '';
}

export function createConfiguredMediaRecorder(stream: MediaStream): MediaRecorder {
  const mimeType = pickSupportedAudioMimeType();
  const optionsList: MediaRecorderOptions[] = [];
  if (mimeType) {
    optionsList.push({ mimeType, audioBitsPerSecond: 24000 });
    optionsList.push({ mimeType });
  }
  optionsList.push({ audioBitsPerSecond: 24000 });

  for (const opts of optionsList) {
    try {
      return new MediaRecorder(stream, opts);
    } catch {
      // try next option combination
    }
  }
  return new MediaRecorder(stream);
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8Array(b64: string): Uint8Array {
  const cleaned = b64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function encodeAudioBufferTo16BitMonoWav(buffer: AudioBuffer, targetSampleRate = 12000): Uint8Array {
  const numChannels = buffer.numberOfChannels || 1;
  const srcRate = buffer.sampleRate || 44100;
  const srcLen = buffer.length;
  const ratio = srcRate / targetSampleRate;
  const outLen = Math.max(1, Math.floor(srcLen / ratio));

  // Mix down to mono and downsample linearly
  const pcm = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcIdx = Math.min(srcLen - 1, Math.floor(i * ratio));
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      sum += buffer.getChannelData(ch)[srcIdx] || 0;
    }
    const sample = Math.max(-1, Math.min(1, sum / numChannels));
    pcm[i] = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
  }

  const dataBytes = pcm.byteLength;
  const wavBytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(wavBytes.buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);
  wavBytes.set(new Uint8Array(pcm.buffer), 44);

  return wavBytes;
}

/**
 * Converts recorded MediaRecorder chunks into a clean, compact, universally playable data URL.
 * - Prefers audio/mp4 directly (plays natively on Safari/iOS, Chrome, Edge, Android, Firefox).
 * - When a browser only records audio/webm or audio/ogg (e.g. Firefox), converts short clips
 *   to compact 12kHz mono PCM WAV so iOS/macOS Safari recipients can also play them natively.
 */
export async function finalizeRecordedAudioDataUrl(
  chunks: Blob[],
  rawMimeType: string
): Promise<string | null> {
  const validChunks = chunks.filter((c) => c && c.size > 0);
  if (validChunks.length === 0) return null;

  const detectedRawMime = rawMimeType || validChunks[0]?.type || 'audio/mp4';
  const baseMime = detectedRawMime.split(';')[0].trim().toLowerCase() || 'audio/mp4';
  const blob = new Blob(validChunks, { type: detectedRawMime || baseMime });
  if (blob.size < 32) return null;

  const isWebmOrOgg = baseMime === 'audio/webm' || baseMime === 'audio/ogg';
  if (isWebmOrOgg && typeof window !== 'undefined') {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        try {
          const arr = await blob.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arr.slice(0));
          // Keep WAV below ~450 KB raw (~20s) so Firestore / state persistence stays compact
          if (decoded.duration > 0 && decoded.duration <= 22) {
            const wavBytes = encodeAudioBufferTo16BitMonoWav(decoded, 12000);
            const wavB64 = uint8ArrayToBase64(wavBytes);
            return `data:audio/wav;base64,${wavB64}`;
          }
        } finally {
          void ctx.close().catch(() => {});
        }
      }
    } catch {
      // Fallback to original container bytes below
    }
  }

  const arr = await blob.arrayBuffer();
  const bytes = new Uint8Array(arr);
  if (bytes.length < 32) return null;
  const cleanContainerMime = baseMime.startsWith('audio/') ? baseMime : 'audio/mp4';
  return `data:${cleanContainerMime};base64,${uint8ArrayToBase64(bytes)}`;
}

function parseAudioDataUrlToBlob(dataUrl: string): { blob: Blob; cleanMime: string; bytes: Uint8Array } | null {
  if (!dataUrl.startsWith('data:')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const meta = dataUrl.slice(5, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  if (!payload) return null;

  const isBase64 = /;base64/i.test(meta);
  const rawMime = meta.replace(/;base64/i, '').split(';')[0].trim().toLowerCase() || 'audio/mp4';
  const cleanMime = rawMime.startsWith('audio/') ? rawMime : 'audio/mp4';

  try {
    const bytes = isBase64
      ? base64ToUint8Array(payload)
      : new TextEncoder().encode(decodeURIComponent(payload));
    if (bytes.length === 0) return null;
    return {
      blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: cleanMime }),
      cleanMime,
      bytes,
    };
  } catch {
    return null;
  }
}

export interface VoicePlaybackHandle {
  stop: () => void;
}

/**
 * Plays a voice note reliably across Chrome, Safari/iOS, Firefox, and Edge.
 * - Synchronously converts data: URIs into Blob ObjectURLs inside the user gesture so Safari/Chrome never block or choke on ";codecs=".
 * - Automatically falls back to /api/media/telegram/...&format=mp3 for Safari when playing Telegram OGG voice notes.
 * - Automatically falls back to Web Audio API decodeAudioData if <audio>.play() hits a container error.
 */
export function startVoicePlayback(
  audioUrl: string,
  callbacks: {
    onEnded: () => void;
    onError: (reason: string) => void;
  }
): VoicePlaybackHandle {
  let stopped = false;
  let activeAudio: HTMLAudioElement | null = null;
  let activeObjectUrl: string | null = null;
  let activeSourceNode: AudioBufferSourceNode | null = null;
  let activeAudioCtx: AudioContext | null = null;

  const cleanup = () => {
    if (activeAudio) {
      try {
        activeAudio.onended = null;
        activeAudio.onerror = null;
        activeAudio.pause();
        activeAudio.removeAttribute('src');
        activeAudio.load();
      } catch {
        // ignore
      }
      activeAudio = null;
    }
    if (activeSourceNode) {
      try {
        activeSourceNode.onended = null;
        activeSourceNode.stop();
      } catch {
        // ignore
      }
      activeSourceNode = null;
    }
    if (activeAudioCtx) {
      void activeAudioCtx.close().catch(() => {});
      activeAudioCtx = null;
    }
    if (activeObjectUrl) {
      try {
        URL.revokeObjectURL(activeObjectUrl);
      } catch {
        // ignore
      }
      activeObjectUrl = null;
    }
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    cleanup();
  };

  const tryWebAudioFallback = async (rawBytes?: Uint8Array) => {
    if (stopped || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      cleanup();
      callbacks.onError('Audio playback is not supported in this browser.');
      return;
    }

    try {
      let arrBuf: ArrayBuffer;
      if (rawBytes) {
        arrBuf = rawBytes.slice().buffer;
      } else {
        const resp = await fetch(audioUrl);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        arrBuf = await resp.arrayBuffer();
      }
      if (stopped) return;

      const ctx = new AudioCtx();
      activeAudioCtx = ctx;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const decoded = await ctx.decodeAudioData(arrBuf);
      if (stopped) {
        cleanup();
        return;
      }
      const source = ctx.createBufferSource();
      source.buffer = decoded;
      source.connect(ctx.destination);
      activeSourceNode = source;
      source.onended = () => {
        if (!stopped) {
          stopped = true;
          cleanup();
          callbacks.onEnded();
        }
      };
      source.start(0);
    } catch {
      if (!stopped) {
        stopped = true;
        cleanup();
        callbacks.onError('Unable to play this voice note on this device.');
      }
    }
  };

  const parsedData = parseAudioDataUrlToBlob(audioUrl);
  let srcToPlay = audioUrl;
  if (parsedData) {
    activeObjectUrl = URL.createObjectURL(parsedData.blob);
    srcToPlay = activeObjectUrl;
  } else if (
    audioUrl.startsWith('/api/media/telegram/') &&
    /audio(?:%2F|\/)ogg/i.test(audioUrl) &&
    !/[?&]format=/i.test(audioUrl) &&
    typeof document !== 'undefined'
  ) {
    const probe = document.createElement('audio');
    const oggSupport = probe.canPlayType('audio/ogg; codecs="opus"');
    if (!oggSupport) {
      srcToPlay = `${audioUrl}${audioUrl.includes('?') ? '&' : '?'}format=mp3`;
    }
  }

  const audio = new Audio();
  activeAudio = audio;
  audio.preload = 'auto';
  audio.volume = 1;
  audio.muted = false;
  (audio as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
  audio.src = srcToPlay;

  let fallbackTriggered = false;
  const triggerFallback = () => {
    if (stopped || fallbackTriggered) return;
    fallbackTriggered = true;
    if (activeAudio) {
      try {
        activeAudio.onended = null;
        activeAudio.onerror = null;
        activeAudio.pause();
      } catch {
        // ignore
      }
      activeAudio = null;
    }
    void tryWebAudioFallback(parsedData?.bytes);
  };

  audio.onended = () => {
    if (!stopped) {
      stopped = true;
      cleanup();
      callbacks.onEnded();
    }
  };

  audio.onerror = () => {
    triggerFallback();
  };

  try {
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        triggerFallback();
      });
    }
  } catch {
    triggerFallback();
  }

  return { stop };
}
