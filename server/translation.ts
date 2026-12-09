import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const GEMINI_MODEL = 'gemini-3.1-flash-lite';

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = '';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

export function hasGeminiTranslationConfigured(): boolean {
  return Boolean(getGeminiClient());
}

export const SUPPORTED_LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  es: 'Spanish',
  fr: 'French',
  pt: 'Portuguese',
  de: 'German',
  it: 'Italian',
  nl: 'Dutch',
  ru: 'Russian',
  ar: 'Arabic',
  zh: 'Chinese (Simplified)',
  'zh-tw': 'Chinese (Traditional)',
  ja: 'Japanese',
  ko: 'Korean',
  hi: 'Hindi',
  tr: 'Turkish',
  pl: 'Polish',
  vi: 'Vietnamese',
  th: 'Thai',
  id: 'Indonesian',
  sv: 'Swedish',
  uk: 'Ukrainian',
  el: 'Greek',
  he: 'Hebrew',
  ro: 'Romanian',
  no: 'Norwegian',
  da: 'Danish',
  fi: 'Finnish',
  cs: 'Czech',
  hu: 'Hungarian',
  tl: 'Filipino (Tagalog)',
  ms: 'Malay',
  bn: 'Bengali',
  ur: 'Urdu',
  fa: 'Persian',
  sw: 'Swahili',
  hr: 'Croatian',
  sr: 'Serbian',
  bg: 'Bulgarian',
  sk: 'Slovak',
  ca: 'Catalan',
  af: 'Afrikaans',
  sq: 'Albanian',
  am: 'Amharic',
  hy: 'Armenian',
  az: 'Azerbaijani',
  eu: 'Basque',
  be: 'Belarusian',
  bs: 'Bosnian',
  my: 'Burmese',
  et: 'Estonian',
  ka: 'Georgian',
  gu: 'Gujarati',
  ht: 'Haitian Creole',
  ha: 'Hausa',
  is: 'Icelandic',
  ig: 'Igbo',
  ga: 'Irish',
  kn: 'Kannada',
  kk: 'Kazakh',
  km: 'Khmer',
  ku: 'Kurdish',
  lo: 'Lao',
  lv: 'Latvian',
  lt: 'Lithuanian',
  mk: 'Macedonian',
  ml: 'Malayalam',
  mr: 'Marathi',
  mn: 'Mongolian',
  ne: 'Nepali',
  ps: 'Pashto',
  pa: 'Punjabi',
  sl: 'Slovenian',
  so: 'Somali',
  ta: 'Tamil',
  te: 'Telugu',
  uz: 'Uzbek',
  cy: 'Welsh',
  xh: 'Xhosa',
  yo: 'Yoruba',
  zu: 'Zulu',
};

export function normalizeLangCode(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase().replace(/_/g, '-');
  if (!cleaned) return '';
  if (cleaned === 'zh-tw' || cleaned === 'zh-hk' || cleaned === 'zh-hant') {
    return 'zh-tw';
  }
  if (cleaned === 'fil') return 'tl';
  if (cleaned === 'iw') return 'he';
  if (cleaned === 'jw') return 'jv';
  const base = cleaned.split('-')[0];
  return /^[a-z]{2,3}$/.test(base) ? base : '';
}

export function getLanguageDisplayName(code?: string | null, fallbackName?: string): string {
  const norm = normalizeLangCode(code);
  if (!norm) return fallbackName || 'Unknown';
  return fallbackName?.trim() || SUPPORTED_LANGUAGE_NAMES[norm] || norm.toUpperCase();
}

export interface InboundTranslationResult {
  isEnglish: boolean;
  languageCode: string;
  languageName: string;
  englishText: string;
  translated: boolean;
}

const inboundCache = new Map<string, InboundTranslationResult>();
const outboundCache = new Map<string, string>();
const uiStringCache = new Map<string, string>();

function setBoundedCache<K, V>(map: Map<K, V>, key: K, val: V, maxEntries = 1000) {
  if (map.size >= maxEntries) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, val);
}

function isPurelyNonTranslatable(text: string): boolean {
  const stripped = text.trim();
  if (!stripped || stripped.length < 2) return true;
  if (/^https?:\/\/\S+$/i.test(stripped)) return true;
  // Pure digits, punctuation, whitespace, or emojis without letters
  if (!/\p{L}/u.test(stripped)) return true;
  return false;
}

const NON_ENGLISH_ASCII_HINT_RE =
  /\b(hola|gracias|buenas|buenos|cuanto|donde|estas|estoy|quiero|cita|precio|hermosa|guapa|porfa|bonjour|salut|merci|combien|comment|allez|vous|avec|pour|quoi|je|suis|obrigado|obrigada|tudo|bem|quanto|voce|guten|danke|wie|geht|hallo|ciao|grazie|prego|selamat|terima|kasih|czesc|dziekuje|privet|spasibo|merhaba|nasilsin)\b/i;

const ENGLISH_COMMON_WORD_RE =
  /\b(hi|hey|hello|yo|sup|how|what|when|where|who|why|are|is|am|you|your|me|my|we|i|im|i'm|can|could|would|will|yes|no|yeah|yep|nah|ok|okay|please|pls|plz|thanks|thank|much|free|available|tonight|today|now|here|location|addr|address|rate|rates|price|hour|hr|hrs|min|mins|incall|outcall|meet|meeting|book|booking|support|help|test|good|great|nice|hot|cute|sexy|pic|pics|photo|photos|video|send|cash|venmo|zelle|card|pay|payment|paid|real|verified|wait|waiting|come|coming|soon|minutes|time|open|close|closed|looking|interested|around|near|nearby|hotel|place|room|door|ready|there|still|down|want|need|tell|let|see|check|know|sure|sorry|love|babe|baby|handsome|gorgeous|dm|text|call|reply|msg|message|asap|fast)\b/i;

function isLikelyFastEnglish(text: string, hintNorm: string): boolean {
  if (hintNorm && hintNorm !== 'en') return false;
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 600) return false;
  // Strip emojis, variation selectors, and common smart punctuation before checking ASCII-only
  const withoutEmoji = trimmed
    .replace(/[\u200D\uFE0F]/g, '')
    .replace(/[\u2018\u2019\u201C\u201D\u2013\u2014\u2026]/g, "'")
    .replace(/\p{Extended_Pictographic}/gu, '');
  if (/[^\x00-\x7F]/.test(withoutEmoji)) return false;
  if (NON_ENGLISH_ASCII_HINT_RE.test(withoutEmoji)) return false;
  if (ENGLISH_COMMON_WORD_RE.test(withoutEmoji)) return true;
  // Short alphanumeric phrases/greetings (e.g. "120?", "on my way") without foreign markers
  return withoutEmoji.length <= 28;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function toGtxLangCode(code: string): string {
  if (code === 'zh-tw') return 'zh-TW';
  if (code === 'zh') return 'zh-CN';
  return code;
}

async function translateSingleViaPublicFallback(
  text: string,
  targetLangCode: string,
  sourceLangCode = 'en'
): Promise<string | null> {
  const trimmed = text.trim();
  if (!trimmed || isPurelyNonTranslatable(trimmed)) return text;

  const tl = toGtxLangCode(targetLangCode);
  const sl = sourceLangCode === 'auto' ? 'auto' : toGtxLangCode(sourceLangCode);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);

  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
      sl
    )}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0',
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
    const combined = (data[0] as unknown[])
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('');
    return combined.trim() || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function translateBatchViaPublicFallback(
  sources: string[],
  targetLangCode: string
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const concurrency = 6;
  let index = 0;

  async function worker() {
    while (index < sources.length) {
      const i = index++;
      const src = sources[i];
      if (!src) continue;
      const translated = await translateSingleViaPublicFallback(src, targetLangCode, 'en');
      if (translated && translated !== src) {
        out[src] = translated;
        setBoundedCache(uiStringCache, `${targetLangCode}::${src}`, translated, 5000);
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, sources.length) }, () => worker());
  await Promise.all(workers);
  return out;
}

export async function detectAndTranslateToEnglish(
  rawText: string,
  hintLangCode?: string
): Promise<InboundTranslationResult> {
  const safeText = String(rawText || '').slice(0, 4000);
  const hintNorm = normalizeLangCode(hintLangCode);

  const defaultResult: InboundTranslationResult = {
    isEnglish: !hintNorm || hintNorm === 'en',
    languageCode: hintNorm || 'en',
    languageName: getLanguageDisplayName(hintNorm || 'en'),
    englishText: safeText,
    translated: false,
  };

  if (isPurelyNonTranslatable(safeText) || isLikelyFastEnglish(safeText, hintNorm)) {
    return {
      isEnglish: true,
      languageCode: 'en',
      languageName: 'English',
      englishText: safeText,
      translated: false,
    };
  }

  const cacheKey = `${hintNorm || 'auto'}::${safeText}`;
  const hit = inboundCache.get(cacheKey);
  if (hit) return hit;

  const ai = getGeminiClient();
  if (!ai) {
    return defaultResult;
  }

  try {
    const task = (async (): Promise<InboundTranslationResult> => {
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: [
          `Detect the language of the following message and translate it into natural English if it is not already English.`,
          hintNorm && hintNorm !== 'en'
            ? `Hint: the visitor's active browser/region language preference is "${getLanguageDisplayName(hintNorm)} (${hintNorm})". Use this hint only if the message is short/ambiguous.`
            : '',
          `Preserve emojis, line breaks, formatting, names, and numbers.`,
          `If the message is already in English, set isEnglish=true, languageCode="en", languageName="English", and return the original text unchanged in englishText.`,
          `Message:\n"""\n${safeText}\n"""`,
        ]
          .filter(Boolean)
          .join('\n'),
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              isEnglish: { type: Type.BOOLEAN },
              languageCode: { type: Type.STRING },
              languageName: { type: Type.STRING },
              englishText: { type: Type.STRING },
            },
            required: ['isEnglish', 'languageCode', 'languageName', 'englishText'],
          },
        },
      });

      const rawJson = response.text || '';
      if (!rawJson) return defaultResult;
      const parsed = JSON.parse(rawJson) as {
        isEnglish?: boolean;
        languageCode?: string;
        languageName?: string;
        englishText?: string;
      };

      const code = normalizeLangCode(parsed.languageCode) || (parsed.isEnglish ? 'en' : hintNorm || 'en');
      const isEnglish = Boolean(parsed.isEnglish) || code === 'en';
      const englishText =
        typeof parsed.englishText === 'string' && parsed.englishText.trim()
          ? parsed.englishText.trim()
          : safeText;

      const result: InboundTranslationResult = {
        isEnglish,
        languageCode: isEnglish ? 'en' : code,
        languageName: getLanguageDisplayName(isEnglish ? 'en' : code, parsed.languageName),
        englishText: isEnglish ? safeText : englishText,
        translated: !isEnglish && englishText.toLowerCase() !== safeText.trim().toLowerCase(),
      };
      setBoundedCache(inboundCache, cacheKey, result);
      return result;
    })();

    return await withTimeout(task, 4200, defaultResult);
  } catch (err) {
    console.warn('[translation] detectAndTranslateToEnglish fallback:', err);
    return defaultResult;
  }
}

export async function translateFromEnglishToLanguage(
  rawText: string,
  targetLangCode: string,
  targetLangName?: string
): Promise<{ text: string; translated: boolean; languageCode: string; languageName: string }> {
  const safeText = String(rawText || '').slice(0, 4000);
  const code = normalizeLangCode(targetLangCode);
  const langName = getLanguageDisplayName(code || 'en', targetLangName);

  if (!code || code === 'en' || isPurelyNonTranslatable(safeText)) {
    return {
      text: safeText,
      translated: false,
      languageCode: code || 'en',
      languageName: langName,
    };
  }

  const cacheKey = `${code}::${safeText}`;
  const cached = outboundCache.get(cacheKey);
  if (cached) {
    return {
      text: cached,
      translated: true,
      languageCode: code,
      languageName: langName,
    };
  }

  const fallback = {
    text: safeText,
    translated: false,
    languageCode: code,
    languageName: langName,
  };

  const ai = getGeminiClient();
  if (!ai) {
    const publicTr = await translateSingleViaPublicFallback(safeText, code, 'en');
    if (publicTr && publicTr !== safeText) {
      setBoundedCache(outboundCache, cacheKey, publicTr);
      return {
        text: publicTr,
        translated: true,
        languageCode: code,
        languageName: langName,
      };
    }
    return fallback;
  }

  try {
    const task = (async () => {
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: [
          `Translate the following message from English into ${langName} (ISO code: ${code}).`,
          `Requirements:`,
          `- Match the friendly, direct, natural conversational tone of the original message.`,
          `- Preserve all emojis, line breaks, markdown formatting (**bold**, ### headings, bullet points), URLs, and currency amounts/durations (e.g. 30mins, $120, 1hr).`,
          `- Keep proper names untranslated.`,
          `- Return ONLY JSON with field "translatedText".`,
          `Message:\n"""\n${safeText}\n"""`,
        ].join('\n'),
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              translatedText: { type: Type.STRING },
            },
            required: ['translatedText'],
          },
        },
      });

      const rawJson = response.text || '';
      if (!rawJson) return fallback;
      const parsed = JSON.parse(rawJson) as { translatedText?: string };
      const translatedText =
        typeof parsed.translatedText === 'string' && parsed.translatedText.trim()
          ? parsed.translatedText.trim()
          : '';
      if (!translatedText) return fallback;

      setBoundedCache(outboundCache, cacheKey, translatedText);
      return {
        text: translatedText,
        translated: true,
        languageCode: code,
        languageName: langName,
      };
    })();

    const res = await withTimeout(task, 5000, fallback);
    if (!res.translated) {
      const publicTr = await translateSingleViaPublicFallback(safeText, code, 'en');
      if (publicTr && publicTr !== safeText) {
        setBoundedCache(outboundCache, cacheKey, publicTr);
        return {
          text: publicTr,
          translated: true,
          languageCode: code,
          languageName: langName,
        };
      }
    }
    return res;
  } catch (err) {
    console.warn('[translation] translateFromEnglishToLanguage fallback:', err);
    const publicTr = await translateSingleViaPublicFallback(safeText, code, 'en');
    if (publicTr && publicTr !== safeText) {
      setBoundedCache(outboundCache, cacheKey, publicTr);
      return {
        text: publicTr,
        translated: true,
        languageCode: code,
        languageName: langName,
      };
    }
    return fallback;
  }
}

export async function translateUiStringsBatch(
  entries: Record<string, string>,
  targetLangCode: string,
  targetLangName?: string
): Promise<Record<string, string>> {
  const code = normalizeLangCode(targetLangCode);
  if (!code || code === 'en' || !entries || typeof entries !== 'object') {
    return entries || {};
  }

  const langName = getLanguageDisplayName(code, targetLangName);
  const result: Record<string, string> = {};
  const missingPairs: Array<{ key: string; source: string }> = [];

  const keys = Object.keys(entries).slice(0, 120);
  for (const key of keys) {
    const val = String(entries[key] || '').slice(0, 4000);
    if (!val || isPurelyNonTranslatable(val)) {
      result[key] = val;
      continue;
    }
    const cacheKey = `${code}::${val}`;
    const hit = uiStringCache.get(cacheKey);
    if (hit) {
      result[key] = hit;
    } else {
      result[key] = val;
      missingPairs.push({ key, source: val });
    }
  }

  if (missingPairs.length === 0) {
    return result;
  }

  // Deduplicate identical source values before sending to translator
  const uniqueSources = Array.from(new Set(missingPairs.map((p) => p.source))).slice(0, 75);
  const ai = getGeminiClient();
  let translatedMap: Record<string, string> = {};

  if (ai) {
    try {
      translatedMap = await withTimeout<Record<string, string>>(
        (async () => {
          const numbered = uniqueSources.map((txt, idx) => ({ id: String(idx), text: txt }));
          const response = await ai.models.generateContent({
            model: GEMINI_MODEL,
            contents: [
              `Translate each UI label, button, heading, review, or full profile description from English into natural, fluent ${langName} (code: ${code}) suitable for a modern mobile social discovery web app.`,
              `Rules:`,
              `- Translate multi-paragraph descriptions completely and naturally without summarizing or omitting any lines.`,
              `- Preserve ALL emojis, line breaks (\\n), bullet points (•, ✔️, ✅), numbers, durations, currency amounts ($), and symbols like "·" or "|".`,
              `- Do NOT translate the brand name "Grindr", "www.grindr.site", email addresses, or person/city proper names unless standard.`,
              `Items:\n${JSON.stringify(numbered)}`,
            ].join('\n'),
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  items: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        text: { type: Type.STRING },
                      },
                      required: ['id', 'text'],
                    },
                  },
                },
                required: ['items'],
              },
            },
          });

          const rawJson = response.text || '';
          if (!rawJson) return {};
          const parsed = JSON.parse(rawJson) as {
            items?: Array<{ id?: string; text?: string }>;
          };
          const out: Record<string, string> = {};
          for (const item of parsed.items || []) {
            const idx = Number(item.id);
            if (Number.isInteger(idx) && idx >= 0 && idx < uniqueSources.length && item.text?.trim()) {
              const src = uniqueSources[idx];
              const tr = item.text.trim();
              out[src] = tr;
              setBoundedCache(uiStringCache, `${code}::${src}`, tr, 5000);
            }
          }
          return out;
        })(),
        22000,
        {}
      );
    } catch (err) {
      console.warn('[translation] translateUiStringsBatch Gemini fallback:', err);
    }
  }

  // Fallback for any sources not translated by Gemini (e.g. missing GEMINI_API_KEY, timeout, or partial response)
  const stillMissing = uniqueSources.filter((src) => !translatedMap[src]);
  if (stillMissing.length > 0) {
    try {
      const publicTranslations = await translateBatchViaPublicFallback(stillMissing, code);
      Object.assign(translatedMap, publicTranslations);
    } catch (err) {
      console.warn('[translation] translateBatchViaPublicFallback warning:', err);
    }
  }

  for (const pair of missingPairs) {
    if (translatedMap[pair.source]) {
      result[pair.key] = translatedMap[pair.source];
    }
  }

  return result;
}
