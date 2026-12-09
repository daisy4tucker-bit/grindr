import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  deleteDoc,
  updateDoc,
  onSnapshot,
  query,
  orderBy,
  Unsubscribe,
} from 'firebase/firestore';
import {
  db,
  auth,
  OperationType,
  handleFirestoreError,
  isVerifiedAdminUser,
} from '../lib/firebase';
import {
  Profile,
  ProfileReview,
  Conversation,
  ChatMessage,
  SignInRecord,
  ProfileReport,
} from '../types';

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

const sanitizeDocId = (raw: string, fallbackPrefix = 'id'): string => {
  const cleaned = (raw || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
  return cleaned || `${fallbackPrefix}_${Date.now()}`;
};

// ============================================================================
// PUBLIC READS (Available to all visitors on landing & web client)
// ============================================================================

export async function fetchPublicProfilesFromFirestore(): Promise<Profile[]> {
  try {
    const snap = await getDocs(collection(db, 'profiles'));
    const list: Profile[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Profile;
      if (data && data.id && data.name) {
        list.push(data);
      }
    });
    return list;
  } catch (error) {
    // Public catalog read: log cleanly; fail gracefully if rules or network unavailable
    console.warn('Firestore public profiles fetch skipped:', error);
    return [];
  }
}

export async function fetchProviderStatusesFromFirestore(): Promise<Record<string, string>> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'providerStatuses'));
    if (snap.exists()) {
      const data = snap.data() as { statuses?: Record<string, string> };
      if (data?.statuses && typeof data.statuses === 'object') {
        return data.statuses;
      }
    }
    return {};
  } catch (error) {
    console.warn('Firestore providerStatuses fetch skipped:', error);
    return {};
  }
}

export function subscribePublicProfilesFromFirestore(
  onProfiles: (profiles: Profile[]) => void
): Unsubscribe {
  try {
    return onSnapshot(
      collection(db, 'profiles'),
      (snap) => {
        const list: Profile[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data() as Profile;
          if (data && data.id && data.name) {
            list.push(data);
          }
        });
        onProfiles(list);
      },
      (error) => {
        console.warn('Firestore public profiles listener skipped:', error);
      }
    );
  } catch (error) {
    console.warn('Firestore public profiles listener setup skipped:', error);
    return () => {};
  }
}

export function subscribeProviderStatusesFromFirestore(
  onStatuses: (statuses: Record<string, string>) => void
): Unsubscribe {
  try {
    return onSnapshot(
      doc(db, 'settings', 'providerStatuses'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { statuses?: Record<string, string> };
          if (data?.statuses && typeof data.statuses === 'object') {
            onStatuses(data.statuses);
          }
        }
      },
      (error) => {
        console.warn('Firestore providerStatuses listener skipped:', error);
      }
    );
  } catch (error) {
    console.warn('Firestore providerStatuses listener setup skipped:', error);
    return () => {};
  }
}

export async function fetchPublicReviewsFromFirestore(): Promise<Record<string, ProfileReview[]>> {
  try {
    const snap = await getDocs(collection(db, 'profileReviews'));
    const byProfile: Record<string, ProfileReview[]> = {};
    snap.forEach((docSnap) => {
      const data = docSnap.data() as ProfileReview;
      if (data && data.id && data.profileId && data.comment) {
        if (!byProfile[data.profileId]) {
          byProfile[data.profileId] = [];
        }
        byProfile[data.profileId].push(data);
      }
    });
    return byProfile;
  } catch (error) {
    console.warn('Firestore public reviews fetch skipped:', error);
    return {};
  }
}

export async function saveReviewToFirestore(review: ProfileReview): Promise<void> {
  if (!isVerifiedAdminUser(auth.currentUser)) return;
  const rid = sanitizeDocId(review.id, 'rev');
  const pid = sanitizeDocId(review.profileId, 'prof');
  const path = `profileReviews/${rid}`;
  try {
    await setDoc(
      doc(db, 'profileReviews', rid),
      stripUndefined({
        id: rid,
        profileId: pid,
        authorName: (review.authorName || 'Visitor').slice(0, 80),
        rating: Math.max(1, Math.min(5, Math.round(Number(review.rating) || 5))),
        comment: (review.comment || '').slice(0, 800),
        dateFormatted: (review.dateFormatted || 'Today').slice(0, 64),
        createdAt: typeof review.createdAt === 'number' ? review.createdAt : Date.now(),
        isVerified: Boolean(review.isVerified),
        tag: review.tag ? review.tag.slice(0, 48) : undefined,
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ============================================================================
// ADMIN WRITES & REAL-TIME SYNC (Requires verified admin Google session)
// ============================================================================

export async function saveProfileToFirestore(profile: Profile): Promise<void> {
  if (!isVerifiedAdminUser(auth.currentUser)) return;
  const pid = sanitizeDocId(profile.id, 'prof');
  const path = `profiles/${pid}`;
  try {
    const payload = stripUndefined({
      id: pid,
      name: (profile.name || 'Member').trim().slice(0, 100) || 'Member',
      age: Math.max(18, Math.min(99, Math.round(Number(profile.age) || 24))),
      distance: profile.distance || 'Nearby',
      distanceMeters: profile.distanceMeters ?? 500,
      isOnline: Boolean(profile.isOnline),
      availabilityStatus: profile.availabilityStatus || (profile.isOnline ? 'available' : 'offline'),
      isHidden: Boolean(profile.isHidden),
      isIdVerified: profile.isIdVerified !== false,
      isPhotoVerified:
        typeof profile.isPhotoVerified === 'boolean'
          ? profile.isPhotoVerified
          : profile.isIdVerified !== false,
      isVip: typeof profile.isVip === 'boolean' ? profile.isVip : undefined,
      isFeatured: typeof profile.isFeatured === 'boolean' ? profile.isFeatured : undefined,
      memberSince: profile.memberSince ? profile.memberSince.slice(0, 64) : undefined,
      lastActive: (profile.lastActive || 'Active now').slice(0, 64),
      image: profile.image || '',
      album: Array.isArray(profile.album) ? profile.album.slice(0, 20) : [],
      headline: (profile.headline || '').slice(0, 300),
      bio: (profile.bio || '').slice(0, 4000),
      rates: (profile.rates || '').slice(0, 300),
      lookingFor: Array.isArray(profile.lookingFor) ? profile.lookingFor.slice(0, 20) : [],
      tribes: Array.isArray(profile.tribes) ? profile.tribes.slice(0, 20) : [],
      height: profile.height || '',
      weight: profile.weight || '',
      bodyType: profile.bodyType || '',
      relationshipStatus: profile.relationshipStatus || '',
      position: profile.position || '',
      ethnicity: profile.ethnicity || '',
      locationCity: profile.locationCity || '',
      health: profile.health || { testedDate: 'Recent', prep: true, covidVaccinated: true },
      social: profile.social || {},
      isFavorite: Boolean(profile.isFavorite),
      hasAudioNote: Boolean(profile.hasAudioNote),
      audioDuration: profile.audioDuration,
      videoUrl: profile.videoUrl,
      videoThumbnail: profile.videoThumbnail,
      videoDuration: profile.videoDuration,
      escortInfo: profile.escortInfo,
      reviews: Array.isArray(profile.reviews) ? profile.reviews.slice(0, 50) : undefined,
      rating:
        typeof profile.rating === 'number'
          ? Math.max(0, Math.min(5, profile.rating))
          : undefined,
      reviewCount:
        typeof profile.reviewCount === 'number'
          ? Math.max(0, Math.min(10000, Math.round(profile.reviewCount)))
          : undefined,
      updatedAt:
        typeof profile.updatedAt === 'number' && profile.updatedAt > 0
          ? profile.updatedAt
          : Date.now(),
    });
    await setDoc(doc(db, 'profiles', pid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteProfileFromFirestore(profileId: string): Promise<void> {
  if (!isVerifiedAdminUser(auth.currentUser)) return;
  const pid = sanitizeDocId(profileId, 'prof');
  const path = `profiles/${pid}`;
  try {
    await deleteDoc(doc(db, 'profiles', pid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveProviderStatusesToFirestore(
  statuses: Record<string, string>
): Promise<void> {
  if (!isVerifiedAdminUser(auth.currentUser)) return;
  const path = 'settings/providerStatuses';
  try {
    await setDoc(doc(db, 'settings', 'providerStatuses'), {
      id: 'providerStatuses',
      statuses,
      updatedAt: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface FirestoreTelegramPreset {
  id: string;
  label: string;
  message: string;
  includePhoto?: boolean;
  isExpiring?: boolean;
}

export interface FirestoreTelegramPresetsPayload {
  id: 'telegramPresets';
  quickPresets: FirestoreTelegramPreset[];
  autoWelcomeEnabled: boolean;
  autoWelcomeMessage: string;
  updatedAt: number;
}

export async function saveTelegramPresetsToFirestore(input: {
  quickPresets: FirestoreTelegramPreset[];
  autoWelcomeEnabled: boolean;
  autoWelcomeMessage: string;
}): Promise<void> {
  if (!isVerifiedAdminUser(auth.currentUser)) return;
  const path = 'settings/telegramPresets';
  try {
    const cleanPresets = (Array.isArray(input.quickPresets) ? input.quickPresets : [])
      .slice(0, 12)
      .map((p, idx) => ({
        id: sanitizeDocId(p.id || `p_${idx + 1}`, `p_${idx + 1}`),
        label: String(p.label || '').trim().slice(0, 32),
        message: String(p.message || '').trim().slice(0, 3800),
        includePhoto: Boolean(p.includePhoto),
        isExpiring: Boolean(p.isExpiring),
      }))
      .filter((p) => p.label && (p.message || p.includePhoto));

    const payload: FirestoreTelegramPresetsPayload = stripUndefined({
      id: 'telegramPresets',
      quickPresets: cleanPresets,
      autoWelcomeEnabled: Boolean(input.autoWelcomeEnabled),
      autoWelcomeMessage: String(input.autoWelcomeMessage || '').trim().slice(0, 3800),
      updatedAt: Date.now(),
    });
    await setDoc(doc(db, 'settings', 'telegramPresets'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchTelegramPresetsFromFirestore(): Promise<FirestoreTelegramPresetsPayload | null> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'telegramPresets'));
    if (snap.exists()) {
      const data = snap.data() as Partial<FirestoreTelegramPresetsPayload>;
      if (Array.isArray(data?.quickPresets)) {
        return {
          id: 'telegramPresets',
          quickPresets: data.quickPresets,
          autoWelcomeEnabled: Boolean(data.autoWelcomeEnabled),
          autoWelcomeMessage: String(data.autoWelcomeMessage || ''),
          updatedAt: Number(data.updatedAt || 0),
        };
      }
    }
    return null;
  } catch (error) {
    console.warn('Firestore telegramPresets fetch skipped:', error);
    return null;
  }
}

export async function saveConversationToFirestore(conv: Conversation): Promise<void> {
  const visitorId = sanitizeDocId(conv.visitorId || 'visitor_default', 'vis');
  const profileId = sanitizeDocId(conv.profileId, 'prof');
  const conversationId = sanitizeDocId(
    conv.conversationId || `${visitorId}__${profileId}`,
    'conv'
  );
  const path = `conversations/${conversationId}`;
  try {
    const convPayload = stripUndefined({
      conversationId,
      visitorId,
      visitorLabel: (conv.visitorLabel || 'Visitor').slice(0, 120),
      visitorLanguage: conv.visitorLanguage ? conv.visitorLanguage.slice(0, 16) : undefined,
      visitorLanguageName: conv.visitorLanguageName
        ? conv.visitorLanguageName.slice(0, 64)
        : undefined,
      profileId,
      unreadCount: Math.max(0, Number(conv.unreadCount) || 0),
      adminUnreadCount: Math.max(0, Number(conv.adminUnreadCount) || 0),
      leadStage: conv.leadStage || 'inquiry',
      adminNotes: (conv.adminNotes || '').slice(0, 2000),
      lastMessage: conv.lastMessage ? stripUndefined(conv.lastMessage) : undefined,
      updatedAt: conv.updatedAt || Date.now(),
    });
    await setDoc(doc(db, 'conversations', conversationId), convPayload);

    const messages = Array.isArray(conv.messages) ? conv.messages : [];
    for (const m of messages) {
      const mid = sanitizeDocId(m.id, 'msg');
      const msgPayload = stripUndefined({
        id: mid,
        senderId: m.senderId || 'me',
        visitorId,
        text: m.text ? m.text.slice(0, 4000) : undefined,
        originalText: m.originalText ? m.originalText.slice(0, 4000) : undefined,
        detectedLanguage: m.detectedLanguage ? m.detectedLanguage.slice(0, 16) : undefined,
        detectedLanguageName: m.detectedLanguageName
          ? m.detectedLanguageName.slice(0, 64)
          : undefined,
        translatedTextEn: m.translatedTextEn ? m.translatedTextEn.slice(0, 4000) : undefined,
        translatedLang: m.translatedLang ? m.translatedLang.slice(0, 16) : undefined,
        translatedLangName: m.translatedLangName ? m.translatedLangName.slice(0, 64) : undefined,
        tapType: m.tapType,
        mediaType: m.mediaType,
        imageUrl: m.imageUrl,
        videoUrl: m.videoUrl,
        videoDuration: m.videoDuration,
        thumbnailUrl: m.thumbnailUrl,
        isExpiring: m.isExpiring,
        isExpired: m.isExpired,
        viewOnceSeconds: m.viewOnceSeconds,
        isAudio: m.isAudio,
        audioUrl: m.audioUrl,
        audioDuration: m.audioDuration,
        isLocation: m.isLocation,
        locationName: m.locationName,
        timestamp: m.timestamp || '',
        createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
        read: Boolean(m.read),
        readAt: m.readAt,
        readByAdmin: Boolean(m.readByAdmin),
        deliveryStatus: m.deliveryStatus || 'delivered',
      });
      await setDoc(doc(db, 'conversations', conversationId, 'messages', mid), msgPayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveMessageToFirestore(
  conversationId: string,
  visitorId: string,
  profileId: string,
  message: ChatMessage
): Promise<void> {
  const cid = sanitizeDocId(conversationId, 'conv');
  const vid = sanitizeDocId(visitorId, 'vis');
  const pid = sanitizeDocId(profileId, 'prof');
  const mid = sanitizeDocId(message.id, 'msg');
  const path = `conversations/${cid}/messages/${mid}`;
  try {
    await Promise.all([
      setDoc(
        doc(db, 'conversations', cid),
        stripUndefined({
          conversationId: cid,
          visitorId: vid,
          profileId: pid,
          unreadCount: 0,
          updatedAt: Date.now(),
        }),
        { merge: true }
      ),
      setDoc(
        doc(db, 'conversations', cid, 'messages', mid),
        stripUndefined({
          ...message,
          id: mid,
          visitorId: vid,
          text: message.text ? message.text.slice(0, 4000) : undefined,
          originalText: message.originalText ? message.originalText.slice(0, 4000) : undefined,
          detectedLanguage: message.detectedLanguage
            ? message.detectedLanguage.slice(0, 16)
            : undefined,
          detectedLanguageName: message.detectedLanguageName
            ? message.detectedLanguageName.slice(0, 64)
            : undefined,
          translatedTextEn: message.translatedTextEn
            ? message.translatedTextEn.slice(0, 4000)
            : undefined,
          translatedLang: message.translatedLang ? message.translatedLang.slice(0, 16) : undefined,
          translatedLangName: message.translatedLangName
            ? message.translatedLangName.slice(0, 64)
            : undefined,
          createdAt: typeof message.createdAt === 'number' ? message.createdAt : Date.now(),
          read: Boolean(message.read),
        })
      ),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeConversationMessagesFromFirestore(
  conversationId: string,
  onMessages: (messages: ChatMessage[]) => void
): Unsubscribe {
  try {
    const cid = sanitizeDocId(conversationId, 'conv');
    const q = query(
      collection(db, 'conversations', cid, 'messages'),
      orderBy('createdAt', 'asc')
    );
    return onSnapshot(
      q,
      (snap) => {
        const msgs: ChatMessage[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data() as ChatMessage;
          if (data && data.id) {
            msgs.push(data);
          }
        });
        if (msgs.length > 0) {
          onMessages(msgs);
        }
      },
      (error) => {
        console.warn('Firestore conversation messages listener skipped:', error);
      }
    );
  } catch (error) {
    console.warn('Firestore conversation messages listener setup skipped:', error);
    return () => {};
  }
}

export async function saveSignInRecordToFirestore(record: SignInRecord): Promise<void> {
  if (!isVerifiedAdminUser(auth.currentUser)) return;
  const rid = sanitizeDocId(record.id, 'rec');
  const path = `signInRecords/${rid}`;
  const loc =
    record.location &&
    typeof record.location.lat === 'number' &&
    typeof record.location.lng === 'number' &&
    Number.isFinite(record.location.lat) &&
    Number.isFinite(record.location.lng)
      ? stripUndefined({
          lat: record.location.lat,
          lng: record.location.lng,
          accuracy:
            typeof record.location.accuracy === 'number' && record.location.accuracy >= 0
              ? record.location.accuracy
              : undefined,
          address: record.location.address ? record.location.address.slice(0, 500) : undefined,
          city: record.location.city ? record.location.city.slice(0, 200) : undefined,
          mapsUrl: record.location.mapsUrl ? record.location.mapsUrl.slice(0, 300) : undefined,
          capturedAt:
            typeof record.location.capturedAt === 'number' ? record.location.capturedAt : undefined,
        })
      : undefined;
  try {
    await setDoc(
      doc(db, 'signInRecords', rid),
      stripUndefined({
        id: rid,
        visitorId: record.visitorId ? sanitizeDocId(record.visitorId, 'vis') : undefined,
        visitorNumber:
          typeof record.visitorNumber === 'number' && Number.isFinite(record.visitorNumber)
            ? record.visitorNumber
            : undefined,
        provider: record.provider ? record.provider.slice(0, 64) : undefined,
        isReturning: typeof record.isReturning === 'boolean' ? record.isReturning : undefined,
        visitCount:
          typeof record.visitCount === 'number' && Number.isFinite(record.visitCount)
            ? record.visitCount
            : undefined,
        name: (record.name || 'Visitor').slice(0, 120),
        emailOrPhone: (record.emailOrPhone || '').slice(0, 200),
        authMethod: record.authMethod === 'phone' ? 'phone' : 'email',
        rememberMe: Boolean(record.rememberMe),
        location: loc,
        locationCity: record.locationCity ? record.locationCity.slice(0, 200) : undefined,
        locationStatus: record.locationStatus,
        timestamp: (record.timestamp || '').slice(0, 64),
        dateFormatted: record.dateFormatted ? record.dateFormatted.slice(0, 64) : undefined,
        userAgent: record.userAgent ? record.userAgent.slice(0, 500) : undefined,
        referralSource: record.referralSource ? record.referralSource.slice(0, 80) : undefined,
        referralMedium: record.referralMedium ? record.referralMedium.slice(0, 80) : undefined,
        referralCampaign: record.referralCampaign ? record.referralCampaign.slice(0, 80) : undefined,
        referrerUrl: record.referrerUrl ? record.referrerUrl.slice(0, 160) : undefined,
        status: record.status === 'archived' ? 'archived' : 'active',
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSignInRecordFromFirestore(recordId: string): Promise<void> {
  if (!isVerifiedAdminUser(auth.currentUser)) return;
  const rid = sanitizeDocId(recordId, 'rec');
  const path = `signInRecords/${rid}`;
  try {
    await deleteDoc(doc(db, 'signInRecords', rid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveReportToFirestore(report: ProfileReport): Promise<void> {
  if (!isVerifiedAdminUser(auth.currentUser)) return;
  const rid = sanitizeDocId(report.id, 'rep');
  const path = `reports/${rid}`;
  try {
    await setDoc(
      doc(db, 'reports', rid),
      stripUndefined({
        id: rid,
        profileId: sanitizeDocId(report.profileId, 'prof'),
        profileName: (report.profileName || 'Profile').slice(0, 120),
        reason: (report.reason || 'Report').slice(0, 200),
        details: report.details ? report.details.slice(0, 2000) : undefined,
        detectedLanguage: report.detectedLanguage
          ? report.detectedLanguage.slice(0, 16)
          : undefined,
        translatedReasonEn: report.translatedReasonEn
          ? report.translatedReasonEn.slice(0, 200)
          : undefined,
        translatedDetailsEn: report.translatedDetailsEn
          ? report.translatedDetailsEn.slice(0, 2000)
          : undefined,
        timestamp: (report.timestamp || '').slice(0, 64),
        status: report.status || 'pending',
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateReportStatusInFirestore(
  reportId: string,
  status: 'reviewed' | 'resolved'
): Promise<void> {
  if (!isVerifiedAdminUser(auth.currentUser)) return;
  const rid = sanitizeDocId(reportId, 'rep');
  const path = `reports/${rid}`;
  try {
    await updateDoc(doc(db, 'reports', rid), { status });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchAllAdminConversationsFromFirestore(): Promise<Record<string, Conversation>> {
  if (!isVerifiedAdminUser(auth.currentUser)) return {};
  const result: Record<string, Conversation> = {};
  try {
    const convSnap = await getDocs(collection(db, 'conversations'));
    for (const cDoc of convSnap.docs) {
      const cData = cDoc.data() as Conversation;
      const cid = cDoc.id;
      const msgQuery = query(
        collection(db, 'conversations', cid, 'messages'),
        orderBy('createdAt', 'asc')
      );
      const msgSnap = await getDocs(msgQuery);
      const messages: ChatMessage[] = msgSnap.docs.map((m) => m.data() as ChatMessage);
      result[cid] = {
        ...cData,
        conversationId: cid,
        messages,
        lastMessage:
          messages[messages.length - 1] ||
          cData.lastMessage || {
            id: '0',
            senderId: 'me',
            text: '',
            timestamp: '',
            read: true,
          },
      };
    }
    return result;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'conversations');
  }
}

export function subscribeAdminCollections(callbacks: {
  onSignInRecords?: (records: SignInRecord[]) => void;
  onReports?: (reports: ProfileReport[]) => void;
}): Unsubscribe {
  if (!isVerifiedAdminUser(auth.currentUser)) {
    return () => {};
  }

  const unsubSignIns = onSnapshot(
    collection(db, 'signInRecords'),
    (snap) => {
      const records: SignInRecord[] = snap.docs.map((d) => d.data() as SignInRecord);
      callbacks.onSignInRecords?.(records);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'signInRecords')
  );

  const unsubReports = onSnapshot(
    collection(db, 'reports'),
    (snap) => {
      const reports: ProfileReport[] = snap.docs.map((d) => d.data() as ProfileReport);
      callbacks.onReports?.(reports);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'reports')
  );

  return () => {
    unsubSignIns();
    unsubReports();
  };
}
