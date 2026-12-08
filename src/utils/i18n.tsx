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
  { code: 'zh', label: 'Chinese (Simplified)', nativeName: '简体中文' },
  { code: 'zh-tw', label: 'Chinese (Traditional)', nativeName: '繁體中文' },
  { code: 'ja', label: 'Japanese', nativeName: '日本語' },
  { code: 'ko', label: 'Korean', nativeName: '한국어' },
  { code: 'hi', label: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'tr', label: 'Turkish', nativeName: 'Türkçe' },
  { code: 'pl', label: 'Polish', nativeName: 'Polski' },
  { code: 'vi', label: 'Vietnamese', nativeName: 'Tiếng Việt' },
  { code: 'th', label: 'Thai', nativeName: 'ไทย' },
  { code: 'id', label: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  { code: 'uk', label: 'Ukrainian', nativeName: 'Українська' },
  { code: 'el', label: 'Greek', nativeName: 'Ελληνικά' },
  { code: 'he', label: 'Hebrew', nativeName: 'עברית' },
  { code: 'ro', label: 'Romanian', nativeName: 'Română' },
  { code: 'sv', label: 'Swedish', nativeName: 'Svenska' },
  { code: 'no', label: 'Norwegian', nativeName: 'Norsk' },
  { code: 'da', label: 'Danish', nativeName: 'Dansk' },
  { code: 'fi', label: 'Finnish', nativeName: 'Suomi' },
  { code: 'cs', label: 'Czech', nativeName: 'Čeština' },
  { code: 'hu', label: 'Hungarian', nativeName: 'Magyar' },
  { code: 'tl', label: 'Filipino (Tagalog)', nativeName: 'Filipino' },
  { code: 'ms', label: 'Malay', nativeName: 'Bahasa Melayu' },
  { code: 'bn', label: 'Bengali', nativeName: 'বাংলা' },
  { code: 'ur', label: 'Urdu', nativeName: 'اردو' },
  { code: 'fa', label: 'Persian', nativeName: 'فارسی' },
  { code: 'sw', label: 'Swahili', nativeName: 'Kiswahili' },
  { code: 'hr', label: 'Croatian', nativeName: 'Hrvatski' },
  { code: 'sr', label: 'Serbian', nativeName: 'Српски' },
  { code: 'bg', label: 'Bulgarian', nativeName: 'Български' },
  { code: 'sk', label: 'Slovak', nativeName: 'Slovenčina' },
  { code: 'ca', label: 'Catalan', nativeName: 'Català' },
  { code: 'af', label: 'Afrikaans', nativeName: 'Afrikaans' },
  { code: 'sq', label: 'Albanian', nativeName: 'Shqip' },
  { code: 'am', label: 'Amharic', nativeName: 'አማርኛ' },
  { code: 'hy', label: 'Armenian', nativeName: 'Հայերեն' },
  { code: 'az', label: 'Azerbaijani', nativeName: 'Azərbaycan' },
  { code: 'bs', label: 'Bosnian', nativeName: 'Bosanski' },
  { code: 'my', label: 'Burmese', nativeName: 'မြန်မာ' },
  { code: 'et', label: 'Estonian', nativeName: 'Eesti' },
  { code: 'ka', label: 'Georgian', nativeName: 'ქართული' },
  { code: 'gu', label: 'Gujarati', nativeName: 'ગુજરાતી' },
  { code: 'ht', label: 'Haitian Creole', nativeName: 'Kreyòl Ayisyen' },
  { code: 'ha', label: 'Hausa', nativeName: 'Hausa' },
  { code: 'is', label: 'Icelandic', nativeName: 'Íslenska' },
  { code: 'ig', label: 'Igbo', nativeName: 'Igbo' },
  { code: 'ga', label: 'Irish', nativeName: 'Gaeilge' },
  { code: 'kn', label: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  { code: 'kk', label: 'Kazakh', nativeName: 'Қазақ' },
  { code: 'km', label: 'Khmer', nativeName: 'ខ្មែរ' },
  { code: 'ku', label: 'Kurdish', nativeName: 'Kurdî' },
  { code: 'lo', label: 'Lao', nativeName: 'ລາວ' },
  { code: 'lv', label: 'Latvian', nativeName: 'Latviešu' },
  { code: 'lt', label: 'Lithuanian', nativeName: 'Lietuvių' },
  { code: 'mk', label: 'Macedonian', nativeName: 'Македонски' },
  { code: 'ml', label: 'Malayalam', nativeName: 'മലയാളം' },
  { code: 'mr', label: 'Marathi', nativeName: 'मराठी' },
  { code: 'mn', label: 'Mongolian', nativeName: 'Монгол' },
  { code: 'ne', label: 'Nepali', nativeName: 'नेपाली' },
  { code: 'pa', label: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ' },
  { code: 'sl', label: 'Slovenian', nativeName: 'Slovenščina' },
  { code: 'so', label: 'Somali', nativeName: 'Soomaali' },
  { code: 'ta', label: 'Tamil', nativeName: 'தமிழ்' },
  { code: 'te', label: 'Telugu', nativeName: 'తెలుగు' },
  { code: 'uz', label: 'Uzbek', nativeName: "O'zbek" },
  { code: 'cy', label: 'Welsh', nativeName: 'Cymraeg' },
  { code: 'xh', label: 'Xhosa', nativeName: 'isiXhosa' },
  { code: 'yo', label: 'Yoruba', nativeName: 'Yorùbá' },
  { code: 'zu', label: 'Zulu', nativeName: 'isiZulu' },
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
  tw: 'zh-tw',
  hk: 'zh-tw',
  mo: 'zh-tw',
  jp: 'ja',
  kr: 'ko',
  in: 'hi',
  tr: 'tr',
  pl: 'pl',
  vn: 'vi',
  th: 'th',
  id: 'id',
  se: 'sv',
  no: 'no',
  dk: 'da',
  fi: 'fi',
  cz: 'cs',
  hu: 'hu',
  ph: 'tl',
  my: 'ms',
  bd: 'bn',
  pk: 'ur',
  ir: 'fa',
  ke: 'sw',
  tz: 'sw',
  gr: 'el',
  il: 'he',
  ro: 'ro',
  hr: 'hr',
  rs: 'sr',
  bg: 'bg',
  sk: 'sk',
};

const LANG_NAMES: Record<string, string> = Object.fromEntries(
  LANGUAGE_OPTIONS.map((o) => [o.code, o.label])
);

const RTL_LANGS = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'ku']);

export function normalizeClientLangCode(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase().replace(/_/g, '-');
  if (!cleaned) return '';
  if (cleaned === 'zh-tw' || cleaned === 'zh-hk' || cleaned === 'zh-hant') {
    return 'zh-tw';
  }
  if (cleaned === 'fil') return 'tl';
  if (cleaned === 'iw') return 'he';
  const base = cleaned.split('-')[0];
  return /^[a-z]{2,3}$/.test(base) ? base : '';
}

export function getClientLanguageName(code?: string | null): string {
  const norm = normalizeClientLangCode(code);
  if (!norm) return 'English';
  return LANG_NAMES[norm] || norm.toUpperCase();
}

export function getClientLanguageNativeName(code?: string | null): string {
  const norm = normalizeClientLangCode(code);
  if (!norm) return 'English';
  const match = LANGUAGE_OPTIONS.find((o) => o.code === norm);
  return match?.nativeName || LANG_NAMES[norm] || norm.toUpperCase();
}

export function formatDistanceLabel(
  distance: string | undefined,
  t: (text: string) => string
): string {
  const clean = (distance || '').trim();
  if (!clean) return '';
  if (clean.toLowerCase().endsWith(' away')) {
    const numPart = clean.slice(0, -5).trim();
    const translatedAway = t('away');
    return `${numPart} ${translatedAway}`.trim();
  }
  return t(clean);
}

// Instant offline dictionary for core UI chrome across common languages
const STATIC_UI_DICTIONARY: Record<string, Record<string, string>> = {
  es: {
    Home: 'Inicio',
    'Live Radar': 'Radar en vivo',
    Filters: 'Filtros',
    UNLIMITED: 'ILIMITADO',
    'Live Profiles': 'Perfiles en vivo',
    'VIP & Featured': 'VIP y Destacados',
    active: 'activos',
    profile: 'perfil',
    profiles: 'perfiles',
    away: 'de distancia',
    All: 'Todos',
    Female: 'Mujeres',
    Gay: 'Gay',
    Massage: 'Masaje',
    Trans: 'Trans',
    Nearby: 'Cerca',
    'Enable GPS': 'Activar GPS',
    'Ghost Mode Active': 'Modo Fantasma activo',
    'Online Now': 'En línea ahora',
    Busy: 'Ocupado',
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
    'Active now': 'Activo ahora',
    'About Me': 'Sobre mí',
    Rates: 'Tarifas',
    Stats: 'Medidas',
    'My Tags': 'Mis Etiquetas',
    Preferences: 'Preferencias',
    Health: 'Salud',
    'Looking For': 'Buscando',
    Tribes: 'Tribus',
    Reviews: 'Reseñas',
    'Message Now': 'Enviar Mensaje',
    Message: 'Mensaje a',
    'Tap photo for next': 'Toca la foto para la siguiente',
    'Select Chat': 'Elige un chat',
    'Active Chats': 'Chats Activos',
    'New Chat': 'Nuevo Chat',
    'My Profile': 'Mi Perfil',
    'Log Out': 'Cerrar sesión',
    Language: 'Idioma',
    Auto: 'Automático',
    Guidelines: 'Normas',
    Terms: 'Términos',
    Privacy: 'Privacidad',
  },
  fr: {
    Home: 'Accueil',
    'Live Radar': 'Radar en direct',
    Filters: 'Filtres',
    UNLIMITED: 'ILLIMITÉ',
    'Live Profiles': 'Profils en direct',
    'VIP & Featured': 'VIP & En Vedette',
    active: 'actifs',
    profile: 'profil',
    profiles: 'profils',
    away: 'de distance',
    All: 'Tous',
    Female: 'Femmes',
    Gay: 'Gay',
    Massage: 'Massage',
    Trans: 'Trans',
    Nearby: 'À proximité',
    'Enable GPS': 'Activer le GPS',
    'Ghost Mode Active': 'Mode Fantôme actif',
    'Online Now': 'En ligne',
    Busy: 'Occupé',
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
    'Active now': 'Actif maintenant',
    'About Me': 'À propos',
    Rates: 'Tarifs',
    Stats: 'Mensurations',
    'My Tags': 'Mes Tags',
    Preferences: 'Préférences',
    Health: 'Santé',
    'Looking For': 'Recherche',
    Tribes: 'Tribus',
    Reviews: 'Avis',
    'Message Now': 'Envoyer un message',
    Message: 'Message à',
    'Tap photo for next': 'Touchez la photo pour la suivante',
    'Select Chat': 'Choisir une discussion',
    'Active Chats': 'Discussions actives',
    'New Chat': 'Nouvelle discussion',
    'My Profile': 'Mon Profil',
    'Log Out': 'Déconnexion',
    Language: 'Langue',
    Auto: 'Auto',
    Guidelines: 'Règles',
    Terms: 'Conditions',
    Privacy: 'Confidentialité',
  },
  pt: {
    Home: 'Início',
    'Live Radar': 'Radar ao vivo',
    Filters: 'Filtros',
    UNLIMITED: 'ILIMITADO',
    'Live Profiles': 'Perfis ao vivo',
    'VIP & Featured': 'VIP e Destaques',
    active: 'ativos',
    profile: 'perfil',
    profiles: 'perfis',
    away: 'de distância',
    All: 'Todos',
    Female: 'Mulheres',
    Gay: 'Gay',
    Massage: 'Massagem',
    Trans: 'Trans',
    Nearby: 'Próximos',
    'Enable GPS': 'Ativar GPS',
    'Ghost Mode Active': 'Modo Fantasma ativo',
    'Online Now': 'Online agora',
    Busy: 'Ocupado',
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
    'Active now': 'Ativo agora',
    'About Me': 'Sobre mim',
    Rates: 'Valores',
    Stats: 'Medidas',
    'My Tags': 'Minhas Tags',
    Preferences: 'Preferências',
    Health: 'Saúde',
    'Looking For': 'Procurando',
    Tribes: 'Tribos',
    Reviews: 'Avaliações',
    'Message Now': 'Enviar Mensagem',
    Message: 'Mensagem para',
    'Tap photo for next': 'Toque na foto para a próxima',
    'Select Chat': 'Selecionar conversa',
    'Active Chats': 'Conversas ativas',
    'New Chat': 'Nova conversa',
    'My Profile': 'Meu Perfil',
    'Log Out': 'Sair',
    Language: 'Idioma',
    Auto: 'Automático',
    Guidelines: 'Diretrizes',
    Terms: 'Termos',
    Privacy: 'Privacidade',
  },
  de: {
    Home: 'Startseite',
    'Live Radar': 'Live-Radar',
    Filters: 'Filter',
    UNLIMITED: 'UNBEGRENZT',
    'Live Profiles': 'Live-Profile',
    'VIP & Featured': 'VIP & Empfohlen',
    active: 'aktiv',
    profile: 'Profil',
    profiles: 'Profile',
    away: 'entfernt',
    All: 'Alle',
    Female: 'Damen',
    Gay: 'Gay',
    Massage: 'Massage',
    Trans: 'Trans',
    Nearby: 'In der Nähe',
    'Enable GPS': 'GPS aktivieren',
    'Ghost Mode Active': 'Geistermodus aktiv',
    'Online Now': 'Jetzt online',
    Busy: 'Beschäftigt',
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
    'Active now': 'Jetzt aktiv',
    'About Me': 'Über mich',
    Rates: 'Preise',
    Stats: 'Daten',
    'My Tags': 'Meine Tags',
    Preferences: 'Vorlieben',
    Health: 'Gesundheit',
    'Looking For': 'Suche nach',
    Tribes: 'Kategorien',
    Reviews: 'Bewertungen',
    'Message Now': 'Nachricht senden',
    Message: 'Nachricht an',
    'Tap photo for next': 'Foto tippen für nächstes Bild',
    'Select Chat': 'Chat auswählen',
    'Active Chats': 'Aktive Chats',
    'New Chat': 'Neuer Chat',
    'My Profile': 'Mein Profil',
    'Log Out': 'Abmelden',
    Language: 'Sprache',
    Auto: 'Auto',
    Guidelines: 'Richtlinien',
    Terms: 'Bedingungen',
    Privacy: 'Datenschutz',
  },
  it: {
    Home: 'Home',
    'Live Radar': 'Radar dal vivo',
    Filters: 'Filtri',
    UNLIMITED: 'ILLIMITATO',
    'Live Profiles': 'Profili dal vivo',
    'VIP & Featured': 'VIP e In Evidenza',
    active: 'attivi',
    profile: 'profilo',
    profiles: 'profili',
    away: 'di distanza',
    All: 'Tutti',
    Female: 'Donne',
    Gay: 'Gay',
    Massage: 'Massaggi',
    Trans: 'Trans',
    Nearby: 'Vicini',
    'Enable GPS': 'Attiva GPS',
    'Ghost Mode Active': 'Modalità Fantasma attiva',
    'Online Now': 'Online ora',
    Busy: 'Occupato',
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
    'Active now': 'Attivo ora',
    'About Me': 'Su di me',
    Rates: 'Tariffe',
    Stats: 'Dettagli',
    'My Tags': 'I miei Tag',
    Preferences: 'Preferenze',
    Health: 'Salute',
    'Looking For': 'Cerco',
    Tribes: 'Categorie',
    Reviews: 'Recensioni',
    'Message Now': 'Scrivi ora',
    Message: 'Messaggio a',
    'Tap photo for next': 'Tocca la foto per la successiva',
    'Select Chat': 'Seleziona chat',
    'Active Chats': 'Chat attive',
    'New Chat': 'Nuova chat',
    'My Profile': 'Il mio profilo',
    'Log Out': 'Esci',
    Language: 'Lingua',
    Auto: 'Auto',
    Guidelines: 'Linee guida',
    Terms: 'Termini',
    Privacy: 'Privacy',
  },
  nl: {
    Home: 'Home',
    'Live Radar': 'Live Radar',
    Filters: 'Filters',
    UNLIMITED: 'ONBEPERKT',
    'Live Profiles': 'Live Profielen',
    'VIP & Featured': 'VIP & Uitgelicht',
    active: 'actief',
    profile: 'profiel',
    profiles: 'profielen',
    away: 'verderop',
    All: 'Alles',
    Nearby: 'Dichtbij',
    'Online Now': 'Nu online',
    Busy: 'Bezet',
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
    'VIP & Featured': 'VIP и Топ',
    active: 'онлайн',
    profile: 'анкета',
    profiles: 'анкет',
    away: 'от вас',
    All: 'Все',
    Nearby: 'Рядом',
    'Online Now': 'Сейчас в сети',
    Busy: 'Занят(а)',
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
    'VIP & Featured': 'VIP ومميز',
    active: 'نشط',
    profile: 'ملف',
    profiles: 'ملفات',
    away: 'تقريباً',
    All: 'الكل',
    Nearby: 'بالقرب منك',
    'Online Now': 'متصل الآن',
    Busy: 'مشغول',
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
    'VIP & Featured': 'VIP 与精选',
    active: '在线',
    profile: '个资料',
    profiles: '个资料',
    away: '以内',
    All: '全部',
    Nearby: '附近',
    'Online Now': '当前在线',
    Busy: '忙碌',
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
  'zh-tw': {
    Home: '首頁',
    'Live Radar': '即時雷達',
    Filters: '篩選',
    UNLIMITED: '無限版',
    'Live Profiles': '在線資料',
    'VIP & Featured': 'VIP 與精選',
    active: '在線',
    profile: '個資料',
    profiles: '個資料',
    away: '以內',
    All: '全部',
    Nearby: '附近',
    'Online Now': '目前在線',
    Busy: '忙碌',
    'Photo Verified': '照片已認證',
    VIP: 'VIP',
    Featured: '精選',
    'Member since': '加入於',
    'Online now': '目前在線',
    'In Session': '服務中',
    'Message Now': '立即發訊息',
    'Tap photo for next': '點擊照片查看下一張',
    Language: '語言',
    Auto: '自動',
  },
  ja: {
    Home: 'ホーム',
    'Live Radar': 'ライブレーダー',
    Filters: 'フィルター',
    'Live Profiles': 'オンラインプロフィール',
    'VIP & Featured': 'VIP & 注目',
    active: 'オンライン',
    profile: '件',
    profiles: '件',
    away: '先',
    All: 'すべて',
    Nearby: '近く',
    'Online Now': 'オンライン中',
    Busy: '対応中',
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
    'VIP & Featured': 'VIP 및 추천',
    active: '접속 중',
    profile: '개 프로필',
    profiles: '개 프로필',
    away: '거리',
    All: '전체',
    Nearby: '내 주변',
    'Online Now': '현재 접속 중',
    Busy: '상담 중',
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
    'VIP & Featured': 'VIP ve Öne Çıkanlar',
    active: 'aktif',
    profile: 'profil',
    profiles: 'profil',
    away: 'uzakta',
    All: 'Tümü',
    Nearby: 'Yakında',
    'Online Now': 'Şimdi Çevrimiçi',
    Busy: 'Meşgul',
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
const CACHE_STORAGE_PREFIX = 'grindr_i18n_cache_v2_';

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
    const entries = Object.entries(dict).slice(-1200);
    const json = JSON.stringify(Object.fromEntries(entries));
    if (json.length > 750_000) {
      const trimmed = entries.slice(-500);
      localStorage.setItem(`${CACHE_STORAGE_PREFIX}${lang}`, JSON.stringify(Object.fromEntries(trimmed)));
      return;
    }
    localStorage.setItem(`${CACHE_STORAGE_PREFIX}${lang}`, json);
  } catch {
    // ignore quota
  }
}

function isNonTranslatableText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length < 2) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (!/\p{L}/u.test(trimmed)) return true;
  return false;
}

interface TranslationContextValue {
  langPref: string; // 'auto' or explicit ISO code
  language: string; // resolved ISO code ('en', 'es', ...)
  languageName: string;
  languageNativeName: string;
  countryCode: string | null;
  setLangPref: (pref: string) => void;
  setDetectedCountryCode: (countryCode: string) => void;
  t: (englishText: string) => string;
  requestTranslations: (texts: string[]) => void;
  isTranslatingText: (englishText: string) => boolean;
}

const TranslationContext = createContext<TranslationContextValue>({
  langPref: 'auto',
  language: 'en',
  languageName: 'English',
  languageNativeName: 'English',
  countryCode: null,
  setLangPref: () => {},
  setDetectedCountryCode: () => {},
  t: (text: string) => text,
  requestTranslations: () => {},
  isTranslatingText: () => false,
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
  const [inFlightCount, setInFlightCount] = useState(0);
  const pendingQueueRef = useRef<Set<string>>(new Set());
  const inFlightRef = useRef<Set<string>>(new Set());
  const flushTimerRef = useRef<number | null>(null);
  const activeLanguageRef = useRef<string>('en');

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

  activeLanguageRef.current = language;
  const languageName = useMemo(() => getClientLanguageName(language), [language]);
  const languageNativeName = useMemo(() => getClientLanguageNativeName(language), [language]);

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
    setInFlightCount(0);
    if (flushTimerRef.current) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    if (language === 'en') {
      setDynamicDict({});
    } else {
      setDynamicDict(loadCachedLangDict(language));
    }

    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
      document.documentElement.dir = RTL_LANGS.has(language) ? 'rtl' : 'ltr';
    }
  }, [language]);

  const flushBatch = useCallback(
    async (targetLang: string) => {
      if (targetLang === 'en' || pendingQueueRef.current.size === 0) return;

      // Build smart chunk bounded by both item count (<= 36) and total character size (<= 6500)
      const batch: string[] = [];
      let totalChars = 0;
      for (const item of pendingQueueRef.current) {
        if (batch.length >= 36) break;
        if (batch.length > 0 && totalChars + item.length > 6500) break;
        batch.push(item);
        totalChars += item.length;
      }

      if (batch.length === 0) return;

      for (const item of batch) {
        pendingQueueRef.current.delete(item);
        inFlightRef.current.add(item);
      }
      setInFlightCount(inFlightRef.current.size);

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
        if (translated && activeLanguageRef.current === targetLang) {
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
        setInFlightCount(inFlightRef.current.size);
        if (pendingQueueRef.current.size > 0 && activeLanguageRef.current === targetLang) {
          flushTimerRef.current = window.setTimeout(() => {
            void flushBatch(targetLang);
          }, 70);
        }
      }
    },
    []
  );

  const enqueueText = useCallback(
    (rawText: string) => {
      const trimmed = rawText.trim();
      if (isNonTranslatableText(trimmed)) return false;
      const staticMap = STATIC_UI_DICTIONARY[language] || {};
      if (staticMap[trimmed] || dynamicDict[trimmed]) return false;

      // Split super-long text (> 3600 chars) by paragraphs so every block stays under server limit
      if (trimmed.length > 3600) {
        let addedAny = false;
        const parts = trimmed.split(/\n{2,}/);
        for (const p of parts) {
          const cleanPart = p.trim();
          if (
            cleanPart &&
            !isNonTranslatableText(cleanPart) &&
            !staticMap[cleanPart] &&
            !dynamicDict[cleanPart] &&
            !pendingQueueRef.current.has(cleanPart) &&
            !inFlightRef.current.has(cleanPart)
          ) {
            pendingQueueRef.current.add(cleanPart.slice(0, 3600));
            addedAny = true;
          }
        }
        return addedAny;
      }

      if (pendingQueueRef.current.has(trimmed) || inFlightRef.current.has(trimmed)) {
        return false;
      }
      pendingQueueRef.current.add(trimmed);
      return true;
    },
    [language, dynamicDict]
  );

  const scheduleFlush = useCallback(
    (delayMs = 80) => {
      if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current);
      const targetLang = language;
      flushTimerRef.current = window.setTimeout(() => {
        void flushBatch(targetLang);
      }, delayMs);
    },
    [language, flushBatch]
  );

  const requestTranslations = useCallback(
    (texts: string[]) => {
      if (language === 'en') return;
      let added = false;
      for (const raw of texts) {
        if (typeof raw === 'string' && enqueueText(raw)) {
          added = true;
        }
      }
      if (added) {
        scheduleFlush(60);
      }
    },
    [language, enqueueText, scheduleFlush]
  );

  const t = useCallback(
    (englishText: string): string => {
      if (!englishText || language === 'en') return englishText;
      const trimmed = englishText.trim();
      if (!trimmed) return englishText;

      const staticMap = STATIC_UI_DICTIONARY[language];
      if (staticMap?.[trimmed]) return staticMap[trimmed];
      if (dynamicDict[trimmed]) return dynamicDict[trimmed];

      // Handle super-long multi-paragraph descriptions (> 3600 chars)
      if (trimmed.length > 3600) {
        const parts = trimmed.split(/\n{2,}/);
        let allTranslated = true;
        const resolved = parts.map((p) => {
          const cleanPart = p.trim();
          if (!cleanPart) return '';
          if (staticMap?.[cleanPart]) return staticMap[cleanPart];
          if (dynamicDict[cleanPart]) return dynamicDict[cleanPart];
          allTranslated = false;
          return cleanPart;
        });
        if (!allTranslated && enqueueText(trimmed)) {
          scheduleFlush(80);
        }
        return resolved.join('\n\n');
      }

      if (enqueueText(trimmed)) {
        scheduleFlush(90);
      }
      return englishText;
    },
    [language, dynamicDict, enqueueText, scheduleFlush]
  );

  const isTranslatingText = useCallback(
    (englishText: string): boolean => {
      if (!englishText || language === 'en' || inFlightCount === 0) return false;
      const trimmed = englishText.trim();
      if (!trimmed) return false;
      const staticMap = STATIC_UI_DICTIONARY[language];
      if (staticMap?.[trimmed] || dynamicDict[trimmed]) return false;
      return inFlightRef.current.has(trimmed) || pendingQueueRef.current.has(trimmed);
    },
    [language, dynamicDict, inFlightCount]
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
      languageNativeName,
      countryCode,
      setLangPref,
      setDetectedCountryCode,
      t,
      requestTranslations,
      isTranslatingText,
    }),
    [
      langPref,
      language,
      languageName,
      languageNativeName,
      countryCode,
      setLangPref,
      setDetectedCountryCode,
      t,
      requestTranslations,
      isTranslatingText,
    ]
  );

  return <TranslationContext.Provider value={value}>{children}</TranslationContext.Provider>;
};

export function useTranslation() {
  return useContext(TranslationContext);
}
