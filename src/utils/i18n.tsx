import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { translateBatchViaServer } from './chatSync';

export interface LanguageOption {
  code: string;
  label: string;
  nativeName: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: 'en', label: 'English', nativeName: 'English' },
  { code: 'es', label: 'Spanish', nativeName: 'Español' },
  { code: 'fr', label: 'French', nativeName: 'Français' },
  { code: 'pt', label: 'Portuguese', nativeName: 'Português' },
  { code: 'de', label: 'German', nativeName: 'Deutsch' },
  { code: 'it', label: 'Italian', nativeName: 'Italiano' },
  { code: 'nl', label: 'Dutch', nativeName: 'Nederlands' },
  { code: 'ru', label: 'Russian', nativeName: 'Русский' },
  { code: 'ar', label: 'Arabic', nativeName: 'العربية' },
  { code: 'zh', label: 'Chinese', nativeName: '中文' },
  { code: 'ja', label: 'Japanese', nativeName: '日本語' },
  { code: 'ko', label: 'Korean', nativeName: '한국어' },
  { code: 'hi', label: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'tr', label: 'Turkish', nativeName: 'Türkçe' },
  { code: 'pl', label: 'Polish', nativeName: 'Polski' },
  { code: 'vi', label: 'Vietnamese', nativeName: 'Tiếng Việt' },
  { code: 'th', label: 'Thai', nativeName: 'ไทย' },
  { code: 'id', label: 'Indonesian', nativeName: 'Bahasa Indonesia' },
];

export const COUNTRY_TO_LANG: Record<string, string> = {
  es: 'es',
  mx: 'es',
  ar: 'es',
  co: 'es',
  cl: 'es',
  pe: 'es',
  ve: 'es',
  ec: 'es',
  gt: 'es',
  cu: 'es',
  bo: 'es',
  do: 'es',
  hn: 'es',
  py: 'es',
  sv: 'es',
  ni: 'es',
  cr: 'es',
  pa: 'es',
  uy: 'es',
  pr: 'es',
  fr: 'fr',
  be: 'fr',
  ch: 'fr',
  mc: 'fr',
  sn: 'fr',
  ci: 'fr',
  cm: 'fr',
  ma: 'fr',
  dz: 'fr',
  tn: 'fr',
  br: 'pt',
  pt: 'pt',
  ao: 'pt',
  mz: 'pt',
  de: 'de',
  at: 'de',
  it: 'it',
  sm: 'it',
  nl: 'nl',
  ru: 'ru',
  by: 'ru',
  kz: 'ru',
  ua: 'uk',
  sa: 'ar',
  ae: 'ar',
  eg: 'ar',
  qa: 'ar',
  kw: 'ar',
  om: 'ar',
  bh: 'ar',
  jo: 'ar',
  lb: 'ar',
  cn: 'zh',
  tw: 'zh',
  hk: 'zh',
  jp: 'ja',
  kr: 'ko',
  in: 'hi',
  tr: 'tr',
  pl: 'pl',
  vn: 'vi',
  th: 'th',
  id: 'id',
  se: 'sv',
  gr: 'el',
  il: 'he',
  ro: 'ro',
};

const LANG_NAMES: Record<string, string> = Object.fromEntries(
  LANGUAGE_OPTIONS.map((o) => [o.code, o.label])
);

export function normalizeClientLangCode(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const base = raw.trim().toLowerCase().replace(/_/g, '-').split('-')[0];
  return /^[a-z]{2,3}$/.test(base) ? base : '';
}

export function getClientLanguageName(code?: string | null): string {
  const norm = normalizeClientLangCode(code);
  if (!norm) return 'English';
  return LANG_NAMES[norm] || norm.toUpperCase();
}

// Instant offline dictionary for core UI chrome across common languages
const STATIC_UI_DICTIONARY: Record<string, Record<string, string>> = {
  es: {
    Home: 'Inicio',
    'Live Radar': 'Radar en vivo',
    Filters: 'Filtros',
    UNLIMITED: 'ILIMITADO',
    'Live Profiles': 'Perfiles en vivo',
    active: 'activos',
    All: 'Todos',
    Female: 'Mujeres',
    Gay: 'Gay',
    Massage: 'Masaje',
    Trans: 'Trans',
    Nearby: 'Cerca',
    'Enable GPS': 'Activar GPS',
    'Ghost Mode Active': 'Modo Fantasma activo',
    'FEMALE ESCORTS': 'ESCORT FEMENINAS',
    'GAY PROFILES': 'PERFILES GAY',
    'MASSAGE THERAPISTS': 'MASAJISTAS',
    'TRANS ESCORTS & PROFILES': 'PERFILES TRANS',
    'Click to drop down and view profiles': 'Toca para desplegar y ver perfiles',
    'Click to collapse section': 'Toca para contraer la sección',
    Expand: 'Desplegar',
    Collapse: 'Contraer',
    'Private Chat': 'Chat Privado',
    Starred: 'Destacados',
    Profile: 'Perfil',
    'Photo Verified': 'Foto Verificada',
    VIP: 'VIP',
    Featured: 'Destacado',
    'Member since': 'Miembro desde',
    'Online now': 'En línea ahora',
    'In Session': 'En sesión',
    Offline: 'Desconectado',
    'About Me': 'Sobre mí',
    Rates: 'Tarifas',
    Stats: 'Medidas',
    'Looking For': 'Buscando',
    Tribes: 'Tribus',
    Reviews: 'Reseñas',
    'Message Now': 'Enviar Mensaje',
    'Tap photo for next': 'Toca la foto para la siguiente',
    'Select Chat': 'Elige un chat',
    'Active Chats': 'Chats Activos',
    'New Chat': 'Nuevo Chat',
    'My Profile': 'Mi Perfil',
    'Log Out': 'Cerrar sesión',
    Language: 'Idioma',
    Auto: 'Automático',
  },
  fr: {
    Home: 'Accueil',
    'Live Radar': 'Radar en direct',
    Filters: 'Filtres',
    UNLIMITED: 'ILLIMITÉ',
    'Live Profiles': 'Profils en direct',
    active: 'actifs',
    All: 'Tous',
    Female: 'Femmes',
    Gay: 'Gay',
    Massage: 'Massage',
    Trans: 'Trans',
    Nearby: 'À proximité',
    'Enable GPS': 'Activer le GPS',
    'Ghost Mode Active': 'Mode Fantôme actif',
    'FEMALE ESCORTS': 'ESCORTES FEMMES',
    'GAY PROFILES': 'PROFILS GAY',
    'MASSAGE THERAPISTS': 'MASSOTHÉRAPEUTES',
    'TRANS ESCORTS & PROFILES': 'PROFILS TRANS',
    'Click to drop down and view profiles': 'Appuyez pour afficher les profils',
    'Click to collapse section': 'Appuyez pour réduire la section',
    Expand: 'Afficher',
    Collapse: 'Réduire',
    'Private Chat': 'Chat Privé',
    Starred: 'Favoris',
    Profile: 'Profil',
    'Photo Verified': 'Photo Vérifiée',
    VIP: 'VIP',
    Featured: 'En Vedette',
    'Member since': 'Membre depuis',
    'Online now': 'En ligne',
    'In Session': 'En séance',
    Offline: 'Hors ligne',
    'About Me': 'À propos',
    Rates: 'Tarifs',
    Stats: 'Mensurations',
    'Looking For': 'Recherche',
    Tribes: 'Tribus',
    Reviews: 'Avis',
    'Message Now': 'Envoyer un message',
    'Tap photo for next': 'Touchez la photo pour la suivante',
    'Select Chat': 'Choisir une discussion',
    'Active Chats': 'Discussions actives',
    'New Chat': 'Nouvelle discussion',
    'My Profile': 'Mon Profil',
    'Log Out': 'Déconnexion',
    Language: 'Langue',
    Auto: 'Auto',
  },
  pt: {
    Home: 'Início',
    'Live Radar': 'Radar ao vivo',
    Filters: 'Filtros',
    UNLIMITED: 'ILIMITADO',
    'Live Profiles': 'Perfis ao vivo',
    active: 'ativos',
    All: 'Todos',
    Female: 'Mulheres',
    Gay: 'Gay',
    Massage: 'Massagem',
    Trans: 'Trans',
    Nearby: 'Próximos',
    'Enable GPS': 'Ativar GPS',
    'Ghost Mode Active': 'Modo Fantasma ativo',
    'FEMALE ESCORTS': 'ACOMPANHANTES FEMININAS',
    'GAY PROFILES': 'PERFIS GAY',
    'MASSAGE THERAPISTS': 'MASSAGISTAS',
    'TRANS ESCORTS & PROFILES': 'PERFIS TRANS',
    'Click to drop down and view profiles': 'Toque para expandir e ver perfis',
    'Click to collapse section': 'Toque para recolher a seção',
    Expand: 'Expandir',
    Collapse: 'Recolher',
    'Private Chat': 'Chat Privado',
    Starred: 'Favoritos',
    Profile: 'Perfil',
    'Photo Verified': 'Foto Verificada',
    VIP: 'VIP',
    Featured: 'Destaque',
    'Member since': 'Membro desde',
    'Online now': 'Online agora',
    'In Session': 'Em sessão',
    Offline: 'Offline',
    'About Me': 'Sobre mim',
    Rates: 'Valores',
    Stats: 'Medidas',
    'Looking For': 'Procurando',
    Tribes: 'Tribos',
    Reviews: 'Avaliações',
    'Message Now': 'Enviar Mensagem',
    'Tap photo for next': 'Toque na foto para a próxima',
    'Select Chat': 'Selecionar conversa',
    'Active Chats': 'Conversas ativas',
    'New Chat': 'Nova conversa',
    'My Profile': 'Meu Perfil',
    'Log Out': 'Sair',
    Language: 'Idioma',
    Auto: 'Automático',
  },
  de: {
    Home: 'Startseite',
    'Live Radar': 'Live-Radar',
    Filters: 'Filter',
    UNLIMITED: 'UNBEGRENZT',
    'Live Profiles': 'Live-Profile',
    active: 'aktiv',
    All: 'Alle',
    Female: 'Damen',
    Gay: 'Gay',
    Massage: 'Massage',
    Trans: 'Trans',
    Nearby: 'In der Nähe',
    'Enable GPS': 'GPS aktivieren',
    'Ghost Mode Active': 'Geistermodus aktiv',
    'FEMALE ESCORTS': 'DAMEN ESCORTS',
    'GAY PROFILES': 'GAY PROFILE',
    'MASSAGE THERAPISTS': 'MASSEURE',
    'TRANS ESCORTS & PROFILES': 'TRANS PROFILE',
    'Click to drop down and view profiles': 'Tippen, um Profile anzuzeigen',
    'Click to collapse section': 'Tippen, um Bereich einzuklappen',
    Expand: 'Öffnen',
    Collapse: 'Schließen',
    'Private Chat': 'Privater Chat',
    Starred: 'Favoriten',
    Profile: 'Profil',
    'Photo Verified': 'Foto Verifiziert',
    VIP: 'VIP',
    Featured: 'Empfohlen',
    'Member since': 'Mitglied seit',
    'Online now': 'Jetzt online',
    'In Session': 'In Sitzung',
    Offline: 'Offline',
    'About Me': 'Über mich',
    Rates: 'Preise',
    Stats: 'Daten',
    'Looking For': 'Suche nach',
    Tribes: 'Kategorien',
    Reviews: 'Bewertungen',
    'Message Now': 'Nachricht senden',
    'Tap photo for next': 'Foto tippen für nächstes Bild',
    'Select Chat': 'Chat auswählen',
    'Active Chats': 'Aktive Chats',
    'New Chat': 'Neuer Chat',
    'My Profile': 'Mein Profil',
    'Log Out': 'Abmelden',
    Language: 'Sprache',
    Auto: 'Auto',
  },
  it: {
    Home: 'Home',
    'Live Radar': 'Radar dal vivo',
    Filters: 'Filtri',
    UNLIMITED: 'ILLIMITATO',
    'Live Profiles': 'Profili dal vivo',
    active: 'attivi',
    All: 'Tutti',
    Female: 'Donne',
    Gay: 'Gay',
    Massage: 'Massaggi',
    Trans: 'Trans',
    Nearby: 'Vicini',
    'Enable GPS': 'Attiva GPS',
    'Ghost Mode Active': 'Modalità Fantasma attiva',
    'FEMALE ESCORTS': 'ESCORT DONNE',
    'GAY PROFILES': 'PROFILI GAY',
    'MASSAGE THERAPISTS': 'MASSAGGIATORI',
    'TRANS ESCORTS & PROFILES': 'PROFILI TRANS',
    'Click to drop down and view profiles': 'Tocca per aprire e vedere i profili',
    'Click to collapse section': 'Tocca per chiudere la sezione',
    Expand: 'Apri',
    Collapse: 'Chiudi',
    'Private Chat': 'Chat Privata',
    Starred: 'Preferiti',
    Profile: 'Profilo',
    'Photo Verified': 'Foto Verificata',
    VIP: 'VIP',
    Featured: 'In Evidenza',
    'Member since': 'Membro dal',
    'Online now': 'Online ora',
    'In Session': 'In sessione',
    Offline: 'Offline',
    'About Me': 'Su di me',
    Rates: 'Tariffe',
    Stats: 'Dettagli',
    'Looking For': 'Cerco',
    Tribes: 'Categorie',
    Reviews: 'Recensioni',
    'Message Now': 'Scrivi ora',
    'Tap photo for next': 'Tocca la foto per la successiva',
    'Select Chat': 'Seleziona chat',
    'Active Chats': 'Chat attive',
    'New Chat': 'Nuova chat',
    'My Profile': 'Il mio profilo',
    'Log Out': 'Esci',
    Language: 'Lingua',
    Auto: 'Auto',
  },
  nl: {
    Home: 'Home',
    'Live Radar': 'Live Radar',
    Filters: 'Filters',
    UNLIMITED: 'ONBEPERKT',
    'Live Profiles': 'Live Profielen',
    active: 'actief',
    All: 'Alles',
    Nearby: 'Dichtbij',
    'Photo Verified': 'Foto Geverifieerd',
    Featured: 'Uitgelicht',
    'Member since': 'Lid sinds',
    'Online now': 'Nu online',
    'Message Now': 'Stuur bericht',
    'Tap photo for next': 'Tik op foto voor volgende',
    Language: 'Taal',
    Auto: 'Auto',
  },
  ru: {
    Home: 'Главная',
    'Live Radar': 'Онлайн радар',
    Filters: 'Фильтры',
    UNLIMITED: 'БЕЗЛИМИТ',
    'Live Profiles': 'Анкеты онлайн',
    active: 'онлайн',
    All: 'Все',
    Nearby: 'Рядом',
    'Photo Verified': 'Фото проверено',
    VIP: 'VIP',
    Featured: 'Топ',
    'Member since': 'На сайте с',
    'Online now': 'Сейчас в сети',
    'In Session': 'На встрече',
    'Message Now': 'Написать',
    'Tap photo for next': 'Нажмите на фото для следующего',
    Language: 'Язык',
    Auto: 'Авто',
  },
  ar: {
    Home: 'الرئيسية',
    'Live Radar': 'الرادار المباشر',
    Filters: 'تصفية',
    'Live Profiles': 'الملفات المتصلة',
    active: 'نشط',
    All: 'الكل',
    Nearby: 'بالقرب منك',
    'Photo Verified': 'صورة موثقة',
    Featured: 'مميز',
    'Member since': 'عضو منذ',
    'Online now': 'متصل الآن',
    'Message Now': 'مراسلة الآن',
    'Tap photo for next': 'اضغط على الصورة للتالي',
    Language: 'اللغة',
    Auto: 'تلقائي',
  },
  zh: {
    Home: '首页',
    'Live Radar': '实时雷达',
    Filters: '筛选',
    UNLIMITED: '无限版',
    'Live Profiles': '在线资料',
    active: '在线',
    All: '全部',
    Nearby: '附近',
    'Photo Verified': '照片已认证',
    VIP: 'VIP',
    Featured: '精选',
    'Member since': '加入于',
    'Online now': '当前在线',
    'In Session': '服务中',
    'Message Now': '立即发消息',
    'Tap photo for next': '点击照片查看下一张',
    Language: '语言',
    Auto: '自动',
  },
  ja: {
    Home: 'ホーム',
    'Live Radar': 'ライブレーダー',
    Filters: 'フィルター',
    'Live Profiles': 'オンラインプロフィール',
    active: 'オンライン',
    All: 'すべて',
    Nearby: '近く',
    'Photo Verified': '写真認証済み',
    Featured: '注目',
    'Member since': '登録',
    'Online now': 'オンライン中',
    'Message Now': 'メッセージを送る',
    'Tap photo for next': '写真をタップで次へ',
    Language: '言語',
    Auto: '自動',
  },
  ko: {
    Home: '홈',
    'Live Radar': '실시간 레이더',
    Filters: '필터',
    'Live Profiles': '실시간 프로필',
    active: '접속 중',
    All: '전체',
    Nearby: '내 주변',
    'Photo Verified': '사진 인증됨',
    Featured: '추천',
    'Member since': '가입일',
    'Online now': '현재 접속 중',
    'Message Now': '메시지 보내기',
    'Tap photo for next': '사진을 탭하여 다음 보기',
    Language: '언어',
    Auto: '자동',
  },
  tr: {
    Home: 'Ana Sayfa',
    'Live Radar': 'Canlı Radar',
    Filters: 'Filtreler',
    'Live Profiles': 'Canlı Profiller',
    active: 'aktif',
    All: 'Tümü',
    Nearby: 'Yakında',
    'Photo Verified': 'Fotoğraf Onaylı',
    Featured: 'Öne Çıkan',
    'Member since': 'Üyelik',
    'Online now': 'Şimdi Çevrimiçi',
    'Message Now': 'Mesaj Gönder',
    'Tap photo for next': 'Sonraki için fotoğrafa dokun',
    Language: 'Dil',
    Auto: 'Otomatik',
  },
};

const USER_LANG_PREF_KEY = 'grindr_user_lang_pref';
const CACHE_STORAGE_PREFIX = 'grindr_i18n_cache_v1_';

function loadCachedLangDict(lang: string): Record<string, string> {
  if (typeof window === 'undefined' || !lang || lang === 'en') return {};
  try {
    const raw = localStorage.getItem(`${CACHE_STORAGE_PREFIX}${lang}`);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveCachedLangDict(lang: string, dict: Record<string, string>) {
  if (typeof window === 'undefined' || !lang || lang === 'en') return;
  try {
    const entries = Object.entries(dict).slice(-250);
    localStorage.setItem(`${CACHE_STORAGE_PREFIX}${lang}`, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore quota
  }
}

interface TranslationContextValue {
  langPref: string; // 'auto' or explicit ISO code
  language: string; // resolved ISO code ('en', 'es', ...)
  languageName: string;
  countryCode: string | null;
  setLangPref: (pref: string) => void;
  setDetectedCountryCode: (countryCode: string) => void;
  t: (englishText: string) => string;
  requestTranslations: (texts: string[]) => void;
}

const TranslationContext = createContext<TranslationContextValue>({
  langPref: 'auto',
  language: 'en',
  languageName: 'English',
  countryCode: null,
  setLangPref: () => {},
  setDetectedCountryCode: () => {},
  t: (text: string) => text,
  requestTranslations: () => {},
});

function detectBrowserPreferredLang(): string {
  if (typeof navigator === 'undefined') return '';
  const list = Array.isArray(navigator.languages) && navigator.languages.length > 0
    ? navigator.languages
    : [navigator.language];
  for (const raw of list) {
    const norm = normalizeClientLangCode(raw);
    if (norm && norm !== 'en') return norm;
    if (norm === 'en') return 'en';
  }
  return '';
}

export const TranslationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [langPref, setLangPrefState] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(USER_LANG_PREF_KEY);
      return saved || 'auto';
    } catch {
      return 'auto';
    }
  });
  const [countryCode, setCountryCode] = useState<string | null>(null);
  const [dynamicDict, setDynamicDict] = useState<Record<string, string>>({});
  const pendingQueueRef = useRef<Set<string>>(new Set());
  const inFlightRef = useRef<Set<string>>(new Set());
  const flushTimerRef = useRef<number | null>(null);

  const browserLang = useMemo(() => detectBrowserPreferredLang(), []);

  // Resolve active display language from explicit user override -> browser non-English preference -> geolocation country -> 'en'
  const language = useMemo(() => {
    if (langPref && langPref !== 'auto') {
      return normalizeClientLangCode(langPref) || 'en';
    }
    if (browserLang && browserLang !== 'en') {
      return browserLang;
    }
    if (countryCode) {
      const cc = countryCode.trim().toLowerCase();
      if (COUNTRY_TO_LANG[cc]) {
        return COUNTRY_TO_LANG[cc];
      }
    }
    return 'en';
  }, [langPref, browserLang, countryCode]);

  const languageName = useMemo(() => getClientLanguageName(language), [language]);

  const setLangPref = useCallback((pref: string) => {
    const clean = pref === 'auto' ? 'auto' : normalizeClientLangCode(pref) || 'auto';
    setLangPrefState(clean);
    try {
      localStorage.setItem(USER_LANG_PREF_KEY, clean);
    } catch {
      // ignore
    }
  }, []);

  const setDetectedCountryCode = useCallback((cc: string) => {
    const clean = String(cc || '').trim().toLowerCase();
    if (/^[a-z]{2}$/.test(clean)) {
      setCountryCode(clean);
    }
  }, []);

  // Load cached translations whenever language switches
  useEffect(() => {
    pendingQueueRef.current.clear();
    inFlightRef.current.clear();
    if (language === 'en') {
      setDynamicDict({});
    } else {
      setDynamicDict(loadCachedLangDict(language));
    }

    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
      document.documentElement.dir = language === 'ar' || language === 'he' ? 'rtl' : 'ltr';
    }
  }, [language]);

  const flushBatch = useCallback(
    async (targetLang: string) => {
      if (targetLang === 'en' || pendingQueueRef.current.size === 0) return;
      const batch = Array.from(pendingQueueRef.current).slice(0, 45);
      for (const item of batch) {
        pendingQueueRef.current.delete(item);
        inFlightRef.current.add(item);
      }

      const payload: Record<string, string> = {};
      batch.forEach((str, idx) => {
        payload[`k${idx}`] = str;
      });

      try {
        const translated = await translateBatchViaServer(
          payload,
          targetLang,
          getClientLanguageName(targetLang)
        );
        if (translated) {
          setDynamicDict((prev) => {
            const next = { ...prev };
            let changed = false;
            batch.forEach((src, idx) => {
              const val = translated[`k${idx}`];
              if (val && val !== src) {
                next[src] = val;
                changed = true;
              }
            });
            if (changed) {
              saveCachedLangDict(targetLang, next);
              return next;
            }
            return prev;
          });
        }
      } finally {
        for (const item of batch) {
          inFlightRef.current.delete(item);
        }
        if (pendingQueueRef.current.size > 0) {
          flushTimerRef.current = window.setTimeout(() => {
            void flushBatch(targetLang);
          }, 120);
        }
      }
    },
    []
  );

  const requestTranslations = useCallback(
    (texts: string[]) => {
      if (language === 'en') return;
      const staticMap = STATIC_UI_DICTIONARY[language] || {};
      let added = false;
      for (const raw of texts) {
        const text = typeof raw === 'string' ? raw.trim() : '';
        if (!text || text.length < 2) continue;
        if (staticMap[text] || dynamicDict[text]) continue;
        if (pendingQueueRef.current.has(text) || inFlightRef.current.has(text)) continue;
        pendingQueueRef.current.add(text);
        added = true;
      }
      if (added) {
        if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current);
        flushTimerRef.current = window.setTimeout(() => {
          void flushBatch(language);
        }, 90);
      }
    },
    [language, dynamicDict, flushBatch]
  );

  const t = useCallback(
    (englishText: string): string => {
      if (!englishText || language === 'en') return englishText;
      const staticMap = STATIC_UI_DICTIONARY[language];
      if (staticMap?.[englishText]) return staticMap[englishText];
      if (dynamicDict[englishText]) return dynamicDict[englishText];

      // Auto-queue unknown short/medium phrases so they get translated smoothly in batch
      if (
        englishText.length <= 550 &&
        !/^https?:\/\//i.test(englishText) &&
        !pendingQueueRef.current.has(englishText) &&
        !inFlightRef.current.has(englishText)
      ) {
        pendingQueueRef.current.add(englishText);
        if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current);
        flushTimerRef.current = window.setTimeout(() => {
          void flushBatch(language);
        }, 120);
      }
      return englishText;
    },
    [language, dynamicDict, flushBatch]
  );

  useEffect(() => {
    return () => {
      if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current);
    };
  }, []);

  const value = useMemo<TranslationContextValue>(
    () => ({
      langPref,
      language,
      languageName,
      countryCode,
      setLangPref,
      setDetectedCountryCode,
      t,
      requestTranslations,
    }),
    [langPref, language, languageName, countryCode, setLangPref, setDetectedCountryCode, t, requestTranslations]
  );

  return <TranslationContext.Provider value={value}>{children}</TranslationContext.Provider>;
};

export function useTranslation() {
  return useContext(TranslationContext);
}
