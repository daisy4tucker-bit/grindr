export type AvailabilityStatus = 'available' | 'in_session' | 'offline';

export type LeadBookingStage =
  | 'inquiry'
  | 'rates_sent'
  | 'pending_confirmation'
  | 'booked'
  | 'vip'
  | 'archived';

export interface Profile {
  id: string;
  name: string;
  age: number;
  distance: string;
  distanceMeters: number;
  isOnline: boolean;
  availabilityStatus?: AvailabilityStatus;
  isHidden?: boolean;
  isIdVerified?: boolean;
  isPhotoVerified?: boolean;
  isVip?: boolean;
  isFeatured?: boolean;
  memberSince?: string;
  lastActive: string;
  image: string;
  album: string[];
  headline: string;
  bio: string;
  rates?: string;
  lookingFor: string[];
  tribes: string[];
  height: string;
  weight: string;
  bodyType: string;
  relationshipStatus: string;
  position: string;
  ethnicity: string;
  locationCity: string;
  health: {
    testedDate: string;
    prep: boolean;
    covidVaccinated: boolean;
  };
  social: {
    instagram?: string;
    spotify?: string;
  };
  isFavorite?: boolean;
  hasAudioNote?: boolean;
  audioDuration?: string;
  videoUrl?: string;
  videoThumbnail?: string;
  videoDuration?: string;
  escortInfo?: EscortInfo;
  reviews?: ProfileReview[];
  rating?: number;
  reviewCount?: number;
  updatedAt?: number;
}

export interface ProfileReview {
  id: string;
  profileId: string;
  authorName: string;
  rating: number;
  comment: string;
  dateFormatted: string;
  createdAt: number;
  isVerified?: boolean;
  tag?: string;
}

export interface EscortInfo {
  size?: string;
  orientation?: string;
  foreskin?: string;
  safeBb?: string;
  bodyHair?: string;
  hairColor?: string;
  eyeColor?: string;
  style?: string;
  tattoos?: string;
  piercings?: string;
  smoking?: string;
  zodiac?: string;
  services?: string[];
  languages?: string[];
  intoTags?: string[];
}

export type TapType = 'flame' | 'devil' | 'wave' | 'water' | 'coffee';

export type MessageMediaType = 'text' | 'image' | 'video' | 'audio' | 'location';

export interface ChatMessage {
  id: string;
  senderId: 'me' | string;
  visitorId?: string;
  text?: string;
  originalText?: string;
  detectedLanguage?: string;
  detectedLanguageName?: string;
  translatedTextEn?: string;
  translatedLang?: string;
  translatedLangName?: string;
  tapType?: TapType;
  mediaType?: MessageMediaType;
  imageUrl?: string;
  videoUrl?: string;
  videoDuration?: string;
  thumbnailUrl?: string;
  isExpiring?: boolean;
  isExpired?: boolean;
  viewOnceSeconds?: number;
  isAudio?: boolean;
  audioUrl?: string;
  audioDuration?: string;
  isLocation?: boolean;
  locationName?: string;
  timestamp: string;
  createdAt?: number;
  editedAt?: number;
  read: boolean;
  readAt?: string;
  readByAdmin?: boolean;
  deliveryStatus?: 'sent' | 'delivered' | 'read';
}

export interface Conversation {
  conversationId?: string;
  visitorId?: string;
  visitorLabel?: string;
  visitorLanguage?: string;
  visitorLanguageName?: string;
  profileId: string;
  lastMessage: ChatMessage;
  unreadCount: number;
  adminUnreadCount?: number;
  leadStage?: LeadBookingStage;
  adminNotes?: string;
  updatedAt?: number;
  deletedMessageIds?: string[];
  messages: ChatMessage[];
}

export interface FilterState {
  onlineOnly: boolean;
  photosOnly: boolean;
  maxDistanceKm: number;
  minAge: number;
  maxAge: number;
  selectedTribes: string[];
  selectedLookingFor: string[];
}

export interface ProfileReport {
  id: string;
  profileId: string;
  profileName: string;
  reason: string;
  details?: string;
  detectedLanguage?: string;
  translatedReasonEn?: string;
  translatedDetailsEn?: string;
  timestamp: string;
  status: 'pending' | 'reviewed' | 'resolved';
}

export interface VisitorLocationInfo {
  lat: number;
  lng: number;
  accuracy?: number;
  address?: string;
  city?: string;
  mapsUrl?: string;
  capturedAt?: number;
}

export interface SignInRecord {
  id: string;
  visitorId?: string;
  visitorNumber?: number;
  provider?: string;
  isReturning?: boolean;
  visitCount?: number;
  name: string;
  emailOrPhone: string;
  authMethod: 'email' | 'phone';
  rememberMe?: boolean;
  location?: VisitorLocationInfo;
  locationCity?: string;
  locationStatus?: 'granted' | 'denied' | 'unavailable';
  timestamp: string;
  dateFormatted: string;
  userAgent?: string;
  referralSource?: string;
  referralMedium?: string;
  referralCampaign?: string;
  referrerUrl?: string;
  status: 'active' | 'archived';
}
