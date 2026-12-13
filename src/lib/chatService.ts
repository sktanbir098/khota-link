import { deleteUser, reauthenticateWithPopup, User } from 'firebase/auth';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  DocumentReference,
  getDoc,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { dataUrlToObjectUrl, splitDataUrlIntoChunks } from './attachments';
import { formatCallLogSummaryText, parseCallLogText } from './callLog';
import { removeAllUserFcmTokens } from './fcm';
import { normalizeAppLanguage } from './i18n';
import {
  AppLanguage,
  ChatChannel,
  ChatInvite,
  ChatMessage,
  ChatRoom,
  CURRENT_POLICY_VERSION,
  DirectoryEntry,
  LIMITS,
  MessageReaction,
  MessageTransport,
  OnlineVisibility,
  PendingDelivery,
  PreparedAttachment,
  ReactionEmoji,
  ReportReason,
  StatusBgGradient,
  StatusComment,
  StatusReaction,
  StatusReactionEmoji,
  TypingStatus,
  UserPrivateInfo,
  UserPublicProfile,
  UserSearchEntry,
  UserSearchResult,
  UserStatus,
} from '../types/chat';
import {
  db,
  googleProvider,
  handleFirestoreError,
  logFirestoreError,
  maskEmail,
  normalizeEmail,
  OperationType,
  sanitizeStr,
  sha256Hex,
} from './firebase';

export function formatFriendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.error === 'string') {
      if (parsed.error.includes('Missing or insufficient permissions')) {
        const provider = parsed?.authInfo?.providerInfo?.[0]?.providerId || 'none';
        const verified = parsed?.authInfo?.emailVerified;
        return `Permission denied (${parsed.operationType || 'write'} on ${parsed.path || 'database'} · provider=${provider}, verified=${verified}).`;
      }
      return parsed.error;
    }
  } catch {
    // Not JSON
  }
  return raw || 'Something went wrong. Please try again.';
}

function reportListenerError(
  err: unknown,
  op: OperationType,
  path: string,
  onError?: (friendlyMessage: string) => void
): void {
  if (isOfflineNetworkError(err)) {
    console.warn(`Firestore listener paused offline (${path})`);
    return;
  }
  const info = logFirestoreError(err, op, path);
  onError?.(formatFriendlyError(JSON.stringify(info)));
}

function makeRandomCode(length = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

const OFFLINE_PROFILE_CACHE_PREFIX = 'kl_cached_profile_v1_';
const OFFLINE_CHATS_CACHE_PREFIX = 'kl_cached_chats_v1_';
const OFFLINE_MSGS_CACHE_PREFIX = 'kl_cached_msgs_v1_';

function serializeTimestampsForStorage(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Timestamp) {
    return { __looplyTs: true, s: value.seconds, n: value.nanoseconds };
  }
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (typeof rec.seconds === 'number' && typeof rec.nanoseconds === 'number' && typeof rec.toDate === 'function') {
      return { __looplyTs: true, s: rec.seconds, n: rec.nanoseconds };
    }
    if (Array.isArray(value)) {
      return value.map((item) => serializeTimestampsForStorage(item));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) {
      out[k] = serializeTimestampsForStorage(v);
    }
    return out;
  }
  return value;
}

function hydrateTimestampsFromStorage<T>(value: unknown): T {
  if (value === null || value === undefined) return value as T;
  if (Array.isArray(value)) {
    return value.map((item) => hydrateTimestampsFromStorage(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (
      rec.__looplyTs === true &&
      typeof rec.s === 'number' &&
      typeof rec.n === 'number'
    ) {
      return new Timestamp(rec.s, rec.n) as unknown as T;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) {
      out[k] = hydrateTimestampsFromStorage(v);
    }
    return out as T;
  }
  return value as T;
}

export function readCachedUserProfile(uid: string): {
  publicProfile: UserPublicProfile;
  privateInfo: UserPrivateInfo;
} | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = localStorage.getItem(`${OFFLINE_PROFILE_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = hydrateTimestampsFromStorage<{
      publicProfile?: UserPublicProfile;
      privateInfo?: UserPrivateInfo;
    }>(JSON.parse(raw));
    if (parsed?.publicProfile?.uid === uid && parsed?.privateInfo?.uid === uid) {
      return {
        publicProfile: parsed.publicProfile,
        privateInfo: parsed.privateInfo,
      };
    }
  } catch {
    // Ignore storage read failure
  }
  return null;
}

function writeCachedUserProfile(
  uid: string,
  publicProfile: UserPublicProfile,
  privateInfo: UserPrivateInfo
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    localStorage.setItem(
      `${OFFLINE_PROFILE_CACHE_PREFIX}${uid}`,
      JSON.stringify(serializeTimestampsForStorage({ publicProfile, privateInfo }))
    );
  } catch {
    // Ignore quota failure
  }
}

export function readCachedChats(uid: string): ChatRoom[] {
  if (typeof window === 'undefined' || !uid) return [];
  try {
    const raw = localStorage.getItem(`${OFFLINE_CHATS_CACHE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = hydrateTimestampsFromStorage<unknown>(JSON.parse(raw));
    return Array.isArray(parsed) ? (parsed as ChatRoom[]) : [];
  } catch {
    return [];
  }
}

export function writeCachedChats(uid: string, chats: ChatRoom[]): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const trimmed = chats.slice(0, 80);
    localStorage.setItem(
      `${OFFLINE_CHATS_CACHE_PREFIX}${uid}`,
      JSON.stringify(serializeTimestampsForStorage(trimmed))
    );
  } catch {
    // Ignore quota failure
  }
}

export function readCachedChatMessages(chatId: string): ChatMessage[] {
  if (typeof window === 'undefined' || !chatId) return [];
  try {
    const raw = localStorage.getItem(`${OFFLINE_MSGS_CACHE_PREFIX}${chatId}`);
    if (!raw) return [];
    const parsed = hydrateTimestampsFromStorage<unknown>(JSON.parse(raw));
    return Array.isArray(parsed) ? (parsed as ChatMessage[]) : [];
  } catch {
    return [];
  }
}

export function writeCachedChatMessages(chatId: string, messages: ChatMessage[]): void {
  if (typeof window === 'undefined' || !chatId) return;
  try {
    const recent = messages.slice(-100).map((m) => ({
      ...m,
      attachmentData:
        typeof m.attachmentData === 'string' && m.attachmentData.length > 24_000
          ? ''
          : m.attachmentData,
    }));
    localStorage.setItem(
      `${OFFLINE_MSGS_CACHE_PREFIX}${chatId}`,
      JSON.stringify(serializeTimestampsForStorage(recent))
    );
  } catch {
    // Ignore quota failure
  }
}

function isOfflineNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const code = (err as { code?: string })?.code || '';
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    msg.includes('client is offline') ||
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('network')
  );
}

export async function ensureUserProfile(
  user: User,
  options?: { birthYear?: number; ageVerified18Plus?: boolean }
): Promise<{
  publicProfile: UserPublicProfile;
  privateInfo: UserPrivateInfo;
}> {
  const displayName = sanitizeStr(
    user.displayName || user.email?.split('@')[0] || 'LoopLy User',
    LIMITS.DISPLAY_NAME_MAX
  );
  const photoUrl = sanitizeStr(user.photoURL || '', LIMITS.PHOTO_URL_MAX);
  const email = sanitizeStr(normalizeEmail(user.email || ''), LIMITS.EMAIL_MAX);
  const maskedEmail = email ? sanitizeStr(maskEmail(email), LIMITS.EMAIL_MAX) : '';

  const cachedProfile = readCachedUserProfile(user.uid);
  const buildOfflineFallback = (): {
    publicProfile: UserPublicProfile;
    privateInfo: UserPrivateInfo;
  } => {
    if (cachedProfile) return cachedProfile;
    const savedLang = normalizeAppLanguage(
      typeof window !== 'undefined' ? localStorage.getItem('kl_lang') : null
    );
    return {
      publicProfile: {
        uid: user.uid,
        displayName: displayName || 'LoopLy User',
        photoUrl,
        bio: 'Available on LoopLy',
        maskedEmail,
        showGmail: true,
        hasPhone: false,
        showOnlineStatus: true,
        onlineVisibility: 'everyone',
        searchable: true,
        onlineStatus: 'offline',
        lastSeenAt: null,
        createdAt: null,
        updatedAt: null,
      },
      privateInfo: {
        uid: user.uid,
        email,
        phoneNumber: '',
        language: savedLang,
        readReceiptsEnabled: true,
        blockedUids: [],
        updatedAt: null,
      },
    };
  };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return buildOfflineFallback();
  }

  const userRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'info');
  await user.getIdTokenResult(false).catch(() => null);

  let existingPublic: UserPublicProfile | null = null;
  let existingPrivate: UserPrivateInfo | null = null;

  const docsPromise = Promise.allSettled([getDoc(userRef), getDoc(privateRef)]);
  const settled = cachedProfile
    ? await Promise.race([
        docsPromise,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 3200)),
      ])
    : await docsPromise;

  if (!settled) {
    return buildOfflineFallback();
  }

  const [pubResult, privResult] = settled;

  if (pubResult.status === 'rejected') {
    if (isOfflineNetworkError(pubResult.reason)) {
      return buildOfflineFallback();
    }
    handleFirestoreError(pubResult.reason, OperationType.GET, `users/${user.uid}`);
  }
  if (pubResult.value.exists()) {
    existingPublic = pubResult.value.data() as UserPublicProfile;
  }

  if (privResult.status === 'rejected') {
    if (isOfflineNetworkError(privResult.reason)) {
      return buildOfflineFallback();
    }
    handleFirestoreError(privResult.reason, OperationType.GET, `users/${user.uid}/private/info`);
  }
  if (privResult.value.exists()) {
    existingPrivate = privResult.value.data() as UserPrivateInfo;
  }

  const batch = writeBatch(db);
  const safeDisplayName = displayName || 'LoopLy User';
  let needsFreshRead = false;

  if (!existingPublic) {
    needsFreshRead = true;
    batch.set(userRef, {
      uid: user.uid,
      displayName: safeDisplayName,
      photoUrl,
      bio: 'Available on LoopLy',
      ...(maskedEmail ? { maskedEmail } : {}),
      showGmail: true,
      hasPhone: false,
      showOnlineStatus: true,
      onlineVisibility: 'everyone',
      searchable: true,
      onlineStatus: 'online',
      lastSeenAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    // Backfill any required schema fields missing on legacy user documents so Firestore rules pass cleanly
    const pubUpdates: Record<string, unknown> = {
      onlineStatus: 'online',
      lastSeenAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof existingPublic.displayName !== 'string' || !existingPublic.displayName.trim()) {
      pubUpdates.displayName = safeDisplayName;
    }
    if (typeof existingPublic.photoUrl !== 'string' || existingPublic.photoUrl.length > LIMITS.PHOTO_URL_MAX) {
      pubUpdates.photoUrl = photoUrl;
    }
    const rawBio = typeof existingPublic.bio === 'string' ? existingPublic.bio.trim() : '';
    if (!rawBio || rawBio === 'Available on KothaLink' || existingPublic.bio.length > LIMITS.BIO_MAX) {
      pubUpdates.bio = sanitizeStr(
        !rawBio || rawBio === 'Available on KothaLink' ? 'Available on LoopLy' : existingPublic.bio,
        LIMITS.BIO_MAX
      );
    }
    const wantsGmailShown = existingPublic.showGmail !== false;
    if (typeof existingPublic.showGmail !== 'boolean') {
      pubUpdates.showGmail = true;
    }
    if (wantsGmailShown && maskedEmail && existingPublic.maskedEmail !== maskedEmail) {
      pubUpdates.maskedEmail = maskedEmail;
    } else if (!wantsGmailShown && existingPublic.maskedEmail) {
      pubUpdates.maskedEmail = '';
    }
    if (typeof existingPublic.hasPhone !== 'boolean') {
      pubUpdates.hasPhone = false;
    }
    if (typeof existingPublic.showOnlineStatus !== 'boolean') {
      pubUpdates.showOnlineStatus = true;
    }
    if (
      existingPublic.onlineVisibility !== 'everyone' &&
      existingPublic.onlineVisibility !== 'contacts' &&
      existingPublic.onlineVisibility !== 'nobody'
    ) {
      pubUpdates.onlineVisibility = existingPublic.showOnlineStatus === false ? 'nobody' : 'everyone';
    }
    batch.update(userRef, pubUpdates);
    existingPublic = {
      ...existingPublic,
      ...(pubUpdates.displayName ? { displayName: String(pubUpdates.displayName) } : {}),
      ...(pubUpdates.photoUrl !== undefined ? { photoUrl: String(pubUpdates.photoUrl) } : {}),
      ...(pubUpdates.bio !== undefined ? { bio: String(pubUpdates.bio) } : {}),
      ...(pubUpdates.maskedEmail !== undefined ? { maskedEmail: String(pubUpdates.maskedEmail) } : {}),
      ...(typeof pubUpdates.showGmail === 'boolean' ? { showGmail: pubUpdates.showGmail } : {}),
      ...(typeof pubUpdates.hasPhone === 'boolean' ? { hasPhone: pubUpdates.hasPhone } : {}),
      ...(typeof pubUpdates.showOnlineStatus === 'boolean' ? { showOnlineStatus: pubUpdates.showOnlineStatus } : {}),
      ...(pubUpdates.onlineVisibility ? { onlineVisibility: pubUpdates.onlineVisibility as OnlineVisibility } : {}),
      onlineStatus: 'online',
    };
  }

  const validBirthYear =
    typeof options?.birthYear === 'number' &&
    Number.isInteger(options.birthYear) &&
    options.birthYear >= 1900 &&
    options.birthYear <= 2030
      ? options.birthYear
      : undefined;
  const shouldMarkAgeVerified = options?.ageVerified18Plus === true;

  if (!existingPrivate) {
    needsFreshRead = true;
    batch.set(privateRef, {
      uid: user.uid,
      email,
      phoneNumber: '',
      language: 'en',
      readReceiptsEnabled: true,
      blockedUids: [],
      acceptedPolicyVersion: CURRENT_POLICY_VERSION,
      acceptedPolicyAt: serverTimestamp(),
      ...(shouldMarkAgeVerified
        ? {
            ageVerified18Plus: true,
            ...(validBirthYear !== undefined ? { birthYear: validBirthYear } : {}),
            ageVerifiedAt: serverTimestamp(),
          }
        : {}),
      updatedAt: serverTimestamp(),
    });
  } else {
    const privUpdates: Record<string, unknown> = {};
    if (email && existingPrivate.email !== email) {
      privUpdates.email = email;
    }
    if (typeof existingPrivate.phoneNumber !== 'string' || !/^\+[0-9]{6,15}$/.test(existingPrivate.phoneNumber)) {
      if (existingPrivate.phoneNumber !== '') {
        privUpdates.phoneNumber = '';
      }
    }
    const normalizedLang = normalizeAppLanguage(existingPrivate.language);
    if (existingPrivate.language !== normalizedLang) {
      privUpdates.language = normalizedLang;
    }
    if (shouldMarkAgeVerified && existingPrivate.ageVerified18Plus !== true) {
      privUpdates.ageVerified18Plus = true;
      if (validBirthYear !== undefined) {
        privUpdates.birthYear = validBirthYear;
      }
      if (!existingPrivate.ageVerifiedAt) {
        privUpdates.ageVerifiedAt = serverTimestamp();
      }
    }
    if (Object.keys(privUpdates).length > 0) {
      privUpdates.updatedAt = serverTimestamp();
      batch.update(privateRef, privUpdates);
      existingPrivate = {
        ...existingPrivate,
        ...(privUpdates.email ? { email: String(privUpdates.email) } : {}),
        ...(privUpdates.phoneNumber !== undefined ? { phoneNumber: String(privUpdates.phoneNumber) } : {}),
        ...(privUpdates.language ? { language: privUpdates.language as AppLanguage } : {}),
        ...(privUpdates.ageVerified18Plus === true
          ? {
              ageVerified18Plus: true,
              ...(validBirthYear !== undefined ? { birthYear: validBirthYear } : {}),
            }
          : {}),
      };
    }
  }

  try {
    const commitPromise = batch.commit();
    if (cachedProfile && existingPublic && existingPrivate) {
      const raced = await Promise.race([
        commitPromise.then(() => 'committed' as const),
        new Promise<'timeout'>((resolve) => window.setTimeout(() => resolve('timeout'), 3000)),
      ]);
      if (raced === 'timeout') {
        commitPromise.catch(() => {});
        const resolved = { publicProfile: existingPublic, privateInfo: existingPrivate };
        writeCachedUserProfile(user.uid, resolved.publicProfile, resolved.privateInfo);
        return resolved;
      }
    } else {
      await commitPromise;
    }
  } catch (err) {
    if (isOfflineNetworkError(err)) {
      const offline = buildOfflineFallback();
      const resolved = {
        publicProfile: existingPublic || offline.publicProfile,
        privateInfo: existingPrivate || offline.privateInfo,
      };
      writeCachedUserProfile(user.uid, resolved.publicProfile, resolved.privateInfo);
      return resolved;
    }
    needsFreshRead = true;
    // If an existing user document has legacy/extra fields or missing createdAt, repair it cleanly
    if (existingPublic || existingPrivate) {
      try {
        if (existingPublic) {
          await deleteDoc(userRef).catch(() => null);
          await setDoc(userRef, {
            uid: user.uid,
            displayName: sanitizeStr(existingPublic.displayName || safeDisplayName, LIMITS.DISPLAY_NAME_MAX) || 'LoopLy User',
            photoUrl: sanitizeStr(existingPublic.photoUrl || photoUrl, LIMITS.PHOTO_URL_MAX),
            bio: sanitizeStr(existingPublic.bio || 'Available on LoopLy', LIMITS.BIO_MAX),
            ...(maskedEmail ? { maskedEmail } : {}),
            hasPhone: false,
            showOnlineStatus: typeof existingPublic.showOnlineStatus === 'boolean' ? existingPublic.showOnlineStatus : true,
            searchable: existingPublic.searchable !== false,
            onlineStatus: 'online',
            lastSeenAt: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        if (existingPrivate) {
          await deleteDoc(privateRef).catch(() => null);
        }
        const safePinned = Array.isArray(existingPrivate?.pinnedChatIds)
          ? existingPrivate.pinnedChatIds
              .filter((id): id is string => typeof id === 'string' && LIMITS.ID_PATTERN.test(id) && id.length <= LIMITS.ID_MAX)
              .slice(0, LIMITS.PINNED_CHATS_MAX)
          : [];
        const safeBlocked = Array.isArray(existingPrivate?.blockedUids)
          ? existingPrivate.blockedUids
              .filter((id): id is string => typeof id === 'string' && LIMITS.ID_PATTERN.test(id) && id.length <= LIMITS.ID_MAX)
              .slice(0, LIMITS.BLOCKED_USERS_MAX)
          : [];
        const preserveAgeVerified =
          shouldMarkAgeVerified || existingPrivate?.ageVerified18Plus === true;
        const preserveBirthYear =
          validBirthYear ??
          (typeof existingPrivate?.birthYear === 'number' &&
          existingPrivate.birthYear >= 1900 &&
          existingPrivate.birthYear <= 2030
            ? existingPrivate.birthYear
            : undefined);
        await setDoc(privateRef, {
          uid: user.uid,
          email: email || sanitizeStr(existingPrivate?.email || '', LIMITS.EMAIL_MAX),
          phoneNumber: '',
          language: normalizeAppLanguage(existingPrivate?.language),
          readReceiptsEnabled: existingPrivate?.readReceiptsEnabled !== false,
          ...(safeBlocked.length > 0 ? { blockedUids: safeBlocked } : {}),
          ...(safePinned.length > 0 ? { pinnedChatIds: safePinned } : {}),
          ...(preserveAgeVerified
            ? {
                ageVerified18Plus: true,
                ...(preserveBirthYear !== undefined ? { birthYear: preserveBirthYear } : {}),
                ageVerifiedAt: serverTimestamp(),
              }
            : {}),
          updatedAt: serverTimestamp(),
        });
      } catch (repairErr) {
        if (isOfflineNetworkError(repairErr)) {
          return buildOfflineFallback();
        }
        handleFirestoreError(repairErr, OperationType.WRITE, `users/${user.uid}`);
      }
    } else {
      handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
    }
  }

  // Register/sync SHA-256 email directory entry in background so sign-in/boot is instant
  if (email) {
    const dirName = sanitizeStr(existingPublic?.displayName || safeDisplayName, LIMITS.DISPLAY_NAME_MAX) || 'LoopLy User';
    const dirPhoto = sanitizeStr(existingPublic?.photoUrl || photoUrl, LIMITS.PHOTO_URL_MAX);
    void (async () => {
      try {
        const emailHash = await sha256Hex(email);
        const dirRef = doc(db, 'email_directory', emailHash);
        const dirSnap = await getDoc(dirRef).catch(() => null);
        if (!dirSnap || !dirSnap.exists()) {
          await setDoc(dirRef, {
            uid: user.uid,
            displayName: dirName,
            photoUrl: dirPhoto,
            updatedAt: serverTimestamp(),
          });
        } else if (dirSnap.data()?.uid === user.uid) {
          const existingDir = dirSnap.data();
          if (existingDir?.displayName !== dirName || existingDir?.photoUrl !== dirPhoto) {
            await updateDoc(dirRef, {
              displayName: dirName,
              photoUrl: dirPhoto,
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch {
        // Non-fatal: user profile is already saved
      }
    })();
  }

  const resolvedPublic =
    !needsFreshRead && existingPublic
      ? existingPublic
      : ((await getDoc(userRef).catch((e) =>
          handleFirestoreError(e, OperationType.GET, `users/${user.uid}`)
        )).data() as UserPublicProfile);

  const resolvedPrivate =
    !needsFreshRead && existingPrivate
      ? existingPrivate
      : ((await getDoc(privateRef).catch((e) =>
          handleFirestoreError(e, OperationType.GET, `users/${user.uid}/private/info`)
        )).data() as UserPrivateInfo);

  if (resolvedPublic && resolvedPublic.searchable !== false) {
    void syncUserSearchBuckets({
      uid: user.uid,
      displayName: resolvedPublic.displayName,
      photoUrl: resolvedPublic.photoUrl,
      bio: resolvedPublic.bio,
      maskedEmail:
        resolvedPublic.showGmail === false ? '' : resolvedPublic.maskedEmail || maskedEmail,
      email: email || resolvedPrivate?.email || '',
    }).catch((syncErr) => {
      console.warn('Search index sync warning:', syncErr);
    });
  }

  void warmPublicDirectoryCache();

  if (resolvedPublic && resolvedPrivate) {
    writeCachedUserProfile(user.uid, resolvedPublic, resolvedPrivate);
  }

  return {
    publicProfile: resolvedPublic,
    privateInfo: resolvedPrivate,
  };
}

export async function saveAgeVerification(params: {
  uid: string;
  birthYear?: number;
}): Promise<void> {
  if (!params.uid || !LIMITS.ID_PATTERN.test(params.uid)) return;
  const year =
    typeof params.birthYear === 'number' && Number.isFinite(params.birthYear)
      ? Math.trunc(params.birthYear)
      : undefined;
  if (year !== undefined && (year < 1900 || year > 2030)) {
    throw new Error('Invalid birth year.');
  }
  const privateRef = doc(db, 'users', params.uid, 'private', 'info');
  try {
    await updateDoc(privateRef, {
      ageVerified18Plus: true,
      ...(year !== undefined ? { birthYear: year } : {}),
      ageVerifiedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${params.uid}/private/info`);
  }
}

export async function removeUserSearchBuckets(uid: string): Promise<void> {
  if (typeof window === 'undefined' || !uid || !LIMITS.ID_PATTERN.test(uid)) return;
  try {
    const raw = localStorage.getItem(`${SEARCH_CACHE_KEY_PREFIX}${uid}`);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { prefixes?: string[] };
    if (Array.isArray(parsed.prefixes)) {
      const batch = writeBatch(db);
      let count = 0;
      for (const p of parsed.prefixes) {
        if (typeof p === 'string' && LIMITS.ID_PATTERN.test(p) && p.length >= 3) {
          batch.delete(doc(db, 'search_buckets', p, 'users', uid));
          prefixBucketCache.delete(p);
          count += 1;
        }
      }
      if (count > 0) await batch.commit();
    }
    localStorage.removeItem(`${SEARCH_CACHE_KEY_PREFIX}${uid}`);
  } catch {
    // Non-fatal cleanup
  }
}

export async function updateUserSettings(params: {
  uid: string;
  email: string;
  displayName: string;
  bio: string;
  photoUrl: string;
  language: AppLanguage;
  showGmail?: boolean;
  onlineVisibility?: OnlineVisibility;
  showOnlineStatus?: boolean;
  searchable?: boolean;
  readReceiptsEnabled?: boolean;
}): Promise<void> {
  const cleanName = sanitizeStr(params.displayName, LIMITS.DISPLAY_NAME_MAX) || 'LoopLy User';
  const rawBio = sanitizeStr(params.bio, LIMITS.BIO_MAX);
  const cleanBio = rawBio || 'Available on LoopLy';
  const cleanPhoto = sanitizeStr(params.photoUrl, LIMITS.PHOTO_URL_MAX);
  const showGmail = params.showGmail !== false;
  const normalizedEmail = params.email ? normalizeEmail(params.email) : '';
  const nextMaskedEmail =
    showGmail && normalizedEmail
      ? sanitizeStr(maskEmail(normalizedEmail), LIMITS.EMAIL_MAX)
      : '';

  const batch = writeBatch(db);
  const userRef = doc(db, 'users', params.uid);
  const privateRef = doc(db, 'users', params.uid, 'private', 'info');

  const userUpdates: Record<string, unknown> = {
    displayName: cleanName,
    bio: cleanBio,
    photoUrl: cleanPhoto,
    showGmail,
    maskedEmail: nextMaskedEmail,
    hasPhone: false,
    updatedAt: serverTimestamp(),
  };

  if (
    params.onlineVisibility === 'everyone' ||
    params.onlineVisibility === 'contacts' ||
    params.onlineVisibility === 'nobody'
  ) {
    userUpdates.onlineVisibility = params.onlineVisibility;
    userUpdates.showOnlineStatus = params.onlineVisibility !== 'nobody';
  } else if (typeof params.showOnlineStatus === 'boolean') {
    userUpdates.showOnlineStatus = params.showOnlineStatus;
    userUpdates.onlineVisibility = params.showOnlineStatus ? 'everyone' : 'nobody';
  }

  if (typeof params.searchable === 'boolean') {
    userUpdates.searchable = params.searchable;
  }
  batch.update(userRef, userUpdates);

  const privUpdates: Record<string, unknown> = {
    phoneNumber: '',
    language: normalizeAppLanguage(params.language),
    updatedAt: serverTimestamp(),
  };
  if (typeof params.readReceiptsEnabled === 'boolean') {
    privUpdates.readReceiptsEnabled = params.readReceiptsEnabled;
  }
  batch.update(privateRef, privUpdates);

  // Update email directory display name and avatar if email exists
  if (normalizedEmail) {
    const emailHash = await sha256Hex(normalizedEmail);
    const emailDirRef = doc(db, 'email_directory', emailHash);
    try {
      const snap = await getDoc(emailDirRef);
      if (snap.exists() && snap.data().uid === params.uid) {
        batch.update(emailDirRef, {
          displayName: cleanName,
          photoUrl: cleanPhoto,
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Ignore if not present
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${params.uid}`);
  }

  liveProfileCache.delete(params.uid);
  publicDirectoryCache = null;

  if (params.searchable === false) {
    void removeUserSearchBuckets(params.uid);
  } else {
    void syncUserSearchBuckets({
      uid: params.uid,
      displayName: cleanName,
      photoUrl: cleanPhoto,
      bio: cleanBio,
      maskedEmail: nextMaskedEmail,
      email: normalizedEmail,
      force: true,
    }).catch((syncErr) => {
      console.warn('Search index sync warning:', syncErr);
    });
  }
}

export async function updatePinnedChats(params: {
  uid: string;
  pinnedChatIds: string[];
}): Promise<void> {
  if (!params.uid || !LIMITS.ID_PATTERN.test(params.uid)) return;
  const seen = new Set<string>();
  const cleanIds: string[] = [];
  for (const rawId of params.pinnedChatIds) {
    if (typeof rawId !== 'string') continue;
    const trimmed = rawId.trim();
    if (!trimmed || trimmed.length > LIMITS.ID_MAX || !LIMITS.ID_PATTERN.test(trimmed)) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    cleanIds.push(trimmed);
    if (cleanIds.length >= LIMITS.PINNED_CHATS_MAX) break;
  }

  const privateRef = doc(db, 'users', params.uid, 'private', 'info');
  try {
    await updateDoc(privateRef, {
      pinnedChatIds: cleanIds,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${params.uid}/private/info`);
  }
}

export async function updateBlockedUsers(params: {
  uid: string;
  blockedUids: string[];
}): Promise<void> {
  if (!params.uid || !LIMITS.ID_PATTERN.test(params.uid)) return;
  const seen = new Set<string>();
  const cleanIds: string[] = [];
  for (const rawId of params.blockedUids) {
    if (typeof rawId !== 'string') continue;
    const trimmed = rawId.trim();
    if (!trimmed || trimmed === params.uid || trimmed.length > LIMITS.ID_MAX || !LIMITS.ID_PATTERN.test(trimmed)) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    cleanIds.push(trimmed);
    if (cleanIds.length >= LIMITS.BLOCKED_USERS_MAX) break;
  }

  const privateRef = doc(db, 'users', params.uid, 'private', 'info');
  try {
    await updateDoc(privateRef, {
      blockedUids: cleanIds,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${params.uid}/private/info`);
  }
}

export async function acceptPolicyVersion(params: {
  uid: string;
  version?: string;
}): Promise<void> {
  if (!params.uid || !LIMITS.ID_PATTERN.test(params.uid)) return;
  const safeVersion = sanitizeStr(params.version || CURRENT_POLICY_VERSION, LIMITS.POLICY_VERSION_MAX) || CURRENT_POLICY_VERSION;
  const privateRef = doc(db, 'users', params.uid, 'private', 'info');
  try {
    await updateDoc(privateRef, {
      acceptedPolicyVersion: safeVersion,
      acceptedPolicyAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${params.uid}/private/info`);
  }
}

export async function submitUserReport(params: {
  reporterUid: string;
  reportedUid: string;
  chatId?: string;
  reason: ReportReason;
  details?: string;
}): Promise<string> {
  if (!params.reporterUid || !LIMITS.ID_PATTERN.test(params.reporterUid)) {
    throw new Error('Authentication required.');
  }
  if (!params.reportedUid || !LIMITS.ID_PATTERN.test(params.reportedUid) || params.reportedUid === params.reporterUid) {
    throw new Error('Invalid target account.');
  }
  const cleanChatId = params.chatId && LIMITS.ID_PATTERN.test(params.chatId)
    ? params.chatId.slice(0, LIMITS.ID_MAX)
    : '';
  const cleanDetails = sanitizeStr(params.details || '', LIMITS.REPORT_DETAILS_MAX);
  const reportRef = doc(collection(db, 'reports'));
  try {
    await setDoc(reportRef, {
      id: reportRef.id,
      reporterUid: params.reporterUid,
      reportedUid: params.reportedUid,
      chatId: cleanChatId,
      reason: params.reason,
      details: cleanDetails,
      status: 'open',
      createdAt: serverTimestamp(),
    });
    return reportRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reports/${reportRef.id}`);
  }
}

export function exportMyUserData(params: {
  publicProfile: UserPublicProfile;
  privateInfo: UserPrivateInfo;
  chats: ChatRoom[];
  statuses: UserStatus[];
}): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'LoopLy',
    policyVersion: params.privateInfo.acceptedPolicyVersion || CURRENT_POLICY_VERSION,
    account: {
      uid: params.publicProfile.uid,
      displayName: params.publicProfile.displayName,
      bio: params.publicProfile.bio,
      email: params.privateInfo.email,
      language: params.privateInfo.language,
      showOnlineStatus: params.publicProfile.showOnlineStatus !== false,
      searchable: params.publicProfile.searchable !== false,
      readReceiptsEnabled: params.privateInfo.readReceiptsEnabled !== false,
      pinnedChatIds: params.privateInfo.pinnedChatIds || [],
      blockedUids: params.privateInfo.blockedUids || [],
    },
    conversations: params.chats.map((c) => ({
      id: c.id,
      channel: c.channel,
      title: c.title,
      peerName: c.peerName,
      lastMessageText: c.lastMessageText,
      lastMessageAt: c.lastMessageAt?.toDate?.()?.toISOString?.() || null,
      createdAt: c.createdAt?.toDate?.()?.toISOString?.() || null,
    })),
    activeStatuses: params.statuses
      .filter((s) => s.uid === params.publicProfile.uid)
      .map((s) => ({
        id: s.id,
        mediaType: s.mediaType,
        text: s.text,
        createdAt: s.createdAt?.toDate?.()?.toISOString?.() || null,
        expiresAt: s.expiresAt?.toDate?.()?.toISOString?.() || null,
      })),
  };

  const jsonStr = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `looply-my-data-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function updateUserPresence(
  uid: string,
  onlineStatus: 'online' | 'away' | 'offline'
): Promise<void> {
  if (!uid) return;
  try {
    await updateDoc(doc(db, 'users', uid), {
      onlineStatus,
      lastSeenAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Presence heartbeat is best-effort; ignore transient network/unmount issues
  }
}

const SEARCH_BUCKET_TTL_MS = 60_000;
const PUBLIC_DIRECTORY_TTL_MS = 60_000;
const LIVE_PROFILE_TTL_MS = 30_000;
const SEARCH_CACHE_KEY_PREFIX = 'kl_search_idx_v2_';

const prefixBucketCache = new Map<string, { fetchedAt: number; entries: UserSearchEntry[] }>();
const inflightBucketQueries = new Map<string, Promise<UserSearchEntry[]>>();
const liveProfileCache = new Map<string, { fetchedAt: number; profile: UserPublicProfile }>();
let publicDirectoryCache: { fetchedAt: number; users: UserPublicProfile[] } | null = null;
let inflightDirectoryQuery: Promise<UserPublicProfile[]> | null = null;

export function encodeSearchPrefix3(rawToken: string): string | null {
  const cleaned = rawToken.trim().toLowerCase().replace(/^[^a-z0-9\p{L}\p{N}]+/u, '');
  const chars = Array.from(cleaned);
  if (chars.length < 3) return null;
  const p3 = chars.slice(0, 3).join('');
  if (/^[a-z0-9]{3}$/.test(p3)) {
    return p3;
  }
  const bytes = new TextEncoder().encode(p3);
  let hex = '';
  for (const b of bytes) {
    hex += b.toString(16).padStart(2, '0');
  }
  const encoded = `u_${hex}`;
  if (encoded.length < 3 || encoded.length > LIMITS.SEARCH_PREFIX_MAX || !LIMITS.ID_PATTERN.test(encoded)) {
    return null;
  }
  return encoded;
}

function buildUserSearchMetadata(params: {
  displayName: string;
  email?: string;
}): { prefixes: string[]; searchTerms: string[] } {
  const cleanName = params.displayName.trim().toLowerCase();
  const nameWords = cleanName.split(/[\s._-]+/).filter(Boolean);
  const collapsedName = cleanName.replace(/[^a-z0-9\p{L}\p{N}]/gu, '');

  const localPart = params.email ? normalizeEmail(params.email).split('@')[0] || '' : '';
  const emailTokens = localPart ? localPart.split(/[._-]+/).filter(Boolean) : [];

  const prefixSet = new Set<string>();
  const addPrefixFrom = (tok: string) => {
    const p = encodeSearchPrefix3(tok);
    if (p) prefixSet.add(p);
  };

  addPrefixFrom(cleanName);
  if (collapsedName.length >= 3) addPrefixFrom(collapsedName);
  nameWords.forEach(addPrefixFrom);
  emailTokens.forEach(addPrefixFrom);

  const prefixes = Array.from(prefixSet).slice(0, 6);

  // Store displayName tokens + only safe 6-char prefixes of email tokens (never expose full email)
  const termSet = new Set<string>();
  if (cleanName) termSet.add(cleanName.slice(0, 80));
  if (collapsedName.length >= 2) termSet.add(collapsedName.slice(0, 80));
  for (const w of nameWords) {
    if (w.length >= 2) termSet.add(w.slice(0, 80));
  }
  for (const et of emailTokens) {
    if (et.length >= 3) termSet.add(et.slice(0, 6));
  }
  if (termSet.size === 0) {
    termSet.add('user');
  }

  return {
    prefixes,
    searchTerms: Array.from(termSet).slice(0, LIMITS.SEARCH_TERMS_MAX),
  };
}

export async function syncUserSearchBuckets(params: {
  uid: string;
  displayName: string;
  photoUrl: string;
  bio: string;
  maskedEmail: string;
  email?: string;
  force?: boolean;
}): Promise<void> {
  if (!params.uid || !LIMITS.ID_PATTERN.test(params.uid)) return;
  const cleanName = sanitizeStr(params.displayName, LIMITS.DISPLAY_NAME_MAX) || 'LoopLy User';
  const cleanPhoto = sanitizeStr(params.photoUrl, LIMITS.PHOTO_URL_MAX);
  const cleanBio = sanitizeStr(params.bio, LIMITS.BIO_MAX);
  const cleanMasked = sanitizeStr(params.maskedEmail, LIMITS.EMAIL_MAX);

  const { prefixes, searchTerms } = buildUserSearchMetadata({
    displayName: cleanName,
    email: params.email,
  });
  if (prefixes.length === 0) return;

  const sig = JSON.stringify([cleanName, cleanPhoto, cleanBio, cleanMasked, prefixes, searchTerms]);
  let prevPrefixes: string[] = [];
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(`${SEARCH_CACHE_KEY_PREFIX}${params.uid}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { sig?: string; prefixes?: string[] };
        if (Array.isArray(parsed.prefixes)) {
          prevPrefixes = parsed.prefixes;
        }
        if (!params.force && parsed.sig === sig) {
          return;
        }
      }
    } catch {
      // Ignore storage parse error
    }
  }

  const batch = writeBatch(db);
  for (const prefix of prefixes) {
    batch.set(doc(db, 'search_buckets', prefix, 'users', params.uid), {
      uid: params.uid,
      prefix,
      displayName: cleanName,
      photoUrl: cleanPhoto,
      bio: cleanBio,
      maskedEmail: cleanMasked,
      searchTerms,
      updatedAt: serverTimestamp(),
    });
  }

  for (const oldPrefix of prevPrefixes) {
    if (!prefixes.includes(oldPrefix) && LIMITS.ID_PATTERN.test(oldPrefix) && oldPrefix.length >= 3) {
      batch.delete(doc(db, 'search_buckets', oldPrefix, 'users', params.uid));
    }
  }

  await batch.commit();

  // Invalidate local bucket cache for updated prefixes so user sees fresh info immediately
  for (const p of prefixes) {
    prefixBucketCache.delete(p);
  }

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(
        `${SEARCH_CACHE_KEY_PREFIX}${params.uid}`,
        JSON.stringify({ sig, prefixes })
      );
    } catch {
      // Ignore storage quota errors
    }
  }
}

async function fetchSearchBucket(prefix3: string): Promise<UserSearchEntry[]> {
  const cached = prefixBucketCache.get(prefix3);
  if (cached && Date.now() - cached.fetchedAt < SEARCH_BUCKET_TTL_MS) {
    return cached.entries;
  }

  const existingInflight = inflightBucketQueries.get(prefix3);
  if (existingInflight) {
    return existingInflight;
  }

  const req = (async () => {
    try {
      const snap = await getDocs(
        query(
          collection(db, 'search_buckets', prefix3, 'users'),
          where('prefix', '==', prefix3),
          limit(LIMITS.SEARCH_BUCKET_LIMIT)
        )
      );
      const entries = snap.docs.map((d) => d.data() as UserSearchEntry);
      prefixBucketCache.set(prefix3, { fetchedAt: Date.now(), entries });
      return entries;
    } catch (err) {
      console.warn(`Search bucket query failed for "${prefix3}":`, err);
      return [];
    } finally {
      inflightBucketQueries.delete(prefix3);
    }
  })();

  inflightBucketQueries.set(prefix3, req);
  return req;
}

function buildCaseVariants(rawToken: string): string[] {
  const clean = rawToken.trim();
  if (!clean) return [];
  const lower = clean.toLowerCase();
  const title = clean
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
  const upperFirst = clean.charAt(0).toUpperCase() + clean.slice(1);
  return Array.from(new Set([clean, title, lower, upperFirst])).slice(0, 3);
}

async function fetchPublicUsersDirectory(): Promise<UserPublicProfile[]> {
  if (publicDirectoryCache && Date.now() - publicDirectoryCache.fetchedAt < PUBLIC_DIRECTORY_TTL_MS) {
    return publicDirectoryCache.users;
  }
  if (inflightDirectoryQuery) {
    return inflightDirectoryQuery;
  }
  const req = (async () => {
    try {
      const snap = await getDocs(
        query(
          collection(db, 'users'),
          where('displayName', '>=', ''),
          limit(100)
        )
      );
      const now = Date.now();
      const users = snap.docs
        .map((d) => d.data() as UserPublicProfile)
        .filter((u) => Boolean(u && u.uid && u.displayName && u.searchable !== false));
      for (const prof of users) {
        liveProfileCache.set(prof.uid, { fetchedAt: now, profile: prof });
      }
      publicDirectoryCache = { fetchedAt: now, users };
      return users;
    } catch (err) {
      console.warn('Public directory fallback query failed:', err);
      return publicDirectoryCache?.users || [];
    } finally {
      inflightDirectoryQuery = null;
    }
  })();
  inflightDirectoryQuery = req;
  return req;
}

export async function warmPublicDirectoryCache(): Promise<void> {
  await fetchPublicUsersDirectory().catch(() => {});
}

async function fetchUsersByDisplayNamePrefix(rawQuery: string): Promise<UserPublicProfile[]> {
  const clean = rawQuery.trim();
  if (Array.from(clean).length < 2) return [];
  const firstWord = clean.split(/\s+/).filter(Boolean)[0] || clean;
  const variants = buildCaseVariants(firstWord.slice(0, 24));
  if (variants.length === 0) return [];

  const settled = await Promise.allSettled(
    variants.map((variant) =>
      getDocs(
        query(
          collection(db, 'users'),
          where('displayName', '>=', variant),
          where('displayName', '<=', `${variant}\uf8ff`),
          limit(25)
        )
      )
    )
  );

  const now = Date.now();
  const byUid = new Map<string, UserPublicProfile>();
  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    for (const d of res.value.docs) {
      const prof = d.data() as UserPublicProfile;
      if (!prof || !prof.uid || !prof.displayName) continue;
      byUid.set(prof.uid, prof);
      liveProfileCache.set(prof.uid, { fetchedAt: now, profile: prof });
    }
  }
  return Array.from(byUid.values());
}

function scoreSearchCandidate(
  candidate: {
    displayName: string;
    bio: string;
    maskedEmail: string;
    searchTerms: string[];
  },
  fullQueryLower: string,
  queryWords: string[],
  isKnownLocal: boolean
): number {
  const nameLower = (candidate.displayName || '').toLowerCase();
  const collapsedName = nameLower.replace(/[^a-z0-9\p{L}\p{N}]/gu, '');
  const collapsedQuery = fullQueryLower.replace(/[^a-z0-9\p{L}\p{N}]/gu, '');
  const bioLower = (candidate.bio || '').toLowerCase();
  const maskedLower = (candidate.maskedEmail || '').toLowerCase();
  const nameWords = nameLower.split(/[\s._-]+/).filter(Boolean);
  const termsLower = candidate.searchTerms.map((s) => s.toLowerCase());

  // Every meaningful query token (>= 2 chars) must match at least one surface
  for (const qw of queryWords) {
    if (qw.length < 2) continue;
    const matchesWord =
      nameLower.includes(qw) ||
      (collapsedName.length >= 2 && collapsedName.includes(qw)) ||
      termsLower.some((t) => t.startsWith(qw) || t.includes(qw) || (t.length >= 6 && qw.startsWith(t))) ||
      maskedLower.startsWith(qw) ||
      bioLower.includes(qw);
    if (!matchesWord) return 0;
  }

  let score = 0;
  if (nameLower === fullQueryLower) score += 130;
  else if (nameLower.startsWith(fullQueryLower)) score += 100;
  else if (collapsedQuery.length >= 3 && collapsedName.startsWith(collapsedQuery)) score += 88;

  const firstToken = queryWords[0] || fullQueryLower;
  if (nameWords.some((nw) => nw.startsWith(firstToken))) score += 75;
  if (termsLower.some((t) => t.startsWith(firstToken))) score += 60;
  if (maskedLower.startsWith(firstToken.slice(0, 2))) score += 15;
  if (nameLower.includes(fullQueryLower)) score += 35;
  if (bioLower.includes(fullQueryLower)) score += 15;
  if (score === 0 && queryWords.length > 0) score = 20;
  if (isKnownLocal) score += 8;

  return score;
}

export function getInstantLocalUserMatches(params: {
  queryText: string;
  currentUid: string;
  knownProfiles?: Record<string, UserPublicProfile>;
  blockedUids?: string[];
}): UserSearchResult[] {
  const fullQueryLower = params.queryText.trim().toLowerCase();
  if (fullQueryLower.length < 2) return [];
  const blockedSet = new Set(params.blockedUids || []);
  const queryWords = fullQueryLower.split(/[\s._-]+/).filter(Boolean);
  const known = params.knownProfiles || {};
  const results = new Map<string, UserSearchResult>();

  // 1. Synchronous check against already-loaded peer profiles
  for (const prof of Object.values(known)) {
    if (!prof || prof.uid === params.currentUid || blockedSet.has(prof.uid) || prof.searchable === false) continue;
    const score = scoreSearchCandidate(
      {
        displayName: prof.displayName,
        bio: prof.bio || '',
        maskedEmail: prof.maskedEmail || '',
        searchTerms: [prof.displayName],
      },
      fullQueryLower,
      queryWords,
      true
    );
    if (score > 0) {
      results.set(prof.uid, {
        uid: prof.uid,
        displayName: prof.displayName,
        photoUrl: prof.photoUrl || '',
        bio: prof.bio || '',
        maskedEmail: prof.showGmail === false ? '' : prof.maskedEmail || '',
        showGmail: prof.showGmail !== false,
        onlineStatus: prof.onlineStatus,
        lastSeenAt: prof.lastSeenAt,
        showOnlineStatus: prof.showOnlineStatus,
        onlineVisibility: prof.onlineVisibility,
        score,
      });
    }
  }

  // 2. Synchronous check against warm in-memory public directory cache
  if (publicDirectoryCache) {
    for (const prof of publicDirectoryCache.users) {
      if (!prof || prof.uid === params.currentUid || blockedSet.has(prof.uid) || prof.searchable === false) continue;
      const score = scoreSearchCandidate(
        {
          displayName: prof.displayName,
          bio: prof.bio || '',
          maskedEmail: prof.showGmail === false ? '' : prof.maskedEmail || '',
          searchTerms: [prof.displayName],
        },
        fullQueryLower,
        queryWords,
        Boolean(known[prof.uid])
      );
      if (score > 0) {
        const existing = results.get(prof.uid);
        if (!existing || score > existing.score) {
          results.set(prof.uid, {
            uid: prof.uid,
            displayName: prof.displayName,
            photoUrl: prof.photoUrl || '',
            bio: prof.bio || '',
            maskedEmail: prof.showGmail === false ? '' : prof.maskedEmail || '',
            showGmail: prof.showGmail !== false,
            onlineStatus: prof.onlineStatus,
            lastSeenAt: prof.lastSeenAt,
            showOnlineStatus: prof.showOnlineStatus,
            onlineVisibility: prof.onlineVisibility,
            score,
          });
        }
      }
    }
  }

  // 3. Synchronous check against any warm in-memory 3-letter bucket cache
  const primaryToken =
    queryWords.find((w) => Array.from(w).length >= 3) ||
    fullQueryLower.replace(/[^a-z0-9\p{L}\p{N}]/gu, '');
  const prefix3 = primaryToken ? encodeSearchPrefix3(primaryToken) : null;
  if (prefix3) {
    const cached = prefixBucketCache.get(prefix3);
    if (cached) {
      for (const entry of cached.entries) {
        if (!entry || entry.uid === params.currentUid || blockedSet.has(entry.uid)) continue;
        const score = scoreSearchCandidate(
          {
            displayName: entry.displayName,
            bio: entry.bio || '',
            maskedEmail: entry.maskedEmail || '',
            searchTerms: Array.isArray(entry.searchTerms) ? entry.searchTerms : [],
          },
          fullQueryLower,
          queryWords,
          Boolean(known[entry.uid])
        );
        if (score > 0) {
          const existing = results.get(entry.uid);
          const liveProf = known[entry.uid] || liveProfileCache.get(entry.uid)?.profile;
          if (!existing || score > existing.score) {
            const hideGmail = liveProf?.showGmail === false;
            results.set(entry.uid, {
              uid: entry.uid,
              displayName: liveProf?.displayName || entry.displayName,
              photoUrl: liveProf?.photoUrl || entry.photoUrl || '',
              bio: liveProf?.bio || entry.bio || '',
              maskedEmail: hideGmail ? '' : liveProf?.maskedEmail || entry.maskedEmail || '',
              showGmail: liveProf?.showGmail !== false,
              onlineStatus: liveProf?.onlineStatus,
              lastSeenAt: liveProf?.lastSeenAt,
              showOnlineStatus: liveProf?.showOnlineStatus,
              onlineVisibility: liveProf?.onlineVisibility,
              score,
            });
          }
        }
      }
    }
  }

  return Array.from(results.values())
    .sort((a, b) => b.score - a.score || a.displayName.localeCompare(b.displayName))
    .slice(0, 15);
}

export async function searchUserProfiles(params: {
  queryText: string;
  currentUid: string;
  knownProfiles?: Record<string, UserPublicProfile>;
  blockedUids?: string[];
}): Promise<UserSearchResult[]> {
  const fullQueryLower = params.queryText.trim().toLowerCase();
  const blockedSet = new Set(params.blockedUids || []);
  if (Array.from(fullQueryLower).length < 3) {
    return getInstantLocalUserMatches(params);
  }

  const queryWords = fullQueryLower.split(/[\s._-]+/).filter(Boolean);
  const primaryToken =
    queryWords.find((w) => Array.from(w).length >= 3) ||
    fullQueryLower.replace(/[^a-z0-9\p{L}\p{N}]/gu, '');
  const prefix3 = primaryToken ? encodeSearchPrefix3(primaryToken) : null;

  const isExactEmailLike = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(fullQueryLower);
  const [bucketEntries, prefixUsers, directoryUsers, emailMatch] = await Promise.all([
    prefix3 ? fetchSearchBucket(prefix3) : Promise.resolve([] as UserSearchEntry[]),
    fetchUsersByDisplayNamePrefix(params.queryText),
    fetchPublicUsersDirectory(),
    isExactEmailLike
      ? (async (): Promise<UserPublicProfile | null> => {
          try {
            const hash = await sha256Hex(normalizeEmail(fullQueryLower));
            const dirSnap = await getDoc(doc(db, 'email_directory', hash));
            if (!dirSnap.exists()) return null;
            const entry = dirSnap.data() as DirectoryEntry;
            if (!entry?.uid || entry.uid === params.currentUid || blockedSet.has(entry.uid)) return null;
            const pubSnap = await getDoc(doc(db, 'users', entry.uid));
            if (pubSnap.exists()) {
              const prof = pubSnap.data() as UserPublicProfile;
              liveProfileCache.set(prof.uid, { fetchedAt: Date.now(), profile: prof });
              return prof;
            }
            return {
              uid: entry.uid,
              displayName: entry.displayName,
              photoUrl: entry.photoUrl,
              bio: '',
              maskedEmail: maskEmail(fullQueryLower),
              hasPhone: false,
              onlineStatus: 'offline',
              lastSeenAt: null,
              createdAt: null,
              updatedAt: null,
            };
          } catch {
            return null;
          }
        })()
      : Promise.resolve(null),
  ]);

  const known = params.knownProfiles || {};
  const merged = new Map<string, UserSearchResult>();

  // 1. Local known profiles
  for (const item of getInstantLocalUserMatches(params)) {
    merged.set(item.uid, item);
  }

  // 2. Exact email match (highest priority if matched and not blocked/hidden)
  if (emailMatch && emailMatch.uid !== params.currentUid && !blockedSet.has(emailMatch.uid) && emailMatch.searchable !== false) {
    merged.set(emailMatch.uid, {
      uid: emailMatch.uid,
      displayName: emailMatch.displayName,
      photoUrl: emailMatch.photoUrl || '',
      bio: emailMatch.bio || '',
      maskedEmail: emailMatch.showGmail === false ? '' : emailMatch.maskedEmail || maskEmail(fullQueryLower),
      showGmail: emailMatch.showGmail !== false,
      onlineStatus: emailMatch.onlineStatus,
      lastSeenAt: emailMatch.lastSeenAt,
      showOnlineStatus: emailMatch.showOnlineStatus,
      onlineVisibility: emailMatch.onlineVisibility,
      score: 200,
    });
  }

  // 3. Direct /users matches (prefix range queries + cached public directory for existing/legacy users)
  for (const prof of [...prefixUsers, ...directoryUsers]) {
    if (!prof || prof.uid === params.currentUid || blockedSet.has(prof.uid) || prof.searchable === false) continue;
    const score = scoreSearchCandidate(
      {
        displayName: prof.displayName,
        bio: prof.bio || '',
        maskedEmail: prof.showGmail === false ? '' : prof.maskedEmail || '',
        searchTerms: [prof.displayName],
      },
      fullQueryLower,
      queryWords,
      Boolean(known[prof.uid])
    );
    if (score > 0) {
      const existing = merged.get(prof.uid);
      if (!existing || score >= existing.score) {
        merged.set(prof.uid, {
          uid: prof.uid,
          displayName: prof.displayName,
          photoUrl: prof.photoUrl || '',
          bio: prof.bio || '',
          maskedEmail: prof.showGmail === false ? '' : prof.maskedEmail || '',
          showGmail: prof.showGmail !== false,
          onlineStatus: prof.onlineStatus,
          lastSeenAt: prof.lastSeenAt,
          showOnlineStatus: prof.showOnlineStatus,
          onlineVisibility: prof.onlineVisibility,
          score,
        });
      }
    }
  }

  // 4. Bucket entries (catches Gmail local-part prefixes, multi-word & Unicode tokens)
  for (const entry of bucketEntries) {
    if (!entry || entry.uid === params.currentUid || blockedSet.has(entry.uid)) continue;
    const livePref = known[entry.uid] || liveProfileCache.get(entry.uid)?.profile;
    if (livePref && livePref.searchable === false) continue;
    const score = scoreSearchCandidate(
      {
        displayName: entry.displayName,
        bio: entry.bio || '',
        maskedEmail: livePref?.showGmail === false ? '' : entry.maskedEmail || '',
        searchTerms: Array.isArray(entry.searchTerms) ? entry.searchTerms : [],
      },
      fullQueryLower,
      queryWords,
      Boolean(known[entry.uid])
    );
    if (score > 0) {
      const existing = merged.get(entry.uid);
      const liveProf = known[entry.uid] || liveProfileCache.get(entry.uid)?.profile;
      if (!existing || score > existing.score) {
        const hideGmail = liveProf?.showGmail === false;
        merged.set(entry.uid, {
          uid: entry.uid,
          displayName: liveProf?.displayName || entry.displayName,
          photoUrl: liveProf?.photoUrl || entry.photoUrl || '',
          bio: liveProf?.bio || entry.bio || '',
          maskedEmail: hideGmail ? '' : liveProf?.maskedEmail || entry.maskedEmail || '',
          showGmail: liveProf?.showGmail !== false,
          onlineStatus: liveProf?.onlineStatus,
          lastSeenAt: liveProf?.lastSeenAt,
          showOnlineStatus: liveProf?.showOnlineStatus,
          onlineVisibility: liveProf?.onlineVisibility,
          score,
        });
      }
    }
  }

  return Array.from(merged.values())
    .sort((a, b) => b.score - a.score || a.displayName.localeCompare(b.displayName))
    .slice(0, 15);
}

export async function hydrateSearchResultProfiles(
  uids: string[]
): Promise<Record<string, UserPublicProfile>> {
  const now = Date.now();
  const out: Record<string, UserPublicProfile> = {};
  const toFetch: string[] = [];

  for (const uid of uids.slice(0, 8)) {
    if (!uid || !LIMITS.ID_PATTERN.test(uid)) continue;
    const cached = liveProfileCache.get(uid);
    if (cached && now - cached.fetchedAt < LIVE_PROFILE_TTL_MS) {
      out[uid] = cached.profile;
    } else {
      toFetch.push(uid);
    }
  }

  if (toFetch.length > 0) {
    const snaps = await Promise.allSettled(toFetch.map((uid) => getDoc(doc(db, 'users', uid))));
    snaps.forEach((res, idx) => {
      const uid = toFetch[idx];
      if (res.status === 'fulfilled' && res.value.exists()) {
        const prof = res.value.data() as UserPublicProfile;
        liveProfileCache.set(uid, { fetchedAt: Date.now(), profile: prof });
        out[uid] = prof;
      }
    });
  }

  return out;
}

export function subscribeUserProfiles(
  uids: string[],
  onProfiles: (profiles: Record<string, UserPublicProfile>) => void
): Unsubscribe {
  const uniqueUids = Array.from(new Set(uids.filter((id) => Boolean(id) && LIMITS.ID_PATTERN.test(id))));
  if (uniqueUids.length === 0) {
    onProfiles({});
    return () => {};
  }

  const profileMap: Record<string, UserPublicProfile> = {};
  const unsubs: Unsubscribe[] = [];

  for (const uid of uniqueUids) {
    const unsub = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          profileMap[uid] = snap.data() as UserPublicProfile;
          onProfiles({ ...profileMap });
        }
      },
      () => {
        // Ignore transient profile read errors for deleted/missing peers
      }
    );
    unsubs.push(unsub);
  }

  return () => {
    unsubs.forEach((u) => u());
  };
}

export function subscribeOwnUserProfile(
  uid: string,
  onProfile: (profile: UserPublicProfile) => void
): Unsubscribe {
  if (!uid || !LIMITS.ID_PATTERN.test(uid)) {
    return () => {};
  }
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (snap.exists()) {
        const prof = snap.data() as UserPublicProfile;
        liveProfileCache.set(uid, { fetchedAt: Date.now(), profile: prof });
        onProfile(prof);
      }
    },
    () => {
      // Non-fatal
    }
  );
}

export function subscribeOwnPrivateInfo(
  uid: string,
  onPrivate: (info: UserPrivateInfo) => void
): Unsubscribe {
  if (!uid || !LIMITS.ID_PATTERN.test(uid)) {
    return () => {};
  }
  return onSnapshot(
    doc(db, 'users', uid, 'private', 'info'),
    (snap) => {
      if (snap.exists()) {
        onPrivate(snap.data() as UserPrivateInfo);
      }
    },
    () => {
      // Non-fatal
    }
  );
}

export function subscribeUserChats(
  uid: string,
  onChats: (chats: ChatRoom[]) => void,
  onError?: (friendlyMessage: string) => void
): Unsubscribe {
  const q = query(
    collection(db, 'chats'),
    where('participantIds', 'array-contains', uid)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => d.data() as ChatRoom)
        .sort((a, b) => {
          const tA = a.lastMessageAt?.toMillis?.() ?? 0;
          const tB = b.lastMessageAt?.toMillis?.() ?? 0;
          return tB - tA;
        });
      onChats(list);
    },
    (err) => reportListenerError(err, OperationType.LIST, 'chats', onError)
  );
}

export function subscribeChatMessages(
  chatId: string,
  onMessages: (messages: ChatMessage[]) => void,
  onError?: (friendlyMessage: string) => void
): Unsubscribe {
  const path = `chats/${chatId}/messages`;
  const q = query(collection(db, 'chats', chatId, 'messages'), orderBy('createdAt', 'asc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const msgs = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ChatMessage, 'id'>),
      }));
      onMessages(msgs);
    },
    (err) => reportListenerError(err, OperationType.LIST, path, onError)
  );
}

function findExistingDirectChat(
  existingChats: ChatRoom[],
  currentUid: string,
  peerUid: string
): ChatRoom | undefined {
  return existingChats.find(
    (c) =>
      c.participantIds.length === 2 &&
      c.participantIds.includes(currentUid) &&
      c.participantIds.includes(peerUid)
  );
}

async function findExistingDirectChatOnServer(
  sortedUids: string[]
): Promise<ChatRoom | null> {
  const candidateIds = [
    `dm_${sortedUids[0]}_${sortedUids[1]}`.slice(0, LIMITS.ID_MAX),
    `dm_g_${sortedUids[0]}_${sortedUids[1]}`.slice(0, LIMITS.ID_MAX),
    `dm_p_${sortedUids[0]}_${sortedUids[1]}`.slice(0, LIMITS.ID_MAX),
  ];
  for (const cid of candidateIds) {
    try {
      const snap = await getDoc(doc(db, 'chats', cid));
      if (snap.exists()) {
        return snap.data() as ChatRoom;
      }
    } catch {
      // Not a member or doc doesn't exist yet; continue checking candidates
    }
  }
  return null;
}

function findExistingPendingChat(
  existingChats: ChatRoom[],
  currentUid: string,
  targetHint: string
): ChatRoom | undefined {
  return existingChats.find(
    (c) =>
      c.creatorId === currentUid &&
      c.participantIds.length === 1 &&
      c.targetHint === targetHint &&
      Boolean(c.inviteCode)
  );
}

export async function startChatByUserProfile(params: {
  currentUser: UserPublicProfile;
  target: Pick<UserSearchResult, 'uid' | 'displayName' | 'maskedEmail'>;
  existingChats: ChatRoom[];
}): Promise<string> {
  if (!params.target.uid || params.target.uid === params.currentUser.uid) {
    throw new Error('Cannot start a chat with yourself.');
  }

  const existingLocal = findExistingDirectChat(
    params.existingChats,
    params.currentUser.uid,
    params.target.uid
  );
  if (existingLocal) {
    return existingLocal.id;
  }

  const sorted = [params.currentUser.uid, params.target.uid].sort();
  const existingRemote = await findExistingDirectChatOnServer(sorted);
  if (existingRemote) {
    return existingRemote.id;
  }

  const chatId = `dm_${sorted[0]}_${sorted[1]}`.slice(0, LIMITS.ID_MAX);
  const peerLabel = sanitizeStr(params.target.displayName, LIMITS.CHAT_TITLE_MAX) || 'Friend';
  const creatorLabel = sanitizeStr(params.currentUser.displayName, LIMITS.DISPLAY_NAME_MAX) || 'User';
  const targetHint = sanitizeStr(
    params.target.maskedEmail || peerLabel,
    LIMITS.TARGET_HINT_MAX
  );

  try {
    await setDoc(doc(db, 'chats', chatId), {
      id: chatId,
      channel: 'gmail' as ChatChannel,
      title: peerLabel,
      targetHint,
      creatorId: params.currentUser.uid,
      creatorName: creatorLabel,
      peerName: sanitizeStr(peerLabel, LIMITS.DISPLAY_NAME_MAX) || 'Friend',
      participantIds: sorted,
      inviteCode: '',
      lastMessageText: 'Connected on LoopLy',
      lastMessageSenderId: params.currentUser.uid,
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `chats/${chatId}`);
  }

  return chatId;
}

export async function startChatByGmail(params: {
  currentUser: UserPublicProfile;
  targetGmail: string;
  existingChats: ChatRoom[];
}): Promise<{ chatId: string; isPendingInvite: boolean; inviteCode: string }> {
  const cleanEmail = normalizeEmail(params.targetGmail);
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid Gmail or email address.');
  }

  const emailHash = await sha256Hex(cleanEmail);
  let peerEntry: DirectoryEntry | null = null;
  try {
    const snap = await getDoc(doc(db, 'email_directory', emailHash));
    if (snap.exists()) peerEntry = snap.data() as DirectoryEntry;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `email_directory/${emailHash}`);
  }

  if (peerEntry && peerEntry.uid === params.currentUser.uid) {
    throw new Error('You entered your own Gmail address. Enter a friend’s Gmail to chat.');
  }

  if (peerEntry) {
    const existingLocal = findExistingDirectChat(
      params.existingChats,
      params.currentUser.uid,
      peerEntry.uid
    );
    if (existingLocal) {
      return { chatId: existingLocal.id, isPendingInvite: false, inviteCode: existingLocal.inviteCode };
    }

    const sorted = [params.currentUser.uid, peerEntry.uid].sort();
    const existingRemote = await findExistingDirectChatOnServer(sorted);
    if (existingRemote) {
      return {
        chatId: existingRemote.id,
        isPendingInvite: false,
        inviteCode: existingRemote.inviteCode,
      };
    }

    const chatId = `dm_${sorted[0]}_${sorted[1]}`.slice(0, LIMITS.ID_MAX);
    const peerLabel = sanitizeStr(peerEntry.displayName, LIMITS.CHAT_TITLE_MAX) || 'Friend';
    const creatorLabel = sanitizeStr(params.currentUser.displayName, LIMITS.DISPLAY_NAME_MAX) || 'User';
    try {
      await setDoc(doc(db, 'chats', chatId), {
        id: chatId,
        channel: 'gmail' as ChatChannel,
        title: peerLabel,
        targetHint: sanitizeStr(maskEmail(cleanEmail), LIMITS.TARGET_HINT_MAX),
        creatorId: params.currentUser.uid,
        creatorName: creatorLabel,
        peerName: sanitizeStr(peerLabel, LIMITS.DISPLAY_NAME_MAX) || 'Friend',
        participantIds: sorted,
        inviteCode: '',
        lastMessageText: 'Connected via Gmail',
        lastMessageSenderId: params.currentUser.uid,
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `chats/${chatId}`);
    }

    return { chatId, isPendingInvite: false, inviteCode: '' };
  }

  // Friend hasn't signed in yet -> reuse existing pending invite for same Gmail if present
  const maskedTarget = sanitizeStr(maskEmail(cleanEmail), LIMITS.TARGET_HINT_MAX) || 'Gmail user';
  const existingPending = findExistingPendingChat(
    params.existingChats,
    params.currentUser.uid,
    maskedTarget
  );
  if (existingPending) {
    return {
      chatId: existingPending.id,
      isPendingInvite: true,
      inviteCode: existingPending.inviteCode,
    };
  }

  const inviteCode = makeRandomCode(6);
  const chatId = `inv_g_${Date.now().toString(36)}_${makeRandomCode(4)}`;
  const creatorLabel = sanitizeStr(params.currentUser.displayName, LIMITS.DISPLAY_NAME_MAX) || 'User';

  try {
    await setDoc(doc(db, 'chats', chatId), {
      id: chatId,
      channel: 'gmail' as ChatChannel,
      title: sanitizeStr(cleanEmail.split('@')[0] || 'Gmail Invite', LIMITS.CHAT_TITLE_MAX) || 'Gmail Invite',
      targetHint: maskedTarget,
      creatorId: params.currentUser.uid,
      creatorName: creatorLabel,
      peerName: maskedTarget,
      participantIds: [params.currentUser.uid],
      inviteCode,
      pendingRecipientHash: emailHash,
      lastMessageText: `Waiting for ${maskedTarget}`,
      lastMessageSenderId: params.currentUser.uid,
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `chats/${chatId}`);
  }

  try {
    await setDoc(doc(db, 'chat_invites', inviteCode), {
      code: inviteCode,
      chatId,
      creatorId: params.currentUser.uid,
      creatorName: creatorLabel,
      channel: 'gmail' as ChatChannel,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `chat_invites/${inviteCode}`);
  }

  const deliveryId = `${emailHash}_${chatId}`;
  try {
    await setDoc(doc(db, 'pending_deliveries', deliveryId), {
      id: deliveryId,
      recipientHash: emailHash,
      chatId,
      creatorId: params.currentUser.uid,
      creatorName: creatorLabel,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `pending_deliveries/${deliveryId}`);
  }

  return { chatId, isPendingInvite: true, inviteCode };
}

export async function claimPendingEmailChats(params: {
  user: User;
  currentUser: UserPublicProfile;
}): Promise<number> {
  const rawEmail =
    params.user.email ||
    params.user.providerData?.find((p) => Boolean(p?.email))?.email ||
    '';
  if (!rawEmail) return 0;

  const targetHash = await sha256Hex(normalizeEmail(rawEmail));
  let snap;
  try {
    snap = await getDocs(
      query(collection(db, 'pending_deliveries'), where('recipientHash', '==', targetHash))
    );
  } catch {
    return 0;
  }
  if (snap.empty) return 0;

  let claimedCount = 0;
  const peerLabel = sanitizeStr(params.currentUser.displayName, LIMITS.DISPLAY_NAME_MAX) || 'Friend';

  for (const d of snap.docs) {
    const delivery = d.data() as PendingDelivery;
    if (!delivery?.chatId || delivery.creatorId === params.user.uid) continue;
    try {
      await updateDoc(doc(db, 'chats', delivery.chatId), {
        participantIds: arrayUnion(params.user.uid),
        peerName: peerLabel,
        pendingRecipientHash: '',
        updatedAt: serverTimestamp(),
      });
      claimedCount += 1;
    } catch {
      // May already be claimed or deleted; still attempt cleanup of delivery index
    }
    try {
      await deleteDoc(d.ref);
    } catch {
      // Best-effort cleanup
    }
  }

  return claimedCount;
}

export async function joinChatByInviteCode(params: {
  currentUser: UserPublicProfile;
  inviteCodeRaw: string;
  existingChats: ChatRoom[];
}): Promise<string> {
  const code = params.inviteCodeRaw.trim().toUpperCase();
  if (!code || code.length < 4 || code.length > LIMITS.INVITE_CODE_MAX) {
    throw new Error('Invalid invite code.');
  }

  let invite: ChatInvite | null = null;
  try {
    const snap = await getDoc(doc(db, 'chat_invites', code));
    if (!snap.exists()) {
      throw new Error('Invite code not found or expired.');
    }
    invite = snap.data() as ChatInvite;
  } catch (err) {
    if (err instanceof Error && err.message.includes('Invite code not found')) throw err;
    handleFirestoreError(err, OperationType.GET, `chat_invites/${code}`);
  }

  if (!invite) throw new Error('Invite code not found.');

  if (invite.creatorId === params.currentUser.uid) {
    return invite.chatId;
  }

  const alreadyMember = params.existingChats.find(
    (c) => c.id === invite.chatId || c.inviteCode === code
  );
  if (alreadyMember) {
    return alreadyMember.id;
  }

  try {
    await updateDoc(doc(db, 'chats', invite.chatId), {
      participantIds: arrayUnion(params.currentUser.uid),
      peerName: sanitizeStr(params.currentUser.displayName, LIMITS.DISPLAY_NAME_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${invite.chatId}`);
  }

  return invite.chatId;
}

export function createClientMessageId(chatId: string): string {
  return doc(collection(db, 'chats', chatId, 'messages')).id;
}

const resolvedAttachmentCache = new Map<string, string>();

export async function resolveChunkedAttachment(
  chatId: string,
  messageId: string,
  inlineOrMarker: string
): Promise<string> {
  if (!inlineOrMarker) return '';
  if (!inlineOrMarker.startsWith('chunked:')) return inlineOrMarker;

  const cacheKey = `${chatId}_${messageId}`;
  const cached = resolvedAttachmentCache.get(cacheKey);
  if (cached) return cached;

  const path = `chats/${chatId}/messages/${messageId}/chunks`;
  try {
    const q = query(
      collection(db, 'chats', chatId, 'messages', messageId, 'chunks'),
      orderBy('chunkIndex', 'asc')
    );
    const snap = await getDocs(q);
    const fullData = snap.docs
      .map((d) => d.data() as { chunkIndex: number; data: string })
      .sort((a, b) => a.chunkIndex - b.chunkIndex)
      .map((c) => c.data)
      .join('');
    if (fullData) {
      const displayUrl = fullData.length > 2_000_000 ? dataUrlToObjectUrl(fullData) : fullData;
      resolvedAttachmentCache.set(cacheKey, displayUrl);
      return displayUrl;
    }
    return fullData;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function sendChatMessage(params: {
  chat: ChatRoom;
  sender: UserPublicProfile;
  text: string;
  replyToText?: string;
  clientMessageId?: string;
  attachment?: PreparedAttachment | null;
  onProgress?: (percent: number) => void;
}): Promise<void> {
  const cleanText = sanitizeStr(params.text, LIMITS.MESSAGE_TEXT_MAX);
  const att = params.attachment;
  if (!cleanText && !att) return;

  const cleanReply = sanitizeStr(params.replyToText || '', 200);
  const transport: MessageTransport =
    params.chat.channel === 'gmail' ? 'gmail' : params.chat.channel === 'phone' ? 'phone' : 'nearby';

  const msgRef = params.clientMessageId
    ? doc(db, 'chats', params.chat.id, 'messages', params.clientMessageId)
    : doc(collection(db, 'chats', params.chat.id, 'messages'));
  const chatRef = doc(db, 'chats', params.chat.id);

  const attachmentType = att ? att.attachmentType : 'none';
  const attachmentName = att
    ? sanitizeStr(att.attachmentName, LIMITS.ATTACHMENT_NAME_MAX) || 'attachment'
    : '';
  const attachmentMime = att ? sanitizeStr(att.attachmentMime, LIMITS.ATTACHMENT_MIME_MAX) : '';
  const attachmentSize = att
    ? Math.min(Math.max(0, Math.round(att.attachmentSize)), LIMITS.ATTACHMENT_FILE_BYTES_MAX)
    : 0;

  let storedAttachmentData = '';
  if (att) {
    if (att.attachmentData.length <= LIMITS.ATTACHMENT_INLINE_THRESHOLD) {
      storedAttachmentData = att.attachmentData;
      params.onProgress?.(90);
    } else {
      const chunks = splitDataUrlIntoChunks(att.attachmentData);
      // Group 2 chunks per Firestore batch (~1.4 MB per batch, well within 10 MB batch cap)
      // and commit up to 3 batches concurrently for fast large-file uploads on mobile & web.
      const batchGroups: Array<{ start: number; items: string[] }> = [];
      for (let start = 0; start < chunks.length; start += 2) {
        batchGroups.push({ start, items: chunks.slice(start, start + 2) });
      }
      let completedChunks = 0;
      let nextGroupIdx = 0;
      const concurrency = Math.min(3, batchGroups.length);

      const uploadWorker = async () => {
        while (nextGroupIdx < batchGroups.length) {
          const group = batchGroups[nextGroupIdx++];
          const chunkBatch = writeBatch(db);
          group.items.forEach((chunkStr, offset) => {
            const idx = group.start + offset;
            const chunkRef = doc(
              db,
              'chats',
              params.chat.id,
              'messages',
              msgRef.id,
              'chunks',
              `c_${idx}`
            );
            chunkBatch.set(chunkRef, {
              messageId: msgRef.id,
              senderId: params.sender.uid,
              chunkIndex: idx,
              data: chunkStr,
              createdAt: serverTimestamp(),
            });
          });
          try {
            await chunkBatch.commit();
            completedChunks += group.items.length;
            params.onProgress?.(Math.min(92, Math.round((completedChunks / chunks.length) * 92)));
          } catch (err) {
            handleFirestoreError(
              err,
              OperationType.WRITE,
              `chats/${params.chat.id}/messages/${msgRef.id}/chunks`
            );
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => uploadWorker()));
      storedAttachmentData = `chunked:${chunks.length}`;
      const cachedUrl =
        att.attachmentData.length > 2_000_000
          ? dataUrlToObjectUrl(att.attachmentData)
          : att.attachmentData;
      resolvedAttachmentCache.set(`${params.chat.id}_${msgRef.id}`, cachedUrl);
    }
  }

  const previewText = cleanText
    ? cleanText
    : attachmentType === 'image'
    ? `Photo: ${attachmentName}`
    : attachmentMime.startsWith('audio/')
    ? `〰 ${attachmentName}`
    : `File: ${attachmentName}`;

  const batch = writeBatch(db);
  batch.set(msgRef, {
    chatId: params.chat.id,
    senderId: params.sender.uid,
    senderName: sanitizeStr(params.sender.displayName, LIMITS.DISPLAY_NAME_MAX) || 'User',
    text: cleanText,
    attachmentType,
    attachmentName,
    attachmentMime,
    attachmentSize,
    attachmentData: storedAttachmentData,
    transport,
    replyToText: cleanReply,
    createdAt: serverTimestamp(),
  });

  batch.update(chatRef, {
    lastMessageText: sanitizeStr(previewText, LIMITS.LAST_MESSAGE_MAX),
    lastMessageSenderId: params.sender.uid,
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    const commitPromise = batch.commit();
    if (!storedAttachmentData.startsWith('chunked:')) {
      // Allow Firestore persistentLocalCache to flush the offline/flaky mutation to IndexedDB
      // without blocking the composer until network returns.
      const isOfflineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
      const waitMs = isOfflineNow ? 220 : 1800;
      const result = await Promise.race([
        commitPromise.then(() => 'committed' as const),
        new Promise<'queued'>((resolve) => window.setTimeout(() => resolve('queued'), waitMs)),
      ]);
      if (result === 'queued') {
        commitPromise.catch((err) => {
          if (!isOfflineNetworkError(err)) {
            logFirestoreError(err, OperationType.WRITE, `chats/${params.chat.id}/messages`);
          }
        });
      }
      params.onProgress?.(100);
      return;
    }
    await commitPromise;
    params.onProgress?.(100);
  } catch (err) {
    if (isOfflineNetworkError(err) && !storedAttachmentData.startsWith('chunked:')) {
      params.onProgress?.(100);
      return;
    }
    handleFirestoreError(err, OperationType.WRITE, `chats/${params.chat.id}/messages`);
  }
}

export function subscribeChatReactions(
  chatId: string,
  onReactions: (reactions: MessageReaction[]) => void
): Unsubscribe {
  const path = `chats/${chatId}/reactions`;
  return onSnapshot(
    collection(db, 'chats', chatId, 'reactions'),
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<MessageReaction, 'id'>),
      }));
      onReactions(list);
    },
    (err) => reportListenerError(err, OperationType.LIST, path)
  );
}

export async function toggleMessageReaction(params: {
  chatId: string;
  messageId: string;
  uid: string;
  emoji: ReactionEmoji;
  currentEmoji?: ReactionEmoji | null;
}): Promise<void> {
  const reactionId = `${params.messageId}_${params.uid}`;
  const path = `chats/${params.chatId}/reactions/${reactionId}`;
  const ref = doc(db, 'chats', params.chatId, 'reactions', reactionId);

  try {
    if (params.currentEmoji === params.emoji) {
      await deleteDoc(ref);
    } else {
      await setDoc(ref, {
        messageId: params.messageId,
        uid: params.uid,
        emoji: params.emoji,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeTypingStatus(
  chatId: string,
  onTypingChange: (statuses: TypingStatus[]) => void
): Unsubscribe {
  const path = `chats/${chatId}/typing`;
  return onSnapshot(
    collection(db, 'chats', chatId, 'typing'),
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as TypingStatus);
      onTypingChange(list);
    },
    (err) => reportListenerError(err, OperationType.LIST, path)
  );
}

export async function setTypingStatus(params: {
  chatId: string;
  user: UserPublicProfile;
  isTyping: boolean;
}): Promise<void> {
  const ref = doc(db, 'chats', params.chatId, 'typing', params.user.uid);
  try {
    await setDoc(ref, {
      uid: params.user.uid,
      displayName: sanitizeStr(params.user.displayName, LIMITS.DISPLAY_NAME_MAX) || 'User',
      isTyping: params.isTyping,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking ephemeral typing indicator; ignore transient failures
  }
}

async function deleteDocRefsInBatches(refs: DocumentReference[]): Promise<void> {
  for (let i = 0; i < refs.length; i += 250) {
    const batch = writeBatch(db);
    refs.slice(i, i + 250).forEach((r) => batch.delete(r));
    await batch.commit();
  }
}

const deliveredStampInFlight = new Set<string>();
const seenStampInFlight = new Set<string>();
const lastDeliveredCheckAt = new Map<string, number>();

export async function markChatMessagesDelivered(
  chatId: string,
  currentUid: string,
  force = false
): Promise<void> {
  if (!chatId || !currentUid || !LIMITS.ID_PATTERN.test(chatId)) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const now = Date.now();
  const prevCheck = lastDeliveredCheckAt.get(chatId) ?? 0;
  if (!force && now - prevCheck < 4000) return;
  lastDeliveredCheckAt.set(chatId, now);

  try {
    const q = query(
      collection(db, 'chats', chatId, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const snap = await getDocsFromServer(q);
    if (snap.metadata.fromCache) return;
    const toUpdate = snap.docs.filter((d) => {
      const data = d.data() as { senderId?: string; deliveredAt?: Timestamp | null };
      const key = `${chatId}:${d.id}`;
      return (
        data.senderId &&
        data.senderId !== currentUid &&
        !data.deliveredAt &&
        !deliveredStampInFlight.has(key)
      );
    });
    if (toUpdate.length === 0) return;

    toUpdate.forEach((d) => deliveredStampInFlight.add(`${chatId}:${d.id}`));
    try {
      const batch = writeBatch(db);
      toUpdate.forEach((d) => {
        batch.update(d.ref, { deliveredAt: serverTimestamp() });
      });
      await batch.commit();
    } catch {
      toUpdate.forEach((d) => deliveredStampInFlight.delete(`${chatId}:${d.id}`));
    }
  } catch {
    // Best-effort server-confirmed delivery acknowledgement
  }
}

export async function syncPendingDeliveredChats(
  chats: ChatRoom[],
  currentUid: string
): Promise<void> {
  if (!currentUid || !LIMITS.ID_PATTERN.test(currentUid)) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const targets = chats.filter(
    (c) =>
      c.channel !== 'nearby' &&
      c.participantIds.length > 1 &&
      c.lastMessageSenderId !== currentUid
  );
  if (targets.length === 0) return;
  await Promise.allSettled(
    targets.slice(0, 25).map((c) => markChatMessagesDelivered(c.id, currentUid, true))
  );
}

export async function markChatMessagesSeen(
  chatId: string,
  currentUid: string,
  messages: ChatMessage[],
  readReceiptsEnabled = true
): Promise<void> {
  if (!chatId || !currentUid || messages.length === 0) return;
  const pending = messages.filter((m) => {
    if (m.optimistic || m.senderId === currentUid) return false;
    const needsDelivered = !m.deliveredAt;
    const needsRead = readReceiptsEnabled && !m.readAt;
    if (!needsDelivered && !needsRead) return false;
    const key = `${chatId}:${m.id}:${readReceiptsEnabled ? 'r' : 'd'}`;
    return !seenStampInFlight.has(key);
  });
  if (pending.length === 0) return;

  pending.forEach((m) => seenStampInFlight.add(`${chatId}:${m.id}:${readReceiptsEnabled ? 'r' : 'd'}`));
  try {
    for (let i = 0; i < pending.length; i += 200) {
      const batch = writeBatch(db);
      pending.slice(i, i + 200).forEach((m) => {
        const updates: Record<string, unknown> = {};
        if (!m.deliveredAt) updates.deliveredAt = serverTimestamp();
        if (readReceiptsEnabled && !m.readAt) updates.readAt = serverTimestamp();
        if (Object.keys(updates).length > 0) {
          batch.update(doc(db, 'chats', chatId, 'messages', m.id), updates);
        }
      });
      await batch.commit();
    }
  } catch {
    pending.forEach((m) => seenStampInFlight.delete(`${chatId}:${m.id}:${readReceiptsEnabled ? 'r' : 'd'}`));
  }
}

export async function countUnreadMessagesForChat(
  chatId: string,
  currentUid: string,
  sinceMs = 0
): Promise<number> {
  if (!chatId || !currentUid || !LIMITS.ID_PATTERN.test(chatId)) return 0;
  try {
    const q = query(
      collection(db, 'chats', chatId, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap =
      typeof navigator !== 'undefined' && navigator.onLine === false
        ? await getDocs(q)
        : await getDocsFromServer(q).catch(() => getDocs(q));
    let count = 0;
    for (const d of snap.docs) {
      const data = d.data() as {
        senderId?: string;
        readAt?: Timestamp | null;
        createdAt?: Timestamp | null;
      };
      if (!data.senderId || data.senderId === currentUid) continue;
      if (data.readAt) continue;
      const msgMs = data.createdAt?.toMillis?.() ?? 0;
      if (sinceMs > 0 && msgMs > 0 && msgMs <= sinceMs) continue;
      count += 1;
    }
    return count;
  } catch {
    return 0;
  }
}

function formatMessagePreviewForChat(msg?: ChatMessage | null): string {
  if (!msg) return 'Message deleted';
  const callLog = parseCallLogText(msg.text);
  if (callLog) {
    return sanitizeStr(formatCallLogSummaryText(callLog, 'en'), LIMITS.LAST_MESSAGE_MAX);
  }
  if (msg.text?.trim()) return sanitizeStr(msg.text, LIMITS.LAST_MESSAGE_MAX);
  if (msg.attachmentType === 'image') {
    return sanitizeStr(`Photo: ${msg.attachmentName || 'image'}`, LIMITS.LAST_MESSAGE_MAX);
  }
  if (msg.attachmentMime?.startsWith('audio/')) {
    return sanitizeStr(`〰 ${msg.attachmentName || 'Voice'}`, LIMITS.LAST_MESSAGE_MAX);
  }
  if (msg.attachmentType === 'file') {
    return sanitizeStr(`File: ${msg.attachmentName || 'file'}`, LIMITS.LAST_MESSAGE_MAX);
  }
  return 'Message deleted';
}

export async function deleteChatMessage(params: {
  chat: ChatRoom;
  message: ChatMessage;
  previousMessage?: ChatMessage | null;
  isLatest: boolean;
  currentUid: string;
}): Promise<void> {
  const { chat, message, previousMessage, isLatest, currentUid } = params;
  const path = `chats/${chat.id}/messages/${message.id}`;
  try {
    const refsToDelete: DocumentReference[] = [];
    if (message.attachmentData && message.attachmentData.startsWith('chunked:')) {
      const chunksSnap = await getDocs(
        collection(db, 'chats', chat.id, 'messages', message.id, 'chunks')
      );
      chunksSnap.docs.forEach((c) => refsToDelete.push(c.ref));
    }
    const reactSnap = await getDocs(
      query(collection(db, 'chats', chat.id, 'reactions'), where('messageId', '==', message.id))
    );
    reactSnap.docs.forEach((r) => refsToDelete.push(r.ref));
    if (refsToDelete.length > 0) {
      await deleteDocRefsInBatches(refsToDelete);
    }

    await deleteDoc(doc(db, 'chats', chat.id, 'messages', message.id));

    if (isLatest) {
      await updateDoc(doc(db, 'chats', chat.id), {
        lastMessageText: formatMessagePreviewForChat(previousMessage),
        lastMessageSenderId: currentUid,
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => null);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteChatRoom(params: {
  chat: ChatRoom;
  currentUid: string;
}): Promise<void> {
  const chatId = params.chat.id;
  const refsToDelete: DocumentReference[] = [];

  try {
    const msgsSnap = await getDocs(collection(db, 'chats', chatId, 'messages'));
    for (const msgDoc of msgsSnap.docs) {
      const msgData = msgDoc.data() as { attachmentData?: string };
      if (msgData.attachmentData && msgData.attachmentData.startsWith('chunked:')) {
        const chunksSnap = await getDocs(collection(db, 'chats', chatId, 'messages', msgDoc.id, 'chunks'));
        chunksSnap.docs.forEach((c) => refsToDelete.push(c.ref));
      }
      refsToDelete.push(msgDoc.ref);
    }

    const [reactSnap, typingSnap, emailSnap, pushTokenSnap] = await Promise.all([
      getDocs(collection(db, 'chats', chatId, 'reactions')),
      getDocs(collection(db, 'chats', chatId, 'typing')),
      getDocs(collection(db, 'chats', chatId, 'participant_emails')),
      getDocs(collection(db, 'chats', chatId, 'push_tokens')),
    ]);
    reactSnap.docs.forEach((r) => refsToDelete.push(r.ref));
    typingSnap.docs.forEach((t) => refsToDelete.push(t.ref));
    emailSnap.docs.forEach((em) => refsToDelete.push(em.ref));
    pushTokenSnap.docs.forEach((pt) => refsToDelete.push(pt.ref));

    await deleteDocRefsInBatches(refsToDelete);

    if (params.chat.inviteCode && params.chat.creatorId === params.currentUid) {
      try {
        await deleteDoc(doc(db, 'chat_invites', params.chat.inviteCode));
      } catch {
        // Ignore if already deleted
      }
    }

    if (params.chat.pendingRecipientHash && params.chat.creatorId === params.currentUid) {
      try {
        await deleteDoc(doc(db, 'pending_deliveries', `${params.chat.pendingRecipientHash}_${chatId}`));
      } catch {
        // Ignore if already deleted
      }
    }

    await deleteDoc(doc(db, 'chats', chatId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `chats/${chatId}`);
  }
}

export async function deleteUserAccount(
  user: User,
  privateInfo: UserPrivateInfo | null
): Promise<void> {
  const uid = user.uid;

  try {
    const statusesSnap = await getDocs(query(collection(db, 'statuses'), where('uid', '==', uid)));
    await deleteDocRefsInBatches(statusesSnap.docs.map((d) => d.ref));
  } catch {
    // Continue cleanup
  }

  if (privateInfo?.email) {
    try {
      const emailHash = await sha256Hex(normalizeEmail(privateInfo.email));
      await deleteDoc(doc(db, 'email_directory', emailHash));
    } catch {
      // Ignore if not present
    }
  }
  if (privateInfo?.phoneNumber) {
    try {
      const phoneHash = await sha256Hex(privateInfo.phoneNumber);
      await deleteDoc(doc(db, 'phone_directory', phoneHash));
    } catch {
      // Ignore if not present
    }
  }

  try {
    await deleteDoc(doc(db, 'users', uid, 'private', 'info'));
  } catch {
    // Ignore if already removed
  }

  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(`${SEARCH_CACHE_KEY_PREFIX}${uid}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { prefixes?: string[] };
        if (Array.isArray(parsed.prefixes)) {
          await Promise.allSettled(
            parsed.prefixes
              .filter((p) => typeof p === 'string' && LIMITS.ID_PATTERN.test(p) && p.length >= 3)
              .map((p) => deleteDoc(doc(db, 'search_buckets', p, 'users', uid)))
          );
        }
        localStorage.removeItem(`${SEARCH_CACHE_KEY_PREFIX}${uid}`);
      }
    } catch {
      // Continue account deletion
    }
  }

  await removeAllUserFcmTokens(uid);

  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
  }

  try {
    await deleteUser(user);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/requires-recent-login') {
      await reauthenticateWithPopup(user, googleProvider);
      await deleteUser(user);
    } else {
      throw err;
    }
  }
}

export async function createUserStatus(params: {
  user: UserPublicProfile;
  mediaType: 'text' | 'image';
  text: string;
  bgGradient: StatusBgGradient;
  imageData?: string;
}): Promise<string> {
  const cleanText = sanitizeStr(params.text, LIMITS.STATUS_TEXT_MAX);
  const cleanImage = params.mediaType === 'image' ? params.imageData || '' : '';

  if (params.mediaType === 'text' && !cleanText) {
    throw new Error('Please write something for your status.');
  }
  if (params.mediaType === 'image' && (!cleanImage || cleanImage.length > LIMITS.STATUS_IMAGE_DATA_MAX)) {
    throw new Error('Selected photo is too large for status.');
  }

  const ref = doc(collection(db, 'statuses'));
  const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);

  try {
    await setDoc(ref, {
      id: ref.id,
      uid: params.user.uid,
      displayName: sanitizeStr(params.user.displayName, LIMITS.DISPLAY_NAME_MAX) || 'User',
      photoUrl: sanitizeStr(params.user.photoUrl || '', LIMITS.PHOTO_URL_MAX),
      mediaType: params.mediaType,
      text: cleanText,
      bgGradient: params.bgGradient,
      imageData: cleanImage,
      createdAt: serverTimestamp(),
      expiresAt,
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `statuses/${ref.id}`);
  }
}

export async function deleteUserStatus(statusId: string): Promise<void> {
  try {
    const [reactSnap, commentSnap] = await Promise.all([
      getDocs(collection(db, 'statuses', statusId, 'reactions')),
      getDocs(collection(db, 'statuses', statusId, 'comments')),
    ]);
    const refs: DocumentReference[] = [
      ...reactSnap.docs.map((d) => d.ref),
      ...commentSnap.docs.map((d) => d.ref),
    ];
    if (refs.length > 0) {
      await deleteDocRefsInBatches(refs);
    }
    await deleteDoc(doc(db, 'statuses', statusId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `statuses/${statusId}`);
  }
}

export function subscribeStatusReactions(
  statusId: string,
  onReactions: (reactions: StatusReaction[]) => void,
  onError?: (friendlyMessage: string) => void
): Unsubscribe {
  const path = `statuses/${statusId}/reactions`;
  const q = query(collection(db, 'statuses', statusId, 'reactions'), where('statusId', '==', statusId));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<StatusReaction, 'id'>),
      }));
      onReactions(list);
    },
    (err) => reportListenerError(err, OperationType.LIST, path, onError)
  );
}

export async function toggleStatusReaction(params: {
  statusId: string;
  user: UserPublicProfile;
  emoji: StatusReactionEmoji;
  currentEmoji?: StatusReactionEmoji | null;
}): Promise<void> {
  const ref = doc(db, 'statuses', params.statusId, 'reactions', params.user.uid);
  const path = `statuses/${params.statusId}/reactions/${params.user.uid}`;
  try {
    if (params.currentEmoji === params.emoji) {
      await deleteDoc(ref);
    } else {
      await setDoc(ref, {
        statusId: params.statusId,
        uid: params.user.uid,
        displayName: sanitizeStr(params.user.displayName, LIMITS.DISPLAY_NAME_MAX) || 'User',
        photoUrl: sanitizeStr(params.user.photoUrl || '', LIMITS.PHOTO_URL_MAX),
        emoji: params.emoji,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeStatusComments(
  statusId: string,
  onComments: (comments: StatusComment[]) => void,
  onError?: (friendlyMessage: string) => void
): Unsubscribe {
  const path = `statuses/${statusId}/comments`;
  const q = query(
    collection(db, 'statuses', statusId, 'comments'),
    where('statusId', '==', statusId)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<StatusComment, 'id'>),
        }))
        .sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
      onComments(list);
    },
    (err) => reportListenerError(err, OperationType.LIST, path, onError)
  );
}

export async function addStatusComment(params: {
  statusId: string;
  user: UserPublicProfile;
  text: string;
}): Promise<void> {
  const cleanText = sanitizeStr(params.text, LIMITS.STATUS_TEXT_MAX);
  if (!cleanText) return;
  const ref = doc(collection(db, 'statuses', params.statusId, 'comments'));
  const path = `statuses/${params.statusId}/comments/${ref.id}`;
  try {
    await setDoc(ref, {
      id: ref.id,
      statusId: params.statusId,
      uid: params.user.uid,
      displayName: sanitizeStr(params.user.displayName, LIMITS.DISPLAY_NAME_MAX) || 'User',
      photoUrl: sanitizeStr(params.user.photoUrl || '', LIMITS.PHOTO_URL_MAX),
      text: cleanText,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteStatusComment(params: {
  statusId: string;
  commentId: string;
}): Promise<void> {
  const path = `statuses/${params.statusId}/comments/${params.commentId}`;
  try {
    await deleteDoc(doc(db, 'statuses', params.statusId, 'comments', params.commentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

const STATUS_LIFETIME_MS = 24 * 60 * 60 * 1000;

export function subscribeStatusesForUids(
  uids: string[],
  onStatuses: (statuses: UserStatus[]) => void
): Unsubscribe {
  const uniqueUids = Array.from(new Set(uids.filter((id) => Boolean(id) && LIMITS.ID_PATTERN.test(id))));
  if (uniqueUids.length === 0) {
    onStatuses([]);
    return () => {};
  }

  const batches: string[][] = [];
  for (let i = 0; i < uniqueUids.length; i += 10) {
    batches.push(uniqueUids.slice(i, i + 10));
  }

  const bucketMap = new Map<number, UserStatus[]>();
  const unsubs: Unsubscribe[] = [];

  const emit = () => {
    const now = Date.now();
    const merged: UserStatus[] = [];
    bucketMap.forEach((arr) => merged.push(...arr));
    const active = merged
      .filter((s) => {
        const createdMs = s.createdAt?.toMillis?.();
        const explicitExpiryMs = s.expiresAt?.toMillis?.();
        const effectiveExpiryMs = Math.max(
          explicitExpiryMs ?? 0,
          createdMs ? createdMs + STATUS_LIFETIME_MS : now + STATUS_LIFETIME_MS
        );
        return effectiveExpiryMs > now;
      })
      .sort((a, b) => (b.createdAt?.toMillis?.() ?? Date.now()) - (a.createdAt?.toMillis?.() ?? Date.now()));
    onStatuses(active);
  };

  batches.forEach((uidBatch, idx) => {
    const q = query(collection(db, 'statuses'), where('uid', 'in', uidBatch));
    const unsub = onSnapshot(
      q,
      (snap) => {
        bucketMap.set(
          idx,
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<UserStatus, 'id'>),
          }))
        );
        emit();
      },
      (err) => {
        console.warn('[LoopLy] Status subscription warning:', err?.message || err);
      }
    );
    unsubs.push(unsub);
  });

  // Re-evaluate expiry every 60s so expired >24h statuses disappear accurately without early cutoff
  const expiryTimer = window.setInterval(emit, 60_000);

  return () => {
    window.clearInterval(expiryTimer);
    unsubs.forEach((u) => u());
  };
}

const syncedParticipantEmailKeys = new Set<string>();

export async function syncMyChatParticipantEmail(params: {
  chatId: string;
  uid: string;
  email: string;
}): Promise<void> {
  const cleanEmail = sanitizeStr(normalizeEmail(params.email || ''), LIMITS.EMAIL_MAX);
  if (!params.chatId || !params.uid || !cleanEmail || !cleanEmail.includes('@')) return;
  const cacheKey = `${params.chatId}:${params.uid}:${cleanEmail}`;
  if (syncedParticipantEmailKeys.has(cacheKey)) return;

  try {
    await setDoc(doc(db, 'chats', params.chatId, 'participant_emails', params.uid), {
      uid: params.uid,
      email: cleanEmail,
      updatedAt: serverTimestamp(),
    });
    syncedParticipantEmailKeys.add(cacheKey);
  } catch {
    // Non-fatal if user email claim differs or offline
  }
}

export function subscribeChatParticipantEmails(
  chatId: string,
  onEmails: (emailsByUid: Record<string, string>) => void
): Unsubscribe {
  if (!chatId || !LIMITS.ID_PATTERN.test(chatId)) {
    onEmails({});
    return () => {};
  }
  return onSnapshot(
    collection(db, 'chats', chatId, 'participant_emails'),
    (snap) => {
      const map: Record<string, string> = {};
      snap.docs.forEach((d) => {
        const data = d.data() as { uid?: string; email?: string };
        if (typeof data.uid === 'string' && typeof data.email === 'string' && data.email.includes('@')) {
          map[data.uid] = data.email.trim().toLowerCase();
        }
      });
      onEmails(map);
    },
    () => {
      // Non-fatal
    }
  );
}

export async function fetchAllChatParticipantEmails(
  chatIds: string[],
  currentUid: string
): Promise<Record<string, string>> {
  const validIds = chatIds.filter((id) => Boolean(id) && LIMITS.ID_PATTERN.test(id));
  if (validIds.length === 0 || !currentUid) return {};

  const out: Record<string, string> = {};
  const results = await Promise.allSettled(
    validIds.map(async (chatId) => {
      const snap = await getDocs(collection(db, 'chats', chatId, 'participant_emails'));
      for (const d of snap.docs) {
        const data = d.data() as { uid?: string; email?: string };
        if (
          typeof data.uid === 'string' &&
          data.uid !== currentUid &&
          typeof data.email === 'string' &&
          data.email.includes('@')
        ) {
          out[chatId] = data.email.trim().toLowerCase();
          break;
        }
      }
    })
  );
  void results;
  return out;
}

const PUSH_DEVICE_ID_STORAGE = 'kl_push_device_id_v1';
const PUSH_SYNCED_CHATS_STORAGE = 'kl_push_synced_chats_v1_';
const syncedPushTokenByChat = new Map<string, string>();

export function getOrCreatePushDeviceId(): string {
  if (typeof window === 'undefined') return 'web_default';
  try {
    const existing = localStorage.getItem(PUSH_DEVICE_ID_STORAGE) || '';
    if (existing && /^[a-zA-Z0-9_-]{4,24}$/.test(existing)) {
      return existing;
    }
    const created = `d_${makeRandomCode(8)}`;
    localStorage.setItem(PUSH_DEVICE_ID_STORAGE, created);
    return created;
  } catch {
    return 'web_default';
  }
}

export async function syncMyChatPushTokens(params: {
  chatIds: string[];
  uid: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  platform: string;
  force?: boolean;
}): Promise<number> {
  if (!params.uid || !LIMITS.ID_PATTERN.test(params.uid)) return 0;
  const endpoint = params.endpoint.trim();
  const p256dh = params.p256dh.trim();
  const auth = params.auth.trim();
  const platform = sanitizeStr(params.platform || 'web', 40) || 'web';
  if (
    !endpoint.startsWith('https://') ||
    endpoint.length < 10 ||
    endpoint.length > 800 ||
    p256dh.length < 16 ||
    p256dh.length > 300 ||
    auth.length < 8 ||
    auth.length > 200
  ) {
    return 0;
  }

  const deviceId = getOrCreatePushDeviceId();
  const tokenId = `${params.uid}_${deviceId}`.slice(0, LIMITS.ID_MAX);
  if (!LIMITS.ID_PATTERN.test(tokenId)) return 0;

  const sig = `${tokenId}|${endpoint}|${p256dh}|${auth}|${platform}`;
  const validChatIds = Array.from(
    new Set(params.chatIds.filter((id) => Boolean(id) && LIMITS.ID_PATTERN.test(id)))
  );
  if (validChatIds.length === 0) return 0;

  let persistedSig = '';
  let persistedChatIds = new Set<string>();
  if (typeof window !== 'undefined' && !params.force) {
    try {
      const raw = localStorage.getItem(`${PUSH_SYNCED_CHATS_STORAGE}${params.uid}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { sig?: string; chatIds?: string[] };
        if (parsed.sig === sig && Array.isArray(parsed.chatIds)) {
          persistedSig = parsed.sig;
          persistedChatIds = new Set(parsed.chatIds);
        }
      }
    } catch {
      // Ignore parse failure
    }
  }

  const pendingChatIds = validChatIds.filter((chatId) => {
    const key = `${chatId}:${tokenId}`;
    if (!params.force && syncedPushTokenByChat.get(key) === sig) return false;
    if (!params.force && persistedSig === sig && persistedChatIds.has(chatId)) {
      syncedPushTokenByChat.set(key, sig);
      return false;
    }
    return true;
  });

  if (pendingChatIds.length === 0) return 0;

  let written = 0;
  for (let i = 0; i < pendingChatIds.length; i += 20) {
    const slice = pendingChatIds.slice(i, i + 20);
    await Promise.allSettled(
      slice.map(async (chatId) => {
        await setDoc(doc(db, 'chats', chatId, 'push_tokens', tokenId), {
          id: tokenId,
          uid: params.uid,
          endpoint,
          p256dh,
          auth,
          platform,
          updatedAt: serverTimestamp(),
        });
        syncedPushTokenByChat.set(`${chatId}:${tokenId}`, sig);
        persistedChatIds.add(chatId);
        written += 1;
      })
    );
  }

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(
        `${PUSH_SYNCED_CHATS_STORAGE}${params.uid}`,
        JSON.stringify({ sig, chatIds: Array.from(persistedChatIds).slice(-200) })
      );
    } catch {
      // Ignore storage quota failure
    }
  }

  return written;
}

export async function removeMyChatPushTokens(params: {
  chatIds: string[];
  uid: string;
}): Promise<void> {
  if (!params.uid || !LIMITS.ID_PATTERN.test(params.uid)) return;
  const deviceId = getOrCreatePushDeviceId();
  const tokenId = `${params.uid}_${deviceId}`.slice(0, LIMITS.ID_MAX);
  if (!LIMITS.ID_PATTERN.test(tokenId)) return;

  const validChatIds = Array.from(
    new Set(params.chatIds.filter((id) => Boolean(id) && LIMITS.ID_PATTERN.test(id)))
  );
  await Promise.allSettled(
    validChatIds.map(async (chatId) => {
      await deleteDoc(doc(db, 'chats', chatId, 'push_tokens', tokenId));
      syncedPushTokenByChat.delete(`${chatId}:${tokenId}`);
    })
  );
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(`${PUSH_SYNCED_CHATS_STORAGE}${params.uid}`);
    } catch {
      // Ignore
    }
  }
}


