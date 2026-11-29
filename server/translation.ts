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
  zh: 'Chinese',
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
};

export function normalizeLangCode(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase().replace(/_/g, '-');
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

  if (isPurelyNonTranslatable(safeText)) {
    return defaultResult;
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

    return await withTimeout(task, 15000, defaultResult);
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

  const ai = getGeminiClient();
  if (!ai) {
    return {
      text: safeText,
      translated: false,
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

    return await withTimeout(task, 15000, fallback);
  } catch (err) {
    console.warn('[translation] translateFromEnglishToLanguage fallback:', err);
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

  const keys = Object.keys(entries).slice(0, 100);
  for (const key of keys) {
    const val = String(entries[key] || '').slice(0, 600);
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

  const ai = getGeminiClient();
  if (!ai) {
    return result;
  }

  // Deduplicate identical source values before sending to Gemini
  const uniqueSources = Array.from(new Set(missingPairs.map((p) => p.source))).slice(0, 60);

  try {
    const translatedMap = await withTimeout<Record<string, string>>(
      (async () => {
        const numbered = uniqueSources.map((txt, idx) => ({ id: String(idx), text: txt }));
        const response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: [
            `Translate each UI label or short profile snippet from English into concise, natural ${langName} (${code}) suitable for a modern mobile social discovery web app.`,
            `Preserve emojis, numbers, and symbols like "·". Do NOT translate brand name "Grindr" or city/person proper names unless standard.`,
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
            setBoundedCache(uiStringCache, `${code}::${src}`, tr, 3000);
          }
        }
        return out;
      })(),
      15000,
      {}
    );

    for (const pair of missingPairs) {
      if (translatedMap[pair.source]) {
        result[pair.key] = translatedMap[pair.source];
      }
    }
  } catch (err) {
    console.warn('[translation] translateUiStringsBatch fallback:', err);
  }

  return result;
}
