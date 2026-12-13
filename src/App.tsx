import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  ArrowDown,
  ArrowLeft,
  AudioLines,
  Ban,
  Bell,
  BellOff,
  BellRing,
  Bluetooth,
  Camera,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Film,
  Globe,
  History,
  ImagePlus,
  Info,
  KeyRound,
  Lock,
  Mail,
  Maximize2,
  MessageSquare,
  MessageSquarePlus,
  Moon,
  PanelRight,
  Paperclip,
  Phone,
  PhoneCall,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Share2,
  ShieldCheck,
  Smile,
  Square,
  Sun,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Video,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { AppLockScreen } from './components/AppLockScreen';
import { BluetoothNearbyPanel } from './components/BluetoothNearbyPanel';
import { ActiveCallSession, CallOverlay } from './components/CallOverlay';
import { CameraCaptureModal } from './components/CameraCaptureModal';
import { ConnectModal } from './components/ConnectModal';
import { LoopLyLogo, LaunchSplash } from './components/LoopLyLogo';
import { LegalPolicyModal, PolicyTab } from './components/LegalPolicyModal';
import { AggregatedReaction, MessageBubble } from './components/MessageBubble';
import { PeerProfileModal } from './components/PeerProfileModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { ProfileModal } from './components/ProfileModal';
import { ReportUserModal } from './components/ReportUserModal';
import { SandDissolveHandle, SandDissolveOverlay } from './components/SandDissolveOverlay';
import { STATUS_GRADIENTS, StatusModal } from './components/StatusModal';
import {
  LoopLyDotsWave,
  MediaUploadWaveBar,
  RadarSearchLoader,
} from './components/UniqueLoaders';
import { UserAvatar } from './components/UserAvatar';
import { VersionSyncOverlay } from './components/VersionSyncOverlay';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWA';
import {
  AccentThemeConfig,
  applyAccentCssVariables,
  loadAccentTheme,
  saveAccentTheme,
} from './lib/accentTheme';
import {
  applyWallpaperCssVariables,
  ChatWallpaperConfig,
  loadChatWallpaper,
  saveChatWallpaper,
} from './lib/chatWallpaper';
import { getAppLockConfig, isAppLockEnabled } from './lib/appLock';
import { formatFileSize, prepareAttachment, triggerFileDownload } from './lib/attachments';
import { decryptVaultJson, encryptVaultJson } from './lib/cryptoVault';
import {
  acceptPolicyVersion,
  claimPendingEmailChats,
  countUnreadMessagesForChat,
  createClientMessageId,
  deleteChatMessage,
  deleteChatRoom,
  deleteUserAccount,
  ensureUserProfile,
  exportMyUserData,
  fetchAllChatParticipantEmails,
  formatFriendlyError,
  getInstantLocalUserMatches,
  hydrateSearchResultProfiles,
  joinChatByInviteCode,
  markChatMessagesDelivered,
  markChatMessagesSeen,
  readCachedChatMessages,
  readCachedChats,
  readCachedUserProfile,
  removeMyChatPushTokens,
  resolveChunkedAttachment,
  saveAgeVerification,
  searchUserProfiles,
  sendChatMessage,
  setTypingStatus,
  startChatByUserProfile,
  submitUserReport,
  subscribeChatMessages,
  subscribeChatParticipantEmails,
  subscribeChatReactions,
  subscribeOwnPrivateInfo,
  subscribeOwnUserProfile,
  subscribeStatusesForUids,
  subscribeTypingStatus,
  subscribeUserChats,
  subscribeUserProfiles,
  syncMyChatParticipantEmail,
  syncMyChatPushTokens,
  syncPendingDeliveredChats,
  toggleMessageReaction,
  updateBlockedUsers,
  updatePinnedChats,
  updateUserPresence,
  writeCachedChatMessages,
  writeCachedChats,
} from './lib/chatService';
import {
  runNotificationDiagnostics,
  subscribeForegroundFcm,
  syncFcmDeviceToken,
  syncFcmMutedChats,
  unregisterFcmDeviceToken,
} from './lib/fcm';
import {
  auth,
  buildGmailWebComposeUrl,
  buildIsolatedTabUrl,
  buildMobileMailtoUrl,
  captureGmailTokenFromCredential,
  checkOfficialMailerStatus,
  clearGmailAccessToken,
  googleProvider,
  isTabIsolatedAuth,
  maskEmail,
  resolvePeerMaskedHint,
  sendGmailAlertEmail,
  setTabIsolatedAuth,
} from './lib/firebase';
import { useFloatingBadgeClearance } from './lib/floatingBadge';
import { isRtlLanguage, normalizeAppLanguage, t } from './lib/i18n';
import {
  buildPushMessagePreview,
  dispatchDevicePushNotification,
  PushSubscriptionDetails,
  sendServerTestPush,
  startPushSocketListener,
  syncDirectPushSubscriptionObject,
  syncPushSubscriptionWithServer,
  unregisterPushSubscriptionOnSignOut,
} from './lib/pushNotifications';
import { buildInviteShareUrl, getPublicAppOrigin } from './lib/shareLink';
import {
  getNotificationPermission,
  initAudioUnlock,
  isSoundEnabled,
  markNotificationIdHandled,
  playIncomingTone,
  playSentPop,
  registerServiceWorker,
  requestNotificationPermission,
  setSoundEnabled,
  showBackgroundNotification,
  unlockAudioNow,
  updateAppBadge,
} from './lib/sound';
import {
  AppUpdateInfo,
  checkAppUpdateAvailable,
  dismissUpdateReminderForVersion,
  getRunningAppVersion,
  isUpdateReminderDismissed,
  performInAppVersionSync,
  VersionSyncProgress,
} from './lib/versionSync';
import { getLoopLyBridge, isNativeApkRuntime } from './lib/wifiLan';
import {
  generateCallId,
  subscribeCallHistory,
  subscribeIncomingCalls,
  warmRtcConfig,
} from './lib/callService';
import { formatCallLogSummaryText, parseCallLogText } from './lib/callLog';
import {
  AppLanguage,
  AppTheme,
  CallMode,
  CallSession,
  ChatMessage,
  ChatRoom,
  CURRENT_POLICY_VERSION,
  LIMITS,
  MessageReaction,
  PreparedAttachment,
  ReactionEmoji,
  ReportReason,
  TypingStatus,
  UserPrivateInfo,
  UserPublicProfile,
  UserSearchResult,
  UserStatus,
  WORLD_LANGUAGES,
} from './types/chat';

const QUICK_EMOJIS = ['👋', '😊', '👍', '❤️', '😂', '🙏', '🔥', '✨'];
const ONLINE_STALE_MS = 75_000;

function canSeePeerPresence(
  peer: { showOnlineStatus?: boolean; onlineVisibility?: string } | undefined,
  hasSharedChat = true
): boolean {
  if (!peer || peer.showOnlineStatus === false || peer.onlineVisibility === 'nobody') {
    return false;
  }
  if (peer.onlineVisibility === 'contacts' && !hasSharedChat) {
    return false;
  }
  return true;
}

function isPeerOnline(
  peer: UserPublicProfile | undefined,
  nowMs: number,
  hasSharedChat = true
): boolean {
  if (!canSeePeerPresence(peer, hasSharedChat) || !peer || peer.onlineStatus !== 'online') {
    return false;
  }
  const lastSeenMs = peer.lastSeenAt?.toMillis?.();
  if (!lastSeenMs) return false;
  return nowMs - lastSeenMs < ONLINE_STALE_MS;
}

function formatPresenceLabel(
  peer: UserPublicProfile | undefined,
  lang: AppLanguage,
  nowMs: number,
  hasSharedChat = true
): string {
  if (!canSeePeerPresence(peer, hasSharedChat)) {
    return t(lang, 'presenceHidden');
  }
  if (isPeerOnline(peer, nowMs, hasSharedChat)) {
    return t(lang, 'online');
  }
  const lastSeenMs = peer?.lastSeenAt?.toMillis?.();
  if (!lastSeenMs) {
    return t(lang, 'offline');
  }
  const seenDate = new Date(lastSeenMs);
  const nowDate = new Date(nowMs);
  const timeStr = seenDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const sameDay =
    seenDate.getFullYear() === nowDate.getFullYear() &&
    seenDate.getMonth() === nowDate.getMonth() &&
    seenDate.getDate() === nowDate.getDate();
  const prefix = t(lang, 'lastSeenPrefix');
  if (sameDay) {
    return `${prefix} ${timeStr}`;
  }
  const yesterday = new Date(nowDate);
  yesterday.setDate(nowDate.getDate() - 1);
  const isYesterday =
    seenDate.getFullYear() === yesterday.getFullYear() &&
    seenDate.getMonth() === yesterday.getMonth() &&
    seenDate.getDate() === yesterday.getDate();
  if (isYesterday) {
    return `${prefix} ${lang === 'bn' ? 'গতকাল' : 'Yesterday'}, ${timeStr}`;
  }
  const dateStr = seenDate.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${prefix} ${dateStr}, ${timeStr}`;
}

function formatTime(ts: { toDate?: () => Date } | null | undefined, isOptimistic?: boolean): string {
  if (ts && typeof ts.toDate === 'function') {
    return ts.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  if (isOptimistic) {
    return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return '';
}

function formatFullDateTime(
  ts: { toDate?: () => Date } | null | undefined,
  lang: AppLanguage
): string {
  if (!ts || typeof ts.toDate !== 'function') return '';
  const d = ts.toDate();
  const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isToday) {
    return `${lang === 'bn' ? 'আজ' : 'Today'}, ${timeStr}`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate();
  if (isYesterday) {
    return `${lang === 'bn' ? 'গতকাল' : 'Yesterday'}, ${timeStr}`;
  }
  const dateStr = d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  return `${dateStr}, ${timeStr}`;
}

const PENDING_AGE_STORAGE_KEY = 'kl_pending_age_v1';

function isEmbeddedAndroidWebView(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /; wv\b/i.test(ua) ||
    /\b(FBAN|FBAV|Instagram|Line|MicroMessenger|WebView|wv)\b/i.test(ua) ||
    Boolean((window as unknown as { LoopLyAndroid?: unknown; Capacitor?: unknown; Android?: unknown }).LoopLyAndroid) ||
    Boolean((window as unknown as { Capacitor?: unknown; Android?: unknown }).Capacitor) ||
    Boolean((window as unknown as { Android?: unknown }).Android)
  );
}

function readPendingAgeOption(): { ageVerified18Plus: true } | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = sessionStorage.getItem(PENDING_AGE_STORAGE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { ageVerified18Plus?: boolean };
    if (parsed && parsed.ageVerified18Plus === true) {
      return { ageVerified18Plus: true };
    }
  } catch {
    // Ignore storage read failure
  }
  return undefined;
}

export default function App() {
  // Theme (Afterglow Dark default | Crisp Light) & language
  const [themeMode, setThemeMode] = useState<AppTheme>(() => {
    if (typeof window === 'undefined') return 'dark';
    if (localStorage.getItem('kl_theme_user_picked') === '1') {
      const stored = localStorage.getItem('kl_theme');
      if (stored === 'light' || stored === 'dark') return stored;
      if (stored === 'glass') return 'dark';
    }
    return 'dark';
  });
  const [accentTheme, setAccentTheme] = useState<AccentThemeConfig>(() => loadAccentTheme());
  const [chatWallpaper, setChatWallpaper] = useState<ChatWallpaperConfig>(() => loadChatWallpaper());
  const [lang, setLang] = useState<AppLanguage>(() => {
    if (typeof window === 'undefined') return 'en';
    return normalizeAppLanguage(localStorage.getItem('kl_lang'));
  });
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled());
  const [enterToSend, setEnterToSend] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem('kl_enter_send') !== 'false';
  });

  // Launch intro splash & auth/profile
  const [splashMinDone, setSplashMinDone] = useState(false);
  const [splashDismissed, setSplashDismissed] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [publicProfile, setPublicProfile] = useState<UserPublicProfile | null>(null);
  const [privateInfo, setPrivateInfo] = useState<UserPrivateInfo | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [agreePrivacy, setAgreePrivacy] = useState(false);
  const [agreeSecurity, setAgreeSecurity] = useState(false);
  const [consentFlash, setConsentFlash] = useState(false);
  const [age18Confirmed, setAge18Confirmed] = useState(false);
  const [underageError, setUnderageError] = useState('');
  const [ageModalConfirmed, setAgeModalConfirmed] = useState(false);
  const [ageModalError, setAgeModalError] = useState('');
  const [savingAge, setSavingAge] = useState(false);
  const [tabIsolatedAuth, setTabIsolatedAuthState] = useState<boolean>(() => isTabIsolatedAuth());
  const isOnline = useOnlineStatus();
  const { isInstalled: isAppInstalled } = usePWAInstall();
  const hasNetlifyBadge = useFloatingBadgeClearance();
  const sandDissolveRef = useRef<SandDissolveHandle | null>(null);

  // Chats, presence, messages, reactions, typing & attachments
  const [chats, setChats] = useState<ChatRoom[]>([]);
  const [peerProfiles, setPeerProfiles] = useState<Record<string, UserPublicProfile>>({});
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messageInfoTarget, setMessageInfoTarget] = useState<ChatMessage | null>(null);
  const [optimisticByChat, setOptimisticByChat] = useState<Record<string, ChatMessage[]>>({});
  const [unreadChatIds, setUnreadChatIds] = useState<Set<string>>(() => new Set());
  const [unreadCountByChatId, setUnreadCountByChatId] = useState<Record<string, number>>({});
  const lastReadAtByChatIdRef = useRef<Record<string, number>>({});
  const [bgFcmUnreadCount, setBgFcmUnreadCount] = useState(0);
  const triggerBellPulseRef = useRef<(chatId?: string, countDelta?: number) => void>(() => {});
  const [incomingBanner, setIncomingBanner] = useState<{
    chatId: string;
    senderName: string;
    senderPhoto?: string;
    text: string;
  } | null>(null);
  const [reactions, setReactions] = useState<MessageReaction[]>([]);
  const [typingByChatId, setTypingByChatId] = useState<Record<string, TypingStatus[]>>({});
  const typingStatuses = useMemo(
    () => (activeChatId ? typingByChatId[activeChatId] || [] : []),
    [typingByChatId, activeChatId]
  );
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [messageInput, setMessageInput] = useState('');
  const [sendPulseKey, setSendPulseKey] = useState(0);
  const [justSentIds, setJustSentIds] = useState<Set<string>>(() => new Set());
  const [justArrivedIds, setJustArrivedIds] = useState<Set<string>>(() => new Set());
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [photoMenuOpen, setPhotoMenuOpen] = useState(false);
  const [chatCameraOpen, setChatCameraOpen] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<PreparedAttachment | null>(null);
  const [preparingAttachment, setPreparingAttachment] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    name: string;
    isAvatar?: boolean;
  } | null>(null);
  const [chatError, setChatError] = useState('');
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [voiceRecordSeconds, setVoiceRecordSeconds] = useState(0);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceWaveform, setVoiceWaveform] = useState<number[]>(() => Array(28).fill(0.08));
  const [voicePeakLevel, setVoicePeakLevel] = useState(0);

  // Statuses & Notification state
  const [statuses, setStatuses] = useState<UserStatus[]>([]);
  const [viewedStatusIds, setViewedStatusIds] = useState<Set<string>>(() => new Set());
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission()
  );
  const [notifBannerDismissed, setNotifBannerDismissed] = useState(false);
  const [pushRegistered, setPushRegistered] = useState(false);
  const [pushSyncing, setPushSyncing] = useState(false);
  const [pushToast, setPushToast] = useState('');

  // Navigation & filters
  const [filterTab, setFilterTab] = useState<'all' | 'unread' | 'status' | 'gmail' | 'nearby'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatSearchQuery, setInChatSearchQuery] = useState('');
  const [desktopDetailsOpen, setDesktopDetailsOpen] = useState(true);
  const [workspaceView, setWorkspaceView] = useState<'hub' | 'chat' | 'bluetooth'>('hub');
  const [officialMailerReady, setOfficialMailerReady] = useState<boolean | null>(null);
  const [pendingEmailsByChat, setPendingEmailsByChat] = useState<Record<string, string>>({});
  const [peerEmailsByChat, setPeerEmailsByChat] = useState<Record<string, string>>({});
  const emailVaultLoadedRef = useRef(false);
  const [mutedChatIds, setMutedChatIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const parsed = JSON.parse(localStorage.getItem('kl_muted_chats') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [mutedSoundChatIds, setMutedSoundChatIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const parsed = JSON.parse(localStorage.getItem('kl_muted_sound_chats') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [pinnedChatIds, setPinnedChatIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const parsed = JSON.parse(localStorage.getItem('kl_pinned_chats') || '[]');
      return Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === 'string').slice(0, LIMITS.PINNED_CHATS_MAX)
        : [];
    } catch {
      return [];
    }
  });
  const [offlineAlertOptOutChats, setOfflineAlertOptOutChats] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const parsed = JSON.parse(localStorage.getItem('kl_offline_alert_optout') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [offlineEmailPrompt, setOfflineEmailPrompt] = useState<{
    chatId: string;
    peerName: string;
    presenceText: string;
    messagePreview: string;
    toEmail: string;
    editingEmail?: boolean;
    sending: boolean;
    error: string;
  } | null>(null);
  const [gmailToast, setGmailToast] = useState('');
  const [btInitialMode, setBtInitialMode] = useState<'wifi' | 'bluetooth' | 'nearby'>('wifi');
  const [guestBluetoothOpen, setGuestBluetoothOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(new URLSearchParams(window.location.search).get('offline'));
  });

  // Modals & deep links
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [connectModalTab, setConnectModalTab] = useState<'search' | 'gmail' | 'invite'>('search');
  const [sidebarPeopleResults, setSidebarPeopleResults] = useState<UserSearchResult[]>([]);
  const [sidebarSearchingPeople, setSidebarSearchingPeople] = useState(false);
  const [startingSearchUid, setStartingSearchUid] = useState<string | null>(null);
  const [previewedUser, setPreviewedUser] = useState<UserSearchResult | null>(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileModalTab, setProfileModalTab] = useState<'profile' | 'settings' | 'account'>('profile');
  const [callHistory, setCallHistory] = useState<CallSession[]>([]);
  const [peerProfileModalOpen, setPeerProfileModalOpen] = useState(false);
  const [chatLongPressMenu, setChatLongPressMenu] = useState<{
    chat?: ChatRoom;
    peerUid?: string;
    displayName: string;
    photoUrl?: string;
    subtitle?: string;
    confirmDelete?: boolean;
    busy?: boolean;
  } | null>(null);
  const chatRowLongPressTimerRef = useRef<number | null>(null);
  const chatRowLongPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const chatRowLongPressFiredRef = useRef(false);
  const [headerLangOpen, setHeaderLangOpen] = useState(false);
  const [headerLangSearch, setHeaderLangSearch] = useState('');
  const [legalModalState, setLegalModalState] = useState<{ open: boolean; tab: PolicyTab }>(() => {
    if (typeof window !== 'undefined') {
      const qPolicy = (new URLSearchParams(window.location.search).get('policy') || '').toLowerCase();
      if (qPolicy === 'privacy' || qPolicy === 'terms' || qPolicy === 'safety' || qPolicy === 'security') {
        return { open: true, tab: qPolicy };
      }
    }
    return { open: false, tab: 'privacy' };
  });
  const [reportTarget, setReportTarget] = useState<{
    uid: string;
    name: string;
    chatId?: string;
  } | null>(null);
  const [appLocked, setAppLocked] = useState(false);
  const [appLockVersion, setAppLockVersion] = useState(0);
  const justSignedInUidRef = useRef<string | null>(null);
  const [statusCreateOpen, setStatusCreateOpen] = useState(false);
  const [statusViewer, setStatusViewer] = useState<{
    statuses: UserStatus[];
    initialIndex: number;
    authorOnline?: boolean;
  } | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const activeCallRef = useRef<ActiveCallSession | null>(null);
  const dismissedCallIdsRef = useRef<Set<string>>(new Set());
  const [deepInviteCode, setDeepInviteCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    const q = new URLSearchParams(window.location.search).get('invite');
    if (q) return q.toUpperCase();
    const match = window.location.pathname.match(/^\/invite\/([a-zA-Z0-9_-]+)/);
    return match ? match[1].toUpperCase() : '';
  });
  const [deepNearbyCode, setDeepNearbyCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    const q = new URLSearchParams(window.location.search).get('nearby');
    if (q) return q.replace(/\D/g, '').slice(0, 6);
    const match = window.location.pathname.match(/^\/nearby\/(\d{6})/);
    return match ? match[1] : '';
  });
  const [deepOfflineCode, setDeepOfflineCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('offline') || '';
  });
  const [deepChatId, setDeepChatId] = useState(() => {
    if (typeof window === 'undefined') return '';
    const qChat = new URLSearchParams(window.location.search).get('chat') || '';
    if (qChat) return qChat;
    const bridgeDeep = (window as unknown as { __LOOPLY_DEEP_CHAT_ID__?: string })
      .__LOOPLY_DEEP_CHAT_ID__;
    return typeof bridgeDeep === 'string' ? bridgeDeep.trim() : '';
  });
  const [deepQuickReply, setDeepQuickReply] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('quickReply') || '';
  });
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);
  const [copiedAppLink, setCopiedAppLink] = useState(false);
  const [pendingAppUpdate, setPendingAppUpdate] = useState<AppUpdateInfo | null>(null);
  const [versionSyncOpen, setVersionSyncOpen] = useState(false);
  const [versionSyncProgress, setVersionSyncProgress] = useState<VersionSyncProgress>({
    phase: 'checking',
    percent: 18,
  });

  const [showNewMsgBtn, setShowNewMsgBtn] = useState(false);
  const [unseenScrollCount, setUnseenScrollCount] = useState(0);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const feedScrollRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const pendingSnapBottomChatRef = useRef<string | null>(null);
  const userScrolledUpInOpenRef = useRef(false);
  const prevEnteredChatMetaRef = useRef<{ view: string; chatId: string | null }>({
    view: 'hub',
    chatId: null,
  });
  const prevScrollMetaRef = useRef<{ chatId: string | null; count: number; lastId: string | null }>({
    chatId: null,
    count: 0,
    lastId: null,
  });
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoMenuRef = useRef<HTMLDivElement>(null);
  const headerLangBtnRef = useRef<HTMLButtonElement>(null);
  const headerLangMenuRef = useRef<HTMLDivElement>(null);
  const handledDeepLinkRef = useRef(false);
  const lastTypingSentAtRef = useRef<number>(0);
  const typingTimeoutRef = useRef<number | null>(null);
  const bannerTimeoutRef = useRef<number | null>(null);
  const activeChatIdRef = useRef<string | null>(null);
  const workspaceViewRef = useRef(workspaceView);
  const mutedChatIdsRef = useRef<string[]>(mutedChatIds);
  const mutedSoundChatIdsRef = useRef<string[]>(mutedSoundChatIds);
  const langRef = useRef<AppLanguage>(lang);
  const peerProfilesRef = useRef<Record<string, UserPublicProfile>>({});
  const openChatRef = useRef<(chatId: string) => void>(() => {});
  const chatsRef = useRef<ChatRoom[]>([]);
  const firebaseUserRef = useRef<User | null>(null);
  const publicProfileRef = useRef<UserPublicProfile | null>(null);
  const pushToastTimerRef = useRef<number | null>(null);
  const pushDetailsRef = useRef<PushSubscriptionDetails | null>(null);
  const handlePushSubChangedRef = useRef<(sub: PushSubscriptionJSON) => Promise<void>>(async () => {});
  const sendQuickReplyRef = useRef<(chatId: string, text: string) => Promise<void>>(async () => {});
  const startInAppVersionSyncRef = useRef<(forceRefresh?: boolean) => Promise<void>>(async () => {});
  const offlinePromptCooldownRef = useRef<Map<string, number>>(new Map());
  const chatsInitializedRef = useRef(false);
  const prevChatTimeRef = useRef<Map<string, number>>(new Map());
  const loadedChatMessagesRef = useRef<Set<string>>(new Set());
  const seenMessageIdsRef = useRef<Set<string>>(new Set());
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceTimerRef = useRef<number | null>(null);
  const voiceStartMsRef = useRef<number>(0);
  const voiceIntentRef = useRef<'send' | 'cancel'>('cancel');
  const voiceAudioCtxRef = useRef<AudioContext | null>(null);
  const voiceAnalyserRef = useRef<AnalyserNode | null>(null);
  const voiceAnimFrameRef = useRef<number | null>(null);
  const voiceWaveLastTickRef = useRef<number>(0);
  const voiceLoudnessHistoryRef = useRef<number[]>(Array(28).fill(0.08));

  const startInAppVersionSync = useCallback(async (forceRefresh = false) => {
    setVersionSyncOpen(true);
    setVersionSyncProgress({ phase: 'checking', percent: 18 });
    const result = await performInAppVersionSync((p) => {
      setVersionSyncProgress(p);
    }, forceRefresh);
    if (result.status === 'uptodate' || result.status === 'updated') {
      setPendingAppUpdate(null);
    }
  }, []);

  useEffect(() => {
    startInAppVersionSyncRef.current = startInAppVersionSync;
  }, [startInAppVersionSync]);

  useEffect(() => {
    initAudioUnlock();
    void registerServiceWorker();
    void checkOfficialMailerStatus().then(setOfficialMailerReady);

    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('syncUpdate') === '1') {
        sp.delete('syncUpdate');
        const nextQuery = sp.toString();
        const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
        window.setTimeout(() => {
          void startInAppVersionSyncRef.current(true);
        }, 250);
      }
    }

    const onOpenChatEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ chatId?: string }>).detail;
      if (detail?.chatId) {
        openChatRef.current(detail.chatId);
      }
    };
    const syncNotifPerm = () => {
      setNotifPermission(getNotificationPermission());
    };
    window.addEventListener('looply:open-chat', onOpenChatEvent);
    window.addEventListener('focus', syncNotifPerm);
    document.addEventListener('visibilitychange', syncNotifPerm);

    let removeSwListener: (() => void) | undefined;
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const onSwMsg = (event: MessageEvent) => {
        const data = event.data as
          | {
              type?: string;
              chatId?: string;
              replyText?: string;
              subscription?: PushSubscriptionJSON;
              version?: string;
              releaseNote?: string;
              payload?: {
                messageId?: string;
                dedupeKey?: string;
                isAppUpdate?: boolean;
                targetVersion?: string;
                releaseNote?: string;
              };
            }
          | undefined;
        if (data?.type === 'PUSH_SUB_CHANGED' && data.subscription) {
          void handlePushSubChangedRef.current(data.subscription);
          return;
        }
        if (data?.type === 'OPEN_APP_UPDATE_SYNC') {
          void startInAppVersionSyncRef.current(true);
          return;
        }
        if (data?.type === 'PUSH_RECEIVED' && data.payload) {
          const pushPayload = data.payload as {
            chatId?: string;
            messageId?: string;
            dedupeKey?: string;
            isAppUpdate?: boolean;
            targetVersion?: string;
            releaseNote?: string;
            isCall?: boolean;
          };
          const dKey =
            (pushPayload.dedupeKey || '').trim() ||
            (pushPayload.messageId ? `msg:${pushPayload.messageId}` : '');
          if (dKey) {
            markNotificationIdHandled(dKey);
          }
          const incomingChatId = (pushPayload.chatId || '').trim();
          const viewingIncoming =
            Boolean(incomingChatId) &&
            workspaceViewRef.current === 'chat' &&
            activeChatIdRef.current === incomingChatId &&
            !document.hidden &&
            document.hasFocus();
          if (!viewingIncoming) {
            triggerBellPulseRef.current(incomingChatId || undefined, 1);
          }
          if (pushPayload.isAppUpdate) {
            const targetVer = (pushPayload.targetVersion || '').trim();
            const currentVer = getRunningAppVersion();
            if (
              targetVer &&
              targetVer !== currentVer &&
              !isUpdateReminderDismissed(targetVer)
            ) {
              setPendingAppUpdate({
                updateAvailable: true,
                currentVersion: currentVer,
                latestVersion: targetVer,
                releaseNote: (pushPayload.releaseNote || '').trim(),
                updatedAt: Date.now(),
              });
            }
          }
          return;
        }
        if (!data?.chatId) return;
        if (data.type === 'OPEN_CHAT') {
          openChatRef.current(data.chatId);
        } else if (data.type === 'MARK_CHAT_READ') {
          const readChatId = data.chatId;
          const uid = publicProfileRef.current?.uid;
          lastReadAtByChatIdRef.current[readChatId] = Date.now();
          if (uid) {
            try {
              localStorage.setItem(
                `kl_last_read_at_${uid}`,
                JSON.stringify(lastReadAtByChatIdRef.current)
              );
            } catch {
              // Ignore storage errors
            }
          }
          setUnreadCountByChatId((prev) => {
            if (!prev[readChatId]) return prev;
            const next = { ...prev };
            delete next[readChatId];
            if (uid) {
              try {
                localStorage.setItem(`kl_unread_counts_${uid}`, JSON.stringify(next));
              } catch {
                // Ignore storage errors
              }
            }
            return next;
          });
          setUnreadChatIds((prev) => {
            if (!prev.has(readChatId)) return prev;
            const next = new Set(prev);
            next.delete(readChatId);
            return next;
          });
        } else if (data.type === 'QUICK_REPLY' && data.replyText?.trim()) {
          void sendQuickReplyRef.current(data.chatId, data.replyText.trim());
        }
      };
      navigator.serviceWorker.addEventListener('message', onSwMsg);
      removeSwListener = () => navigator.serviceWorker.removeEventListener('message', onSwMsg);
    }

    return () => {
      window.removeEventListener('looply:open-chat', onOpenChatEvent);
      window.removeEventListener('focus', syncNotifPerm);
      document.removeEventListener('visibilitychange', syncNotifPerm);
      removeSwListener?.();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const runUpdateCheck = () => {
      void checkAppUpdateAvailable().then((info) => {
        if (cancelled) return;
        if (info.updateAvailable && !isUpdateReminderDismissed(info.latestVersion)) {
          setPendingAppUpdate(info);
        } else if (!info.updateAvailable) {
          setPendingAppUpdate(null);
        }
      });
    };

    const bootTimer = window.setTimeout(runUpdateCheck, 3500);
    const timer = window.setInterval(runUpdateCheck, 900_000);

    return () => {
      cancelled = true;
      window.clearTimeout(bootTimer);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    chatsRef.current = chats;
  }, [chats]);

  useEffect(() => {
    firebaseUserRef.current = firebaseUser;
  }, [firebaseUser]);

  useEffect(() => {
    publicProfileRef.current = publicProfile;
  }, [publicProfile]);

  useEffect(() => {
    sendQuickReplyRef.current = async (targetChatId: string, replyText: string) => {
      const me = publicProfileRef.current;
      const authUser = firebaseUserRef.current;
      const chat = chatsRef.current.find((c) => c.id === targetChatId);
      if (!me || !chat) {
        openChatRef.current(targetChatId);
        setMessageInput(replyText);
        return;
      }
      const clientMsgId = createClientMessageId(chat.id);
      await sendChatMessage({
        chat,
        sender: me,
        text: replyText,
        clientMessageId: clientMsgId,
      });
      lastReadAtByChatIdRef.current[targetChatId] = Date.now();
      try {
        localStorage.setItem(
          `kl_last_read_at_${me.uid}`,
          JSON.stringify(lastReadAtByChatIdRef.current)
        );
      } catch {
        // Ignore storage errors
      }
      setUnreadCountByChatId((prev) => {
        if (!prev[targetChatId]) return prev;
        const next = { ...prev };
        delete next[targetChatId];
        try {
          localStorage.setItem(`kl_unread_counts_${me.uid}`, JSON.stringify(next));
        } catch {
          // Ignore storage errors
        }
        return next;
      });
      setUnreadChatIds((prev) => {
        if (!prev.has(targetChatId)) return prev;
        const next = new Set(prev);
        next.delete(targetChatId);
        return next;
      });
      if (authUser && chat.channel !== 'nearby') {
        const recipients = chat.participantIds.filter((id) => id !== me.uid);
        if (recipients.length > 0) {
          void dispatchDevicePushNotification({
            user: authUser,
            chatId: chat.id,
            messageId: clientMsgId,
            recipientUids: recipients,
            senderName: me.displayName,
            senderPhoto: me.photoUrl,
            messagePreview: buildPushMessagePreview({ text: replyText }),
          });
        }
      }
    };
  }, []);

  const triggerBellPulse = useCallback((incomingChatId?: string, countDelta = 1) => {
    if (incomingChatId) {
      const uid = publicProfileRef.current?.uid;
      setUnreadCountByChatId((prev) => {
        const next = {
          ...prev,
          [incomingChatId]: Math.min(999, (prev[incomingChatId] || 0) + Math.max(1, countDelta)),
        };
        if (uid) {
          try {
            localStorage.setItem(`kl_unread_counts_${uid}`, JSON.stringify(next));
          } catch {
            // Ignore storage errors
          }
        }
        return next;
      });
      setUnreadChatIds((prev) => {
        if (prev.has(incomingChatId)) return prev;
        const next = new Set(prev);
        next.add(incomingChatId);
        return next;
      });
    }
    if (countDelta > 0) {
      setBgFcmUnreadCount((prev) => Math.min(99, prev + countDelta));
    }
  }, []);
  triggerBellPulseRef.current = triggerBellPulse;

  const syncPushDetailsToChats = useCallback(
    (uid: string, details: PushSubscriptionDetails | null, chatList: ChatRoom[], force = false) => {
      if (!uid || !details) return;
      const targetChatIds = chatList.filter((c) => c.channel !== 'nearby').map((c) => c.id);
      if (targetChatIds.length === 0) return;
      void syncMyChatPushTokens({
        chatIds: targetChatIds,
        uid,
        endpoint: details.endpoint,
        p256dh: details.p256dh,
        auth: details.auth,
        platform: details.platform,
        force,
      });
    },
    []
  );

  useEffect(() => {
    handlePushSubChangedRef.current = async (sub: PushSubscriptionJSON) => {
      const authUser = firebaseUserRef.current;
      if (!authUser) return;
      const res = await syncDirectPushSubscriptionObject(authUser, sub);
      setPushRegistered(res.ok);
      if (res.ok && res.details) {
        pushDetailsRef.current = res.details;
        syncPushDetailsToChats(authUser.uid, res.details, chatsRef.current, true);
      }
    };
  }, [syncPushDetailsToChats]);

  useEffect(() => {
    if (!firebaseUser || !publicProfile) {
      pushDetailsRef.current = null;
      setPushRegistered(false);
      return;
    }

    let cancelled = false;
    let retryTimer: number | null = null;
    let stopForegroundFcm: (() => void) | null = null;
    const syncPush = (forceChats = false) => {
      const canWebPush = getNotificationPermission() === 'granted' && !isNativeApkRuntime();
      const canFcm = getNotificationPermission() === 'granted' || isNativeApkRuntime();
      if (!canFcm) return;

      void (async () => {
        const [fcmRes, webPushRes] = await Promise.all([
          syncFcmDeviceToken({
            uid: firebaseUser.uid,
            mutedChatIds: mutedChatIdsRef.current,
          }),
          canWebPush
            ? syncPushSubscriptionWithServer(firebaseUser)
            : Promise.resolve({ ok: false, deviceCount: 0, details: null }),
        ]);
        if (cancelled) return;
        const ok = Boolean(fcmRes.ok || webPushRes.ok);
        setPushRegistered(ok);
        if (webPushRes.ok && webPushRes.details) {
          pushDetailsRef.current = webPushRes.details;
          syncPushDetailsToChats(firebaseUser.uid, webPushRes.details, chatsRef.current, forceChats);
        } else if (!ok && !cancelled && retryTimer === null) {
          retryTimer = window.setTimeout(() => {
            retryTimer = null;
            if (!cancelled) syncPush(forceChats);
          }, 4000);
        }
      })();
    };

    syncPush(false);
    void subscribeForegroundFcm((msg) => {
      if (cancelled) return;
      if (msg.senderUid && msg.senderUid === firebaseUser.uid) return;
      if (msg.chatId && mutedChatIdsRef.current.includes(msg.chatId)) return;
      if (msg.messageId && seenMessageIdsRef.current.has(msg.messageId)) return;
      if (msg.dedupeKey && markNotificationIdHandled(msg.dedupeKey)) return;

      if (msg.chatId && !msg.isCall) {
        void markChatMessagesDelivered(msg.chatId, firebaseUser.uid, true);
      }

      const isViewingThisChat =
        Boolean(msg.chatId) &&
        workspaceViewRef.current === 'chat' &&
        activeChatIdRef.current === msg.chatId &&
        !document.hidden &&
        document.hasFocus();
      if (isViewingThisChat && !msg.isCall) return;

      const isSoundMuted = msg.chatId ? mutedSoundChatIdsRef.current.includes(msg.chatId) : false;
      if (!isSoundMuted && isSoundEnabled()) {
        void playIncomingTone();
      }

      if (document.hidden || !document.hasFocus()) {
        triggerBellPulse(msg.chatId || undefined, 1);
        void showBackgroundNotification({
          title: msg.title || msg.senderName || 'LoopLy',
          body: msg.body || 'New message',
          chatId: msg.chatId,
          messageId: msg.messageId,
          dedupeKey: msg.dedupeKey,
          senderName: msg.senderName || msg.title,
          icon: msg.icon || undefined,
          isCall: msg.isCall,
        });
      } else {
        triggerBellPulse(msg.chatId || undefined, 1);
        setIncomingBanner({
          chatId: msg.chatId,
          senderName: msg.senderName || msg.title || 'LoopLy',
          senderPhoto: msg.icon || undefined,
          text: msg.body || t(langRef.current, 'tapToOpen'),
        });
        if (bannerTimeoutRef.current !== null) {
          window.clearTimeout(bannerTimeoutRef.current);
        }
        bannerTimeoutRef.current = window.setTimeout(() => {
          setIncomingBanner(null);
        }, 4800);
      }
    }).then((unsub) => {
      if (cancelled) {
        unsub();
      } else {
        stopForegroundFcm = unsub;
      }
    });

    const onFocusSync = () => syncPush(false);
    const onVisibilitySync = () => {
      if (document.visibilityState === 'visible') {
        syncPush(false);
      }
    };
    const onOnlineSync = () => syncPush(false);
    const onControllerChange = () => syncPush(true);
    const onNativeTokenReady = () => syncPush(true);

    window.addEventListener('focus', onFocusSync);
    document.addEventListener('visibilitychange', onVisibilitySync);
    window.addEventListener('online', onOnlineSync);
    window.addEventListener('looply:native-fcm-token', onNativeTokenReady);
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    }

    const stopSocket = startPushSocketListener({
      user: firebaseUser,
      shouldNotifyInBackground: (payload) => {
        if (payload.chatId && mutedChatIdsRef.current.includes(payload.chatId)) {
          return false;
        }
        return (
          document.hidden ||
          !document.hasFocus() ||
          workspaceViewRef.current !== 'chat' ||
          activeChatIdRef.current !== payload.chatId
        );
      },
      onBackgroundPush: (payload) => {
        if (payload.chatId && mutedChatIdsRef.current.includes(payload.chatId)) return;
        triggerBellPulse(payload.chatId || undefined, 1);
      },
      onAppUpdateAvailable: (update) => {
        const latestVer = (update.version || '').trim();
        if (!latestVer || isUpdateReminderDismissed(latestVer)) return;
        const currentVer = getRunningAppVersion();
        if (!currentVer || currentVer !== latestVer) {
          setPendingAppUpdate({
            updateAvailable: true,
            currentVersion: currentVer,
            latestVersion: latestVer,
            releaseNote: (update.releaseNote || '').trim(),
            updatedAt: update.updatedAt || Date.now(),
          });
        }
      },
    });

    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      stopForegroundFcm?.();
      window.removeEventListener('focus', onFocusSync);
      document.removeEventListener('visibilitychange', onVisibilitySync);
      window.removeEventListener('online', onOnlineSync);
      window.removeEventListener('looply:native-fcm-token', onNativeTokenReady);
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      }
      stopSocket();
    };
  }, [firebaseUser, publicProfile?.uid, notifPermission, syncPushDetailsToChats, triggerBellPulse]);

  useEffect(() => {
    if (!firebaseUser || !pushRegistered || !pushDetailsRef.current) return;
    syncPushDetailsToChats(firebaseUser.uid, pushDetailsRef.current, chats, false);
  }, [firebaseUser, pushRegistered, chats, syncPushDetailsToChats]);

  const totalUnreadMessages = useMemo(
    () =>
      Object.entries(unreadCountByChatId).reduce(
        (sum, [cid, count]) => sum + (count > 0 ? count : unreadChatIds.has(cid) ? 1 : 0),
        0
      ) +
      Array.from(unreadChatIds).reduce(
        (sum, cid) => sum + (unreadCountByChatId[cid] ? 0 : 1),
        0
      ),
    [unreadCountByChatId, unreadChatIds]
  );

  useEffect(() => {
    updateAppBadge(Math.max(totalUnreadMessages, bgFcmUnreadCount));
  }, [totalUnreadMessages, bgFcmUnreadCount]);

  // OTA edits sync manually from Settings -> New Version Sync or update reminder banner
  // (avoids unwanted surprise reloads while switching between apps on Android)

  useEffect(() => {
    activeChatIdRef.current = activeChatId;
  }, [activeChatId]);

  useEffect(() => {
    workspaceViewRef.current = workspaceView;
  }, [workspaceView]);

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  useEffect(() => {
    if (!headerLangOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (
        headerLangBtnRef.current?.contains(target) ||
        headerLangMenuRef.current?.contains(target)
      ) {
        return;
      }
      setHeaderLangOpen(false);
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setHeaderLangOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [headerLangOpen]);

  const toggleSound = () => {
    unlockAudioNow();
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) void playSentPop();
  };

  const toggleEnterToSend = (val: boolean) => {
    setEnterToSend(val);
    localStorage.setItem('kl_enter_send', val ? 'true' : 'false');
  };

  const handleRequestBgNotifications = async () => {
    unlockAudioNow();
    const res = await requestNotificationPermission();
    setNotifPermission(res);
    if (res === 'granted') {
      void playSentPop();
      if (firebaseUser) {
        setPushSyncing(true);
        try {
          const [fcmRes, pushSync] = await Promise.all([
            syncFcmDeviceToken({
              uid: firebaseUser.uid,
              mutedChatIds: mutedChatIdsRef.current,
            }),
            syncPushSubscriptionWithServer(firebaseUser),
          ]);
          setPushRegistered(Boolean(fcmRes.ok || pushSync.ok));
          if (pushSync.ok && pushSync.details) {
            pushDetailsRef.current = pushSync.details;
            syncPushDetailsToChats(firebaseUser.uid, pushSync.details, chatsRef.current, true);
          }
        } finally {
          setPushSyncing(false);
        }
      }
    }
  };

  const handleRepairPushSync = async () => {
    unlockAudioNow();
    if (!firebaseUser) return;
    setPushSyncing(true);
    try {
      const [fcmRes, pushSync] = await Promise.all([
        syncFcmDeviceToken({
          uid: firebaseUser.uid,
          mutedChatIds: mutedChatIdsRef.current,
        }),
        syncPushSubscriptionWithServer(firebaseUser),
      ]);
      const ok = Boolean(fcmRes.ok || pushSync.ok);
      setPushRegistered(ok);
      if (pushSync.ok && pushSync.details) {
        pushDetailsRef.current = pushSync.details;
        syncPushDetailsToChats(firebaseUser.uid, pushSync.details, chatsRef.current, true);
      }
      const diag = await runNotificationDiagnostics(firebaseUser.uid);
      if (ok) {
        void playSentPop();
      } else if (diag.warnings.length > 0) {
        setPushToast(diag.warnings[0]);
        if (pushToastTimerRef.current !== null) {
          window.clearTimeout(pushToastTimerRef.current);
        }
        pushToastTimerRef.current = window.setTimeout(() => setPushToast(''), 4200);
      }
    } finally {
      setPushSyncing(false);
    }
  };

  const handleTestAlert = async () => {
    unlockAudioNow();
    void playIncomingTone();
    const alertData = {
      chatId: activeChatId || chats[0]?.id || '',
      senderName: t(lang, 'testAlertTitle'),
      text: t(lang, 'testAlertBody'),
    };
    setIncomingBanner(alertData);
    if (bannerTimeoutRef.current !== null) {
      window.clearTimeout(bannerTimeoutRef.current);
    }
    bannerTimeoutRef.current = window.setTimeout(() => {
      setIncomingBanner(null);
    }, 4500);
    triggerBellPulse(undefined, 1);
    if (firebaseUser) {
      void runNotificationDiagnostics(firebaseUser.uid);
    }
    if (notifPermission === 'granted' && !isNativeApkRuntime() && firebaseUser) {
      if (!pushRegistered) {
        await handleRepairPushSync();
      }
      const res = await sendServerTestPush(firebaseUser);
      if (res.sentCount > 0) {
        setPushToast(t(lang, 'testRealPushSentToast'));
        if (pushToastTimerRef.current !== null) {
          window.clearTimeout(pushToastTimerRef.current);
        }
        pushToastTimerRef.current = window.setTimeout(() => setPushToast(''), 3200);
        return;
      }
      if (res.error) {
        console.warn('[LoopLy Push] Test Push server response:', res.error);
        setPushToast(res.error);
        if (pushToastTimerRef.current !== null) {
          window.clearTimeout(pushToastTimerRef.current);
        }
        pushToastTimerRef.current = window.setTimeout(() => setPushToast(''), 4200);
      }
    }
    if (notifPermission === 'granted') {
      void showBackgroundNotification({
        title: alertData.senderName,
        body: alertData.text,
        chatId: alertData.chatId,
      });
    }
  };

  // Apply Light / Dark class to <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', themeMode === 'dark');
    root.classList.remove('liquid-glass');
    localStorage.setItem('kl_theme', themeMode);
  }, [themeMode]);

  // Apply dynamic Classic Blue / Afterglow / Custom color tokens & chat wallpaper to <html>
  useLayoutEffect(() => {
    applyAccentCssVariables(accentTheme, themeMode === 'dark');
    applyWallpaperCssVariables(chatWallpaper, themeMode === 'dark');
  }, [accentTheme, chatWallpaper, themeMode]);

  const handleChangeAccentTheme = (next: AccentThemeConfig) => {
    setAccentTheme(next);
    saveAccentTheme(next);
  };

  const handleChangeChatWallpaper = (next: ChatWallpaperConfig) => {
    setChatWallpaper(next);
    saveChatWallpaper(next);
  };

  const handleSelectThemeMode = (mode: AppTheme) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('kl_theme_user_picked', '1');
    }
    setThemeMode(mode);
  };

  const cycleThemeMode = () => {
    handleSelectThemeMode(themeMode === 'light' ? 'dark' : 'light');
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSplashMinDone(true);
    }, 1550);
    const maxCapTimer = window.setTimeout(() => {
      setSplashDismissed(true);
    }, 3400);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(maxCapTimer);
    };
  }, []);

  useEffect(() => {
    localStorage.setItem('kl_lang', lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = isRtlLanguage(lang) ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    if (!photoMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (photoMenuRef.current && !photoMenuRef.current.contains(e.target as Node)) {
        setPhotoMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPhotoMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [photoMenuOpen]);

  useEffect(() => {
    mutedChatIdsRef.current = mutedChatIds;
    localStorage.setItem('kl_muted_chats', JSON.stringify(mutedChatIds));
    if (publicProfile?.uid) {
      void syncFcmMutedChats(publicProfile.uid, mutedChatIds);
    }
  }, [mutedChatIds, publicProfile?.uid]);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    mutedSoundChatIdsRef.current = mutedSoundChatIds;
    localStorage.setItem('kl_muted_sound_chats', JSON.stringify(mutedSoundChatIds));
  }, [mutedSoundChatIds]);

  useEffect(() => {
    let active = true;
    (async () => {
      const [vaultPeer, vaultPending] = await Promise.all([
        decryptVaultJson<Record<string, string>>('kl_vault_v1_peer_emails', 'kl_peer_emails'),
        decryptVaultJson<Record<string, string>>('kl_vault_v1_pending_emails', 'kl_pending_emails'),
      ]);
      if (!active) return;
      if (vaultPeer && typeof vaultPeer === 'object') {
        setPeerEmailsByChat((prev) => ({ ...vaultPeer, ...prev }));
      }
      if (vaultPending && typeof vaultPending === 'object') {
        setPendingEmailsByChat((prev) => ({ ...vaultPending, ...prev }));
      }
      emailVaultLoadedRef.current = true;
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!emailVaultLoadedRef.current) return;
    void encryptVaultJson('kl_vault_v1_peer_emails', peerEmailsByChat);
  }, [peerEmailsByChat]);

  useEffect(() => {
    if (!emailVaultLoadedRef.current) return;
    void encryptVaultJson('kl_vault_v1_pending_emails', pendingEmailsByChat);
  }, [pendingEmailsByChat]);

  useEffect(() => {
    localStorage.setItem('kl_offline_alert_optout', JSON.stringify(offlineAlertOptOutChats));
  }, [offlineAlertOptOutChats]);

  useEffect(() => {
    localStorage.setItem('kl_pinned_chats', JSON.stringify(pinnedChatIds));
  }, [pinnedChatIds]);

  // Auth listener & OAuth Redirect capture (with instant offline profile hydration so LoopLy works smoothly offline)
  useEffect(() => {
    const isOfflineBoot = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (!isOfflineBoot) {
      void getRedirectResult(auth)
        .then((result) => {
          if (result) {
            captureGmailTokenFromCredential(GoogleAuthProvider.credentialFromResult(result));
            if (result.user) {
              justSignedInUidRef.current = result.user.uid;
              setAppLocked(false);
            }
          }
        })
        .catch((err) => {
          const code = (err as { code?: string })?.code || '';
          const msg = err instanceof Error ? err.message : '';
          if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
            const host = typeof window !== 'undefined' ? window.location.hostname : '';
            setAuthError(`UNAUTHORIZED_DOMAIN::${host}`);
          } else if (
            code &&
            code !== 'auth/popup-closed-by-user' &&
            code !== 'auth/network-request-failed'
          ) {
            setAuthError(formatFriendlyError(err) || msg);
          }
        });
    }

    const offlineFallbackTimer = isOfflineBoot
      ? window.setTimeout(() => {
          if (!auth.currentUser) {
            setAuthReady(true);
          }
        }, 3000)
      : null;

    const unsub = onAuthStateChanged(auth, async (user) => {
      if (offlineFallbackTimer !== null) {
        window.clearTimeout(offlineFallbackTimer);
      }
      setFirebaseUser(user);
      if (!user) {
        justSignedInUidRef.current = null;
        setAppLocked(false);
        clearGmailAccessToken();
        setPublicProfile(null);
        setPrivateInfo(null);
        setChats([]);
        setActiveChatId(null);
        setMessages([]);
        setAuthReady(true);
        return;
      }

      const cached = readCachedUserProfile(user.uid);
      if (cached) {
        const cachedChats = readCachedChats(user.uid);
        setPublicProfile(cached.publicProfile);
        setPrivateInfo(cached.privateInfo);
        setAuthError('');
        setAppLocked(
          justSignedInUidRef.current === cached.publicProfile.uid
            ? false
            : isAppLockEnabled(cached.publicProfile.uid)
        );
        if (cached.privateInfo.language) {
          setLang(normalizeAppLanguage(cached.privateInfo.language));
        }
        if (Array.isArray(cached.privateInfo.pinnedChatIds)) {
          setPinnedChatIds(cached.privateInfo.pinnedChatIds.slice(0, LIMITS.PINNED_CHATS_MAX));
        }
        if (cachedChats.length > 0) {
          setChats((prev) => (prev.length > 0 ? prev : cachedChats));
        }
        setAuthReady(true);
      }

      try {
        const pendingAge = readPendingAgeOption();
        const { publicProfile: pub, privateInfo: priv } = await ensureUserProfile(user, pendingAge);
        if (pendingAge && priv.ageVerified18Plus === true) {
          try {
            sessionStorage.removeItem(PENDING_AGE_STORAGE_KEY);
          } catch {
            // Ignore cleanup failure
          }
        }
        setPublicProfile(pub);
        setPrivateInfo(priv);
        setAuthError('');
        setAppLocked(
          justSignedInUidRef.current === pub.uid ? false : isAppLockEnabled(pub.uid)
        );
        if (priv.language) {
          setLang(normalizeAppLanguage(priv.language));
        }
        if (Array.isArray(priv.pinnedChatIds)) {
          setPinnedChatIds(priv.pinnedChatIds.slice(0, LIMITS.PINNED_CHATS_MAX));
        } else {
          setPinnedChatIds((localPins) => {
            if (localPins.length > 0) {
              void updatePinnedChats({ uid: pub.uid, pinnedChatIds: localPins }).catch(() => {});
            }
            return localPins;
          });
        }
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          void claimPendingEmailChats({ user, currentUser: pub }).catch(() => 0);
        }
      } catch (err) {
        if (!cached || (typeof navigator === 'undefined' || navigator.onLine !== false)) {
          setAuthError(formatFriendlyError(err));
        }
      } finally {
        setAuthReady(true);
      }
    });
    return () => {
      if (offlineFallbackTimer !== null) {
        window.clearTimeout(offlineFallbackTimer);
      }
      unsub();
    };
  }, []);

  // Real-time cross-device self profile & settings listener
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    const unsubPub = subscribeOwnUserProfile(uid, (prof) => {
      setPublicProfile(prof);
    });
    const unsubPriv = subscribeOwnPrivateInfo(uid, (priv) => {
      setPrivateInfo(priv);
      if (priv.language) {
        setLang(normalizeAppLanguage(priv.language));
      }
      if (Array.isArray(priv.pinnedChatIds)) {
        setPinnedChatIds(priv.pinnedChatIds.slice(0, LIMITS.PINNED_CHATS_MAX));
      }
    });
    return () => {
      unsubPub();
      unsubPriv();
    };
  }, [firebaseUser?.uid]);

  // App PIN Auto-Lock (visibility + inactivity timer)
  useEffect(() => {
    const uid = publicProfile?.uid;
    if (!uid || appLocked) return;
    const cfg = getAppLockConfig(uid);
    if (!cfg?.enabled) return;

    let hiddenAt = 0;
    let idleTimer: number | null = null;
    const delayMs = cfg.autoLockMinutes * 60_000;

    const resetIdleTimer = () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      if (delayMs > 0) {
        idleTimer = window.setTimeout(() => {
          if (isAppLockEnabled(uid)) setAppLocked(true);
        }, delayMs);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (cfg.autoLockMinutes === 0) {
          setAppLocked(true);
        } else {
          hiddenAt = Date.now();
        }
      } else if (document.visibilityState === 'visible') {
        if (hiddenAt > 0 && delayMs > 0 && Date.now() - hiddenAt >= delayMs) {
          setAppLocked(true);
        }
        hiddenAt = 0;
        resetIdleTimer();
      }
    };

    resetIdleTimer();
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pointerdown', resetIdleTimer, { passive: true });
    window.addEventListener('keydown', resetIdleTimer);

    return () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pointerdown', resetIdleTimer);
      window.removeEventListener('keydown', resetIdleTimer);
    };
  }, [publicProfile?.uid, appLocked, appLockVersion]);

  // Auto-handle deep-linked invite or nearby room once signed in
  useEffect(() => {
    if (!publicProfile || handledDeepLinkRef.current) return;
    const cleanUrl = isTabIsolatedAuth()
      ? `${window.location.pathname}?isolated=1`
      : window.location.pathname;
    if (deepInviteCode) {
      handledDeepLinkRef.current = true;
      window.history.replaceState({}, '', cleanUrl);
      joinChatByInviteCode({
        currentUser: publicProfile,
        inviteCodeRaw: deepInviteCode,
        existingChats: chats,
      })
        .then((chatId) => {
          setDeepInviteCode('');
          setActiveChatId(chatId);
          setWorkspaceView('chat');
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message.toLowerCase() : '';
          if (msg.includes('own invite') || msg.includes('same account') || msg.includes('yourself')) {
            setChatError(t(lang, 'sameAccountInviteWarning'));
          }
          setConnectModalTab('invite');
          setConnectModalOpen(true);
        });
    } else if (deepNearbyCode || deepOfflineCode) {
      handledDeepLinkRef.current = true;
      window.history.replaceState({}, '', cleanUrl);
      setBtInitialMode('nearby');
      setWorkspaceView('bluetooth');
    } else if (deepChatId) {
      handledDeepLinkRef.current = true;
      window.history.replaceState({}, '', cleanUrl);
      setActiveChatId(deepChatId);
      setWorkspaceView('chat');
      setDeepChatId('');
      if (deepQuickReply) {
        setMessageInput(deepQuickReply);
        setDeepQuickReply('');
      }
    }
  }, [publicProfile, deepInviteCode, deepNearbyCode, deepOfflineCode, deepChatId, deepQuickReply, chats, lang]);

  // Firebase Presence Heartbeat (updates lastSeenAt & onlineStatus in real time)
  useEffect(() => {
    if (!publicProfile?.uid) return;
    const uid = publicProfile.uid;

    const sendHeartbeat = () => {
      if (document.visibilityState === 'visible') {
        void updateUserPresence(uid, 'online');
      }
    };

    const handleVisibility = () => {
      void updateUserPresence(uid, document.visibilityState === 'visible' ? 'online' : 'away');
    };

    const handlePageHide = () => {
      void updateUserPresence(uid, 'offline');
    };

    sendHeartbeat();
    const hbInterval = window.setInterval(sendHeartbeat, 25_000);
    const clockInterval = window.setInterval(() => setNowTick(Date.now()), 20_000);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(hbInterval);
      window.clearInterval(clockInterval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [publicProfile?.uid]);

  // Subscribe to peer profiles across chats AND call history so peer account identity always hydrates
  const peerUidsKey = useMemo(() => {
    if (!publicProfile) return '';
    const ids: string[] = [];
    for (const c of chats) {
      for (const id of c.participantIds) {
        if (id && id !== publicProfile.uid) ids.push(id);
      }
    }
    for (const call of callHistory) {
      if (call.callerUid && call.callerUid !== publicProfile.uid) ids.push(call.callerUid);
      if (call.calleeUid && call.calleeUid !== publicProfile.uid) ids.push(call.calleeUid);
      if (Array.isArray(call.participantIds)) {
        for (const id of call.participantIds) {
          if (id && id !== publicProfile.uid) ids.push(id);
        }
      }
    }
    return Array.from(new Set(ids)).sort().join(',');
  }, [chats, callHistory, publicProfile]);

  useEffect(() => {
    peerProfilesRef.current = peerProfiles;
  }, [peerProfiles]);

  useEffect(() => {
    if (!peerUidsKey) {
      setPeerProfiles({});
      return;
    }
    const uids = peerUidsKey.split(',').filter(Boolean);
    return subscribeUserProfiles(uids, setPeerProfiles);
  }, [peerUidsKey]);

  // Subscribe to 24h statuses for self + all chat peers
  useEffect(() => {
    if (!publicProfile?.uid) {
      setStatuses([]);
      setViewedStatusIds(new Set());
      return;
    }
    try {
      const rawViewed = localStorage.getItem(`kl_viewed_statuses_${publicProfile.uid}`);
      if (rawViewed) {
        const parsed = JSON.parse(rawViewed);
        if (Array.isArray(parsed)) {
          setViewedStatusIds(new Set(parsed.filter((id): id is string => typeof id === 'string')));
        }
      } else {
        setViewedStatusIds(new Set());
      }
    } catch {
      setViewedStatusIds(new Set());
    }
    const peerIds = peerUidsKey ? peerUidsKey.split(',').filter(Boolean) : [];
    return subscribeStatusesForUids([publicProfile.uid, ...peerIds], setStatuses);
  }, [publicProfile?.uid, peerUidsKey]);

  const markStatusViewed = useCallback((statusId: string) => {
    if (!statusId) return;
    const uid = publicProfileRef.current?.uid;
    setViewedStatusIds((prev) => {
      if (prev.has(statusId)) return prev;
      const next = new Set(prev);
      next.add(statusId);
      const arr = Array.from(next);
      const trimmed = arr.length > 300 ? arr.slice(-300) : arr;
      if (uid) {
        try {
          localStorage.setItem(`kl_viewed_statuses_${uid}`, JSON.stringify(trimmed));
        } catch {
          // Ignore storage errors
        }
      }
      return arr.length > 300 ? new Set(trimmed) : next;
    });
  }, []);

  // Subscribe globally to incoming 1-on-1 Voice & Video calls
  useEffect(() => {
    if (!publicProfile?.uid) {
      setActiveCall(null);
      return;
    }
    void warmRtcConfig();
    return subscribeIncomingCalls(publicProfile.uid, (incomingList) => {
      if (activeCallRef.current) return;
      const nextCall = incomingList.find((c) => !dismissedCallIdsRef.current.has(c.id));
      if (!nextCall) return;
      setActiveCall({
        callId: nextCall.id,
        direction: 'incoming',
        mode: nextCall.mode,
        chatId: nextCall.chatId,
        peerUid: nextCall.callerUid,
        peerName: nextCall.callerName,
        peerPhoto: nextCall.callerPhoto,
        initialSession: nextCall,
      });
      if (
        (document.hidden || !document.hasFocus()) &&
        (isNativeApkRuntime() || getNotificationPermission() === 'granted') &&
        !mutedChatIdsRef.current.includes(nextCall.chatId)
      ) {
        void showBackgroundNotification({
          title: t(langRef.current, nextCall.mode === 'video' ? 'incomingVideoCall' : 'incomingVoiceCall'),
          body: `${nextCall.callerName}`,
          chatId: nextCall.chatId,
          messageId: nextCall.id,
          dedupeKey: `call:${nextCall.id}`,
          senderName: nextCall.callerName,
          icon: nextCall.callerPhoto || undefined,
          isCall: true,
        });
      }
    });
  }, [publicProfile?.uid]);

  // Subscribe globally to user's full call history
  useEffect(() => {
    if (!publicProfile?.uid) {
      setCallHistory([]);
      return;
    }
    return subscribeCallHistory(publicProfile.uid, setCallHistory);
  }, [publicProfile?.uid]);

  // Subscribe to user's chats + track exact unread message counts + play incoming chime & alert banner
  useEffect(() => {
    if (!publicProfile) {
      chatsInitializedRef.current = false;
      prevChatTimeRef.current.clear();
      lastReadAtByChatIdRef.current = {};
      setUnreadCountByChatId({});
      setUnreadChatIds(new Set());
      return;
    }
    const uid = publicProfile.uid;
    try {
      const savedLastRead = JSON.parse(localStorage.getItem(`kl_last_read_at_${uid}`) || '{}');
      if (savedLastRead && typeof savedLastRead === 'object') {
        lastReadAtByChatIdRef.current = savedLastRead;
      }
      const savedCounts = JSON.parse(localStorage.getItem(`kl_unread_counts_${uid}`) || '{}');
      if (savedCounts && typeof savedCounts === 'object') {
        const cleanCounts: Record<string, number> = {};
        const nextIds = new Set<string>();
        for (const [cid, val] of Object.entries(savedCounts)) {
          const num = typeof val === 'number' ? val : 0;
          if (num > 0) {
            cleanCounts[cid] = num;
            nextIds.add(cid);
          }
        }
        setUnreadCountByChatId(cleanCounts);
        setUnreadChatIds(nextIds);
      }
    } catch {
      // Ignore corrupt cache
    }

    const cachedChats = readCachedChats(uid);
    if (cachedChats.length > 0) {
      setChats((prev) => (prev.length > 0 ? prev : cachedChats));
    }

    let cancelled = false;

    const syncExactUnreadForChat = async (chatId: string) => {
      const isViewingNow =
        workspaceViewRef.current === 'chat' &&
        activeChatIdRef.current === chatId &&
        !document.hidden &&
        document.hasFocus();
      if (isViewingNow) return;
      const sinceMs = lastReadAtByChatIdRef.current[chatId] || 0;
      const exactCount = await countUnreadMessagesForChat(chatId, uid, sinceMs);
      if (cancelled) return;
      const stillViewingNow =
        workspaceViewRef.current === 'chat' &&
        activeChatIdRef.current === chatId &&
        !document.hidden &&
        document.hasFocus();
      if (stillViewingNow) return;
      setUnreadCountByChatId((prev) => {
        const currentVal = prev[chatId] || 0;
        if (exactCount === currentVal) return prev;
        const next = { ...prev };
        if (exactCount > 0) {
          next[chatId] = exactCount;
        } else {
          delete next[chatId];
        }
        try {
          localStorage.setItem(`kl_unread_counts_${uid}`, JSON.stringify(next));
        } catch {
          // Ignore storage errors
        }
        return next;
      });
      setUnreadChatIds((prev) => {
        const has = prev.has(chatId);
        if (exactCount > 0 && has) return prev;
        if (exactCount === 0 && !has) return prev;
        const next = new Set(prev);
        if (exactCount > 0) next.add(chatId);
        else next.delete(chatId);
        return next;
      });
    };

    const unsub = subscribeUserChats(uid, (list) => {
      if (chatsInitializedRef.current) {
        let shouldChime = false;
        const newlyUnread: string[] = [];
        let latestIncoming: { chatId: string; senderName: string; senderPhoto?: string; text: string } | null = null;

        for (const c of list) {
          const ts = c.lastMessageAt?.toMillis?.() ?? 0;
          const prevTs = prevChatTimeRef.current.get(c.id) ?? 0;
          const isNewFromPeer =
            ts > prevTs &&
            c.lastMessageSenderId &&
            c.lastMessageSenderId !== uid;

          if (isNewFromPeer) {
            void markChatMessagesDelivered(c.id, uid, true);
            const isViewingThisChat =
              workspaceViewRef.current === 'chat' &&
              activeChatIdRef.current === c.id &&
              !document.hidden &&
              document.hasFocus();
            const isMutedChat = mutedChatIdsRef.current.includes(c.id);
            const isSoundMutedChat = mutedSoundChatIdsRef.current.includes(c.id);
            if (!isViewingThisChat) {
              newlyUnread.push(c.id);
              void syncExactUnreadForChat(c.id);
              if (!isMutedChat && !isSoundMutedChat) {
                shouldChime = true;
              }
              if (!isMutedChat) {
                const senderProfile = c.lastMessageSenderId
                  ? peerProfilesRef.current[c.lastMessageSenderId]
                  : undefined;
                const senderName =
                  senderProfile?.displayName ||
                  (c.creatorId === uid
                    ? c.peerName || c.title
                    : c.creatorName || c.title);
                latestIncoming = {
                  chatId: c.id,
                  senderName,
                  senderPhoto: senderProfile?.photoUrl || undefined,
                  text: c.lastMessageText,
                };
              }
            } else {
              lastReadAtByChatIdRef.current[c.id] = Math.max(Date.now(), ts);
              try {
                localStorage.setItem(
                  `kl_last_read_at_${uid}`,
                  JSON.stringify(lastReadAtByChatIdRef.current)
                );
              } catch {
                // Ignore storage errors
              }
            }
          }
          if (ts > 0) prevChatTimeRef.current.set(c.id, ts);
        }

        if (shouldChime) void playIncomingTone();
        if (latestIncoming) {
          if (document.hidden || !document.hasFocus()) {
            void showBackgroundNotification({
              title: `${t(langRef.current, 'newMsgFrom')} ${latestIncoming.senderName}`,
              body: latestIncoming.text || t(langRef.current, 'tapToOpen'),
              chatId: latestIncoming.chatId,
              senderName: latestIncoming.senderName,
              icon: latestIncoming.senderPhoto,
            });
          }
          setIncomingBanner(latestIncoming);
          if (bannerTimeoutRef.current !== null) {
            window.clearTimeout(bannerTimeoutRef.current);
          }
          bannerTimeoutRef.current = window.setTimeout(() => {
            setIncomingBanner(null);
          }, 4800);
        }
        if (newlyUnread.length > 0) {
          setUnreadCountByChatId((prev) => {
            const next = { ...prev };
            newlyUnread.forEach((id) => {
              next[id] = Math.min(999, (next[id] || 0) + 1);
            });
            try {
              localStorage.setItem(`kl_unread_counts_${uid}`, JSON.stringify(next));
            } catch {
              // Ignore storage errors
            }
            return next;
          });
          setUnreadChatIds((prev) => {
            const next = new Set(prev);
            newlyUnread.forEach((id) => next.add(id));
            return next;
          });
          triggerBellPulse(undefined, newlyUnread.length);
        }
      } else {
        const unreadCandidates: string[] = [];
        for (const c of list) {
          const ts = c.lastMessageAt?.toMillis?.() ?? 0;
          if (ts > 0) prevChatTimeRef.current.set(c.id, ts);
          if (c.participantIds.length > 1) {
            void markChatMessagesDelivered(c.id, uid, false);
          }
          const lastRead = lastReadAtByChatIdRef.current[c.id] ?? 0;
          if (
            c.lastMessageSenderId &&
            c.lastMessageSenderId !== uid &&
            c.id !== activeChatIdRef.current &&
            (ts === 0 || ts > lastRead)
          ) {
            unreadCandidates.push(c.id);
          }
        }
        chatsInitializedRef.current = true;
        if (unreadCandidates.length > 0) {
          unreadCandidates.slice(0, 20).forEach((cid) => {
            void syncExactUnreadForChat(cid);
          });
        }
      }

      writeCachedChats(uid, list);
      setChats(list);
    }, (errMsg) => {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        setChatError(errMsg);
      }
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [publicProfile]);

  // Synchronize pending server-confirmed Delivered receipts when device reconnects or returns to foreground
  useEffect(() => {
    const uid = publicProfile?.uid;
    if (!uid) return;
    const syncOnReconnect = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      void syncPendingDeliveredChats(chatsRef.current, uid);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncOnReconnect();
      }
    };
    window.addEventListener('online', syncOnReconnect);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', syncOnReconnect);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [publicProfile?.uid]);

  // Subscribe to active chat messages, reactions, and typing indicators
  useEffect(() => {
    setJustArrivedIds(new Set());
    if (!activeChatId || !publicProfile) {
      setMessages([]);
      setReactions([]);
      return;
    }
    const cachedMsgs = readCachedChatMessages(activeChatId);
    setMessages(cachedMsgs);
    let initialSnapshotDelivered = false;
    const knownInChatIds = new Set<string>();
    const arrivalTimers: number[] = [];

    const unsubMsgs = subscribeChatMessages(
      activeChatId,
      (msgs) => {
        if (!initialSnapshotDelivered) {
          initialSnapshotDelivered = true;
          loadedChatMessagesRef.current.add(activeChatId);
          for (const m of msgs) {
            knownInChatIds.add(m.id);
            seenMessageIdsRef.current.add(m.id);
          }
        } else {
          let hasIncomingPeerMsg = false;
          const freshArrivalIds: string[] = [];
          for (const m of msgs) {
            if (!knownInChatIds.has(m.id)) {
              knownInChatIds.add(m.id);
              const isUnseen = !seenMessageIdsRef.current.has(m.id);
              seenMessageIdsRef.current.add(m.id);
              if (m.senderId !== publicProfile.uid) {
                freshArrivalIds.push(m.id);
                if (isUnseen) {
                  hasIncomingPeerMsg = true;
                }
              }
            }
          }
          if (freshArrivalIds.length > 0) {
            setJustArrivedIds((prev) => {
              const next = new Set(prev);
              freshArrivalIds.forEach((id) => next.add(id));
              return next;
            });
            const timer = window.setTimeout(() => {
              setJustArrivedIds((prev) => {
                const next = new Set(prev);
                let changed = false;
                freshArrivalIds.forEach((id) => {
                  if (next.delete(id)) changed = true;
                });
                return changed ? next : prev;
              });
            }, 1800);
            arrivalTimers.push(timer);
          }
          if (
            hasIncomingPeerMsg &&
            !mutedChatIdsRef.current.includes(activeChatId) &&
            !mutedSoundChatIdsRef.current.includes(activeChatId)
          ) {
            void playIncomingTone();
          }
        }

        // Prune confirmed optimistic messages
        const confirmedIds = new Set(msgs.map((m) => m.id));
        setOptimisticByChat((prev) => {
          const current = prev[activeChatId];
          if (!current || current.length === 0) return prev;
          const remaining = current.filter((m) => !confirmedIds.has(m.id));
          if (remaining.length === current.length) return prev;
          return { ...prev, [activeChatId]: remaining };
        });

        writeCachedChatMessages(activeChatId, msgs);
        setMessages(msgs);
      },
      (errMsg) => {
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          setChatError(errMsg);
        }
      }
    );
    const unsubReacts = subscribeChatReactions(activeChatId, setReactions);

    const unsubParticipantEmails = subscribeChatParticipantEmails(activeChatId, (emailsByUid) => {
      const peerEntry = Object.entries(emailsByUid).find(([uid]) => uid !== publicProfile.uid);
      if (peerEntry && peerEntry[1]) {
        const detectedEmail = peerEntry[1];
        setPeerEmailsByChat((prev) =>
          prev[activeChatId] === detectedEmail ? prev : { ...prev, [activeChatId]: detectedEmail }
        );
        setOfflineEmailPrompt((prev) =>
          prev && prev.chatId === activeChatId && !prev.toEmail
            ? { ...prev, toEmail: detectedEmail, editingEmail: false }
            : prev
        );
      }
    });

    return () => {
      unsubMsgs();
      unsubReacts();
      unsubParticipantEmails();
      arrivalTimers.forEach((id) => window.clearTimeout(id));
      if (typingTimeoutRef.current !== null) {
        window.clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }
      if (lastTypingSentAtRef.current > 0) {
        lastTypingSentAtRef.current = 0;
        void setTypingStatus({
          chatId: activeChatId,
          user: publicProfile,
          isTyping: false,
        });
      }
    };
  }, [activeChatId, publicProfile]);

  // Subscribe to typing statuses across visible chats so main-page chat list shows "Typing..." live
  const typingChatIdsKey = useMemo(() => {
    if (!publicProfile) return '';
    const ids = chats.slice(0, 20).map((c) => c.id);
    if (activeChatId && !ids.includes(activeChatId)) {
      ids.push(activeChatId);
    }
    return ids.join(',');
  }, [chats, activeChatId, publicProfile]);

  useEffect(() => {
    if (!typingChatIdsKey || !publicProfile) {
      setTypingByChatId({});
      return;
    }
    const ids = typingChatIdsKey.split(',').filter(Boolean);
    const unsubs = ids.map((cid) =>
      subscribeTypingStatus(cid, (statuses) => {
        setNowTick(Date.now());
        setTypingByChatId((prev) => ({ ...prev, [cid]: statuses }));
      })
    );
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [typingChatIdsKey, publicProfile]);

  // Automatically share own verified Gmail, claim pending Gmail chats, and sync peers' Gmails (mobile-resilient)
  useEffect(() => {
    const uid = publicProfile?.uid;
    if (!uid) return;

    const resolvedEmail = (
      privateInfo?.email ||
      firebaseUser?.email ||
      firebaseUser?.providerData?.find((p) => Boolean(p?.email))?.email ||
      auth.currentUser?.email ||
      ''
    )
      .trim()
      .toLowerCase();

    let cancelled = false;
    const runGmailSync = () => {
      if (cancelled) return;
      const activeUser = firebaseUser || auth.currentUser;
      if (activeUser && publicProfile && resolvedEmail) {
        void claimPendingEmailChats({
          user: activeUser,
          currentUser: publicProfile,
        }).catch(() => 0);
      }

      if (chats.length === 0) return;

      if (resolvedEmail) {
        chats.forEach((c) => {
          if (c.participantIds.includes(uid)) {
            void syncMyChatParticipantEmail({ chatId: c.id, uid, email: resolvedEmail });
          }
        });
      }

      void fetchAllChatParticipantEmails(
        chats.map((c) => c.id),
        uid
      ).then((detectedMap) => {
        if (cancelled || Object.keys(detectedMap).length === 0) return;
        setPeerEmailsByChat((prev) => {
          let changed = false;
          const next = { ...prev };
          Object.entries(detectedMap).forEach(([cid, peerEmail]) => {
            if (peerEmail && next[cid] !== peerEmail) {
              next[cid] = peerEmail;
              changed = true;
            }
          });
          return changed ? next : prev;
        });
      });
    };

    runGmailSync();
    const onVisibleOrOnline = () => {
      if (document.visibilityState === 'visible') {
        runGmailSync();
      }
    };
    window.addEventListener('online', runGmailSync);
    window.addEventListener('focus', runGmailSync);
    document.addEventListener('visibilitychange', onVisibleOrOnline);

    return () => {
      cancelled = true;
      window.removeEventListener('online', runGmailSync);
      window.removeEventListener('focus', runGmailSync);
      document.removeEventListener('visibilitychange', onVisibleOrOnline);
    };
  }, [chats, publicProfile, privateInfo?.email, firebaseUser]);

  // Mark incoming messages as Seen (green plane) only while actively viewing this chat and tab is visible
  useEffect(() => {
    const uid = publicProfile?.uid;
    if (!uid || !activeChatId || workspaceView !== 'chat' || messages.length === 0) return;

    const receiptsEnabled = privateInfo?.readReceiptsEnabled !== false;
    const tryMarkSeen = () => {
      if (document.visibilityState === 'visible') {
        lastReadAtByChatIdRef.current[activeChatId] = Date.now();
        try {
          localStorage.setItem(
            `kl_last_read_at_${uid}`,
            JSON.stringify(lastReadAtByChatIdRef.current)
          );
        } catch {
          // Ignore storage errors
        }
        setUnreadCountByChatId((prev) => {
          if (!prev[activeChatId]) return prev;
          const next = { ...prev };
          delete next[activeChatId];
          try {
            localStorage.setItem(`kl_unread_counts_${uid}`, JSON.stringify(next));
          } catch {
            // Ignore storage errors
          }
          return next;
        });
        setUnreadChatIds((prev) => {
          if (!prev.has(activeChatId)) return prev;
          const next = new Set(prev);
          next.delete(activeChatId);
          return next;
        });
        void markChatMessagesSeen(activeChatId, uid, messages, receiptsEnabled);
      }
    };

    tryMarkSeen();
    document.addEventListener('visibilitychange', tryMarkSeen);
    window.addEventListener('focus', tryMarkSeen);
    return () => {
      document.removeEventListener('visibilitychange', tryMarkSeen);
      window.removeEventListener('focus', tryMarkSeen);
    };
  }, [activeChatId, workspaceView, messages, publicProfile?.uid, privateInfo?.readReceiptsEnabled]);

  // Keep open Message Info dialog synchronized with real-time delivery/seen timestamps
  const liveMessageInfo = useMemo(() => {
    if (!messageInfoTarget) return null;
    return messages.find((m) => m.id === messageInfoTarget.id) || messageInfoTarget;
  }, [messageInfoTarget, messages]);

  const renderedMessages = useMemo(() => {
    if (!activeChatId) return messages;
    const pending = optimisticByChat[activeChatId] || [];
    if (pending.length === 0) return messages;
    const confirmedIds = new Set(messages.map((m) => m.id));
    const unconfirmed = pending.filter((m) => !confirmedIds.has(m.id));
    return unconfirmed.length > 0 ? [...messages, ...unconfirmed] : messages;
  }, [messages, optimisticByChat, activeChatId]);

  const activeTypersByChatId = useMemo(() => {
    const result: Record<string, TypingStatus[]> = {};
    if (!publicProfile) return result;
    for (const [cid, list] of Object.entries(typingByChatId)) {
      const active = list.filter((s) => {
        if (s.uid === publicProfile.uid || !s.isTyping) return false;
        const updatedMs = s.updatedAt?.toMillis?.();
        if (!updatedMs) return true;
        return nowTick - updatedMs < 9000;
      });
      if (active.length > 0) {
        result[cid] = active;
      }
    }
    return result;
  }, [typingByChatId, publicProfile, nowTick]);

  const activePeerTypers = useMemo(() => {
    if (!activeChatId) return [];
    return activeTypersByChatId[activeChatId] || [];
  }, [activeTypersByChatId, activeChatId]);

  const hasAnyPeerTyper = useMemo(
    () => Object.keys(activeTypersByChatId).length > 0,
    [activeTypersByChatId]
  );

  // Periodically refresh "Last online" labels every 30s and expire typing indicators every 2s
  useEffect(() => {
    if (!publicProfile) return;
    const ms = hasAnyPeerTyper ? 2000 : 30_000;
    const interval = window.setInterval(() => {
      setNowTick(Date.now());
    }, ms);
    return () => window.clearInterval(interval);
  }, [publicProfile, hasAnyPeerTyper]);

  const snapFeedToVeryBottom = useCallback(() => {
    const el = feedScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
    messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    isNearBottomRef.current = true;
    setShowNewMsgBtn(false);
    setUnseenScrollCount(0);
  }, []);

  const setFeedScrollNode = useCallback(
    (node: HTMLDivElement | null) => {
      feedScrollRef.current = node;
      if (node && activeChatId && pendingSnapBottomChatRef.current === activeChatId) {
        node.scrollTop = node.scrollHeight;
        isNearBottomRef.current = true;
        setShowNewMsgBtn(false);
        setUnseenScrollCount(0);
        window.requestAnimationFrame(() => {
          if (!userScrolledUpInOpenRef.current && feedScrollRef.current === node) {
            node.scrollTop = node.scrollHeight;
            messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
          }
        });
      }
    },
    [activeChatId]
  );

  const scrollFeedToBottom = useCallback((smooth = true) => {
    isNearBottomRef.current = true;
    setShowNewMsgBtn(false);
    setUnseenScrollCount(0);
    const el = feedScrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    }
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'end' });
  }, []);

  const handleFeedScroll = useCallback(() => {
    const el = feedScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= 110;
    isNearBottomRef.current = nearBottom;
    if (!nearBottom) {
      userScrolledUpInOpenRef.current = true;
      pendingSnapBottomChatRef.current = null;
    } else {
      setShowNewMsgBtn(false);
      setUnseenScrollCount(0);
    }
  }, []);

  // Track whenever user enters any chat view (sidebar click, profile open, invite link, or banner)
  useEffect(() => {
    const prev = prevEnteredChatMetaRef.current;
    const enteredChatView =
      workspaceView === 'chat' &&
      Boolean(activeChatId) &&
      (prev.view !== 'chat' || prev.chatId !== activeChatId);
    prevEnteredChatMetaRef.current = { view: workspaceView, chatId: activeChatId };
    if (enteredChatView && activeChatId) {
      pendingSnapBottomChatRef.current = activeChatId;
      userScrolledUpInOpenRef.current = false;
      isNearBottomRef.current = true;
    }
  }, [workspaceView, activeChatId]);

  // Smart auto-scroll: always snap directly to the very last message when opening a chat/profile, else follow new messages near bottom
  useLayoutEffect(() => {
    const lastMsg = renderedMessages[renderedMessages.length - 1];
    const lastId = lastMsg?.id ?? null;
    const prev = prevScrollMetaRef.current;
    const chatChanged = prev.chatId !== activeChatId;
    const grew = renderedMessages.length > prev.count || (lastId !== null && lastId !== prev.lastId);

    prevScrollMetaRef.current = {
      chatId: activeChatId,
      count: renderedMessages.length,
      lastId,
    };

    if (!activeChatId || workspaceView !== 'chat') {
      setShowNewMsgBtn(false);
      setUnseenScrollCount(0);
      isNearBottomRef.current = true;
      return;
    }

    if (pendingSnapBottomChatRef.current === activeChatId) {
      snapFeedToVeryBottom();
      if (renderedMessages.length > 0 && feedScrollRef.current) {
        pendingSnapBottomChatRef.current = null;
        const rafId = window.requestAnimationFrame(() => {
          if (!userScrolledUpInOpenRef.current) snapFeedToVeryBottom();
        });
        const t1 = window.setTimeout(() => {
          if (!userScrolledUpInOpenRef.current) snapFeedToVeryBottom();
        }, 190);
        const t2 = window.setTimeout(() => {
          if (!userScrolledUpInOpenRef.current) snapFeedToVeryBottom();
        }, 380);
        return () => {
          window.cancelAnimationFrame(rafId);
          window.clearTimeout(t1);
          window.clearTimeout(t2);
        };
      }
      return;
    }

    if (chatChanged) {
      isNearBottomRef.current = true;
      setShowNewMsgBtn(false);
      setUnseenScrollCount(0);
      snapFeedToVeryBottom();
      return;
    }

    if (grew && lastMsg) {
      const sentByMe = publicProfile ? lastMsg.senderId === publicProfile.uid : false;
      if (sentByMe || isNearBottomRef.current) {
        scrollFeedToBottom(true);
      } else {
        setShowNewMsgBtn(true);
        setUnseenScrollCount((c) => c + 1);
      }
      return;
    }

    if (activePeerTypers.length > 0 && isNearBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [
    activeChatId,
    workspaceView,
    renderedMessages,
    activePeerTypers.length,
    publicProfile,
    scrollFeedToBottom,
    snapFeedToVeryBottom,
  ]);

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) || null,
    [chats, activeChatId]
  );

  const reactionsByMessage = useMemo(() => {
    const map = new Map<string, AggregatedReaction[]>();
    const grouped = new Map<string, Map<ReactionEmoji, { count: number; reactedByMe: boolean }>>();
    for (const r of reactions) {
      let emojiMap = grouped.get(r.messageId);
      if (!emojiMap) {
        emojiMap = new Map();
        grouped.set(r.messageId, emojiMap);
      }
      const existing = emojiMap.get(r.emoji) || { count: 0, reactedByMe: false };
      existing.count += 1;
      if (publicProfile && r.uid === publicProfile.uid) {
        existing.reactedByMe = true;
      }
      emojiMap.set(r.emoji, existing);
    }
    grouped.forEach((emojiMap, messageId) => {
      const arr: AggregatedReaction[] = [];
      emojiMap.forEach((info, emoji) => {
        arr.push({ emoji, count: info.count, reactedByMe: info.reactedByMe });
      });
      arr.sort((a, b) => b.count - a.count);
      map.set(messageId, arr);
    });
    return map;
  }, [reactions, publicProfile]);

  const myReactionByMessage = useMemo(() => {
    const map = new Map<string, ReactionEmoji>();
    if (!publicProfile) return map;
    for (const r of reactions) {
      if (r.uid === publicProfile.uid) {
        map.set(r.messageId, r.emoji);
      }
    }
    return map;
  }, [reactions, publicProfile]);

  const pinnedOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    pinnedChatIds.forEach((id, idx) => map.set(id, idx));
    return map;
  }, [pinnedChatIds]);

  const filteredChats = useMemo(() => {
    const matches = chats.filter((chat) => {
      if (filterTab === 'unread') {
        if (!unreadChatIds.has(chat.id)) return false;
      } else if (filterTab !== 'all' && filterTab !== 'status' && chat.channel !== filterTab) {
        return false;
      }
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      const peerId = chat.participantIds.find((id) => id !== publicProfile?.uid);
      const livePeerName = peerId ? peerProfiles[peerId]?.displayName?.toLowerCase() || '' : '';
      return (
        chat.title.toLowerCase().includes(q) ||
        chat.peerName.toLowerCase().includes(q) ||
        livePeerName.includes(q) ||
        chat.targetHint.toLowerCase().includes(q) ||
        chat.lastMessageText.toLowerCase().includes(q)
      );
    });
    if (pinnedOrderMap.size === 0) return matches;
    return [...matches].sort((a, b) => {
      const aPinIdx = pinnedOrderMap.get(a.id);
      const bPinIdx = pinnedOrderMap.get(b.id);
      if (aPinIdx !== undefined && bPinIdx !== undefined) {
        return aPinIdx - bPinIdx;
      }
      if (aPinIdx !== undefined) return -1;
      if (bPinIdx !== undefined) return 1;
      return 0;
    });
  }, [chats, filterTab, unreadChatIds, searchQuery, pinnedOrderMap, peerProfiles, publicProfile?.uid]);

  const handleTogglePinChat = useCallback(
    (chatId: string) => {
      setPinnedChatIds((prev) => {
        const isCurrentlyPinned = prev.includes(chatId);
        let next: string[];
        if (isCurrentlyPinned) {
          next = prev.filter((id) => id !== chatId);
        } else {
          if (prev.length >= LIMITS.PINNED_CHATS_MAX) {
            setChatError(t(lang, 'pinLimitReached'));
            return prev;
          }
          next = [chatId, ...prev.filter((id) => id !== chatId)];
        }
        if (publicProfile?.uid) {
          void updatePinnedChats({ uid: publicProfile.uid, pinnedChatIds: next }).catch(() => {});
        }
        return next;
      });
    },
    [publicProfile?.uid, lang]
  );

  const cancelChatRowLongPress = useCallback(() => {
    if (chatRowLongPressTimerRef.current !== null) {
      window.clearTimeout(chatRowLongPressTimerRef.current);
      chatRowLongPressTimerRef.current = null;
    }
    chatRowLongPressStartRef.current = null;
  }, []);

  const openChatLongPressActions = useCallback(
    (payload: {
      chat?: ChatRoom;
      peerUid?: string;
      displayName: string;
      photoUrl?: string;
      subtitle?: string;
    }) => {
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(14);
        }
      } catch {
        // Ignore haptic failure
      }
      setChatLongPressMenu({
        ...payload,
        confirmDelete: false,
        busy: false,
      });
    },
    []
  );

  const startChatRowLongPress = useCallback(
    (
      e: React.PointerEvent,
      payload: {
        chat?: ChatRoom;
        peerUid?: string;
        displayName: string;
        photoUrl?: string;
        subtitle?: string;
      }
    ) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      cancelChatRowLongPress();
      chatRowLongPressFiredRef.current = false;
      chatRowLongPressStartRef.current = { x: e.clientX, y: e.clientY };
      chatRowLongPressTimerRef.current = window.setTimeout(() => {
        chatRowLongPressTimerRef.current = null;
        chatRowLongPressStartRef.current = null;
        chatRowLongPressFiredRef.current = true;
        openChatLongPressActions(payload);
      }, 450);
    },
    [cancelChatRowLongPress, openChatLongPressActions]
  );

  const moveChatRowLongPress = useCallback(
    (e: React.PointerEvent) => {
      const start = chatRowLongPressStartRef.current;
      if (!start) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) {
        cancelChatRowLongPress();
      }
    },
    [cancelChatRowLongPress]
  );

  const endChatRowLongPress = useCallback(() => {
    cancelChatRowLongPress();
    if (chatRowLongPressFiredRef.current) {
      window.setTimeout(() => {
        chatRowLongPressFiredRef.current = false;
      }, 120);
    }
  }, [cancelChatRowLongPress]);

  useEffect(() => {
    return () => cancelChatRowLongPress();
  }, [cancelChatRowLongPress]);

  useEffect(() => {
    if (!chatLongPressMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !chatLongPressMenu.busy) {
        setChatLongPressMenu(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [chatLongPressMenu]);

  // Fast 3-letter global user profile search synchronized with sidebar search input
  useEffect(() => {
    if (!publicProfile?.uid) {
      setSidebarPeopleResults([]);
      setSidebarSearchingPeople(false);
      return;
    }
    const trimmed = searchQuery.trim();
    const charLen = Array.from(trimmed).length;
    if (charLen < 2) {
      setSidebarPeopleResults([]);
      setSidebarSearchingPeople(false);
      return;
    }

    const blockedUids = privateInfo?.blockedUids || [];
    const instant = getInstantLocalUserMatches({
      queryText: trimmed,
      currentUid: publicProfile.uid,
      knownProfiles: peerProfiles,
      blockedUids,
    });
    setSidebarPeopleResults(instant);

    if (charLen < 3) {
      setSidebarSearchingPeople(false);
      return;
    }

    let cancelled = false;
    setSidebarSearchingPeople(true);
    const timer = window.setTimeout(async () => {
      try {
        const found = await searchUserProfiles({
          queryText: trimmed,
          currentUid: publicProfile.uid,
          knownProfiles: peerProfiles,
          blockedUids,
        });
        if (cancelled) return;
        setSidebarPeopleResults(found);
        setSidebarSearchingPeople(false);

        if (found.length > 0) {
          const liveMap = await hydrateSearchResultProfiles(found.map((u) => u.uid));
          if (cancelled || Object.keys(liveMap).length === 0) return;
          setSidebarPeopleResults((prev) =>
            prev.map((item) => {
              const live = liveMap[item.uid];
              if (!live) return item;
              return {
                ...item,
                displayName: live.displayName || item.displayName,
                photoUrl: live.photoUrl !== undefined ? live.photoUrl : item.photoUrl,
                bio: live.bio || item.bio,
                maskedEmail: live.showGmail === false ? '' : live.maskedEmail || item.maskedEmail,
                showGmail: live.showGmail !== false,
                onlineStatus: live.onlineStatus,
                lastSeenAt: live.lastSeenAt,
                showOnlineStatus: live.showOnlineStatus,
                onlineVisibility: live.onlineVisibility,
              };
            })
          );
        }
      } catch {
        if (!cancelled) setSidebarSearchingPeople(false);
      }
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, publicProfile?.uid, peerProfiles, privateInfo?.blockedUids]);

  const unreadChats = useMemo(
    () => chats.filter((c) => unreadChatIds.has(c.id) || (unreadCountByChatId[c.id] ?? 0) > 0),
    [chats, unreadChatIds, unreadCountByChatId]
  );

  const statusAuthorUids = useMemo(() => {
    const set = new Set<string>();
    for (const s of statuses) {
      if (s.uid && !viewedStatusIds.has(s.id)) set.add(s.uid);
    }
    return set;
  }, [statuses, viewedStatusIds]);

  const validatePreAuthRequirements = (): { ageVerified18Plus: true } | null => {
    if (!age18Confirmed) {
      setUnderageError(t(lang, 'age18TickError'));
      setConsentFlash(true);
      window.setTimeout(() => setConsentFlash(false), 550);
      return null;
    }
    setUnderageError('');
    if (!agreeTerms || !agreePrivacy || !agreeSecurity) {
      setAuthError(t(lang, 'consentMissingError'));
      setConsentFlash(true);
      window.setTimeout(() => setConsentFlash(false), 550);
      return null;
    }
    const pendingOpt = { ageVerified18Plus: true as const };
    try {
      sessionStorage.setItem(PENDING_AGE_STORAGE_KEY, JSON.stringify(pendingOpt));
    } catch {
      // Ignore storage failure
    }
    return pendingOpt;
  };

  const handleToggleTabIsolatedAuth = async (next: boolean) => {
    setTabIsolatedAuthState(next);
    await setTabIsolatedAuth(next);
  };

  const handleGoogleRedirectSignIn = async () => {
    unlockAudioNow();
    const pendingOpt = validatePreAuthRequirements();
    if (!pendingOpt) return;
    setAuthError('');
    setAuthLoading(true);
    try {
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      await setTabIsolatedAuth(tabIsolatedAuth);
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      setAuthError(formatFriendlyError(err));
      setAuthLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    unlockAudioNow();
    const pendingOpt = validatePreAuthRequirements();
    if (!pendingOpt) return;
    setAuthError('');
    setAuthLoading(true);
    try {
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      await setTabIsolatedAuth(tabIsolatedAuth);
      if (isEmbeddedAndroidWebView()) {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      const result = await signInWithPopup(auth, googleProvider);
      captureGmailTokenFromCredential(GoogleAuthProvider.credentialFromResult(result));
      setGuestBluetoothOpen(false);
      // If the same user was already signed in (e.g. retrying after a network error), ensure profile loads immediately
      if (result.user) {
        justSignedInUidRef.current = result.user.uid;
        setAppLocked(false);
        const { publicProfile: pub, privateInfo: priv } = await ensureUserProfile(
          result.user,
          pendingOpt
        );
        try {
          sessionStorage.removeItem(PENDING_AGE_STORAGE_KEY);
        } catch {
          // Ignore
        }
        setFirebaseUser(result.user);
        setPublicProfile(pub);
        setPrivateInfo(priv);
        if (priv.acceptedPolicyVersion !== CURRENT_POLICY_VERSION) {
          void acceptPolicyVersion({ uid: result.user.uid, version: CURRENT_POLICY_VERSION }).catch(() => {});
        }
        if (priv.language) {
          setLang(normalizeAppLanguage(priv.language));
        }
        if (Array.isArray(priv.pinnedChatIds)) {
          setPinnedChatIds(priv.pinnedChatIds.slice(0, LIMITS.PINNED_CHATS_MAX));
        }
        void claimPendingEmailChats({ user: result.user, currentUser: pub }).catch(() => 0);
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const msg = err instanceof Error ? err.message : 'Sign-in failed.';
      if (code === 'auth/popup-closed-by-user' || msg.includes('popup-closed-by-user')) {
        return;
      }
      if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setAuthError(
          `UNAUTHORIZED_DOMAIN::${host}`
        );
      } else if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        msg.includes('popup-blocked')
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch {
          setAuthError(
            lang === 'bn'
              ? 'ব্রাউজার লগইন পপআপ ব্লক করেছে। নিচের Redirect লগইন বাটন ব্যবহার করুন।'
              : 'Popup blocked by browser/WebView. Use the Redirect Sign-In button below.'
          );
        }
      } else {
        setAuthError(formatFriendlyError(err) || msg);
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleConfirmAgeModal = async () => {
    if (!publicProfile || savingAge) return;
    if (!ageModalConfirmed) {
      setAgeModalError(t(lang, 'age18TickError'));
      return;
    }
    setAgeModalError('');
    setSavingAge(true);
    try {
      await saveAgeVerification({ uid: publicProfile.uid });
      setPrivateInfo((prev) =>
        prev
          ? {
              ...prev,
              ageVerified18Plus: true,
            }
          : prev
      );
      setAgeModalConfirmed(false);
    } catch (err) {
      setAgeModalError(formatFriendlyError(err));
    } finally {
      setSavingAge(false);
    }
  };

  const handleSignOut = async () => {
    setProfileModalOpen(false);
    setAppLocked(false);
    setAgreeTerms(false);
    setAgreePrivacy(false);
    setAgreeSecurity(false);
    setAge18Confirmed(false);
    setUnderageError('');
    setAgeModalConfirmed(false);
    setAgeModalError('');
    setAuthError('');
    justSignedInUidRef.current = null;
    try {
      sessionStorage.removeItem(PENDING_AGE_STORAGE_KEY);
    } catch {
      // Ignore
    }
    clearGmailAccessToken();
    if (publicProfile?.uid) {
      await removeMyChatPushTokens({
        chatIds: chats.filter((c) => c.channel !== 'nearby').map((c) => c.id),
        uid: publicProfile.uid,
      });
      await updateUserPresence(publicProfile.uid, 'offline');
    }
    await unregisterFcmDeviceToken(auth.currentUser?.uid || publicProfile?.uid);
    await unregisterPushSubscriptionOnSignOut(auth.currentUser);
    pushDetailsRef.current = null;
    setPushRegistered(false);
    await signOut(auth);
  };

  const handleSwitchAccount = async () => {
    await handleSignOut();
  };

  const handleToggleBlockUid = async (targetUid: string, forceBlock?: boolean) => {
    if (!publicProfile || !privateInfo || !targetUid || targetUid === publicProfile.uid) return;
    const current = privateInfo.blockedUids || [];
    const alreadyBlocked = current.includes(targetUid);
    const shouldBlock = typeof forceBlock === 'boolean' ? forceBlock : !alreadyBlocked;
    if (shouldBlock === alreadyBlocked) return;
    const next = shouldBlock
      ? [targetUid, ...current].slice(0, LIMITS.BLOCKED_USERS_MAX)
      : current.filter((id) => id !== targetUid);
    setPrivateInfo((prev) => (prev ? { ...prev, blockedUids: next } : prev));
    await updateBlockedUsers({ uid: publicProfile.uid, blockedUids: next });
  };

  const handleAcceptPolicy = async () => {
    if (!publicProfile) return;
    await acceptPolicyVersion({ uid: publicProfile.uid, version: CURRENT_POLICY_VERSION });
    setPrivateInfo((prev) =>
      prev ? { ...prev, acceptedPolicyVersion: CURRENT_POLICY_VERSION } : prev
    );
  };

  const handleExportMyData = () => {
    if (!publicProfile || !privateInfo) return;
    exportMyUserData({
      publicProfile,
      privateInfo,
      chats,
      statuses,
    });
  };

  const handleDeleteAccount = async () => {
    if (!firebaseUser) return;
    await deleteUserAccount(firebaseUser, privateInfo);
    setProfileModalOpen(false);
  };

  const handleDeleteChat = async (chat: ChatRoom) => {
    if (!publicProfile) return;
    await deleteChatRoom({ chat, currentUid: publicProfile.uid });
    setPinnedChatIds((prev) => {
      if (!prev.includes(chat.id)) return prev;
      const next = prev.filter((id) => id !== chat.id);
      void updatePinnedChats({ uid: publicProfile.uid, pinnedChatIds: next }).catch(() => {});
      return next;
    });
    setPeerProfileModalOpen(false);
    if (activeChatId === chat.id) {
      setActiveChatId(null);
      setWorkspaceView('hub');
    }
  };

  const clearOwnTyping = useCallback(
    (chatId?: string | null) => {
      if (typingTimeoutRef.current !== null) {
        window.clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }
      if (lastTypingSentAtRef.current > 0 && chatId && publicProfile) {
        lastTypingSentAtRef.current = 0;
        void setTypingStatus({
          chatId,
          user: publicProfile,
          isTyping: false,
        });
      } else {
        lastTypingSentAtRef.current = 0;
      }
    },
    [publicProfile]
  );

  const handleComposerChange = (value: string) => {
    setMessageInput(value);
    if (!activeChat || !publicProfile) return;

    if (!value.trim()) {
      clearOwnTyping(activeChat.id);
      return;
    }

    const now = Date.now();
    if (now - lastTypingSentAtRef.current > 1800) {
      lastTypingSentAtRef.current = now;
      void setTypingStatus({
        chatId: activeChat.id,
        user: publicProfile,
        isTyping: true,
      });
    }

    if (typingTimeoutRef.current !== null) {
      window.clearTimeout(typingTimeoutRef.current);
    }
    const targetChatId = activeChat.id;
    typingTimeoutRef.current = window.setTimeout(() => {
      clearOwnTyping(targetChatId);
    }, 3000);
  };

  const handleAttachmentPicked = async (file: File) => {
    setChatError('');
    setPreparingAttachment(true);
    try {
      const prepared = await prepareAttachment(file);
      setPendingAttachment(prepared);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to attach file.');
    } finally {
      setPreparingAttachment(false);
    }
  };

  const cleanupVoiceStream = useCallback(() => {
    if (voiceAnimFrameRef.current !== null) {
      window.cancelAnimationFrame(voiceAnimFrameRef.current);
      voiceAnimFrameRef.current = null;
    }
    if (voiceTimerRef.current !== null) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (voiceAnalyserRef.current) {
      try {
        voiceAnalyserRef.current.disconnect();
      } catch {
        // Ignore disconnect failure
      }
      voiceAnalyserRef.current = null;
    }
    if (voiceAudioCtxRef.current) {
      try {
        void voiceAudioCtxRef.current.close();
      } catch {
        // Ignore close failure
      }
      voiceAudioCtxRef.current = null;
    }
    if (voiceStreamRef.current) {
      voiceStreamRef.current.getTracks().forEach((tr) => tr.stop());
      voiceStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    voiceLoudnessHistoryRef.current = Array(28).fill(0.08);
    setVoiceWaveform(Array(28).fill(0.08));
    setVoicePeakLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      voiceIntentRef.current = 'cancel';
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // Ignore stop errors on unmount
      }
      cleanupVoiceStream();
    };
  }, [cleanupVoiceStream]);

  useEffect(() => {
    if (isRecordingVoice) {
      voiceIntentRef.current = 'cancel';
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // Ignore
      }
      cleanupVoiceStream();
      setIsRecordingVoice(false);
      setVoiceRecordSeconds(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChatId]);

  const handleSendMessage = async (
    e?: React.FormEvent,
    overrideText?: string,
    overrideAttachment?: PreparedAttachment | null
  ) => {
    e?.preventDefault();
    unlockAudioNow();
    if (!activeChat || !publicProfile || preparingAttachment) return;
    const peerUid = activeChat.participantIds.find((id) => id !== publicProfile.uid);
    if (peerUid && privateInfo?.blockedUids?.includes(peerUid)) {
      setChatError(t(lang, 'blockedBannerText'));
      return;
    }
    const textToSend = (overrideText ?? messageInput).trim();
    const attachmentToSend =
      overrideAttachment !== undefined
        ? overrideAttachment
        : overrideText
        ? null
        : pendingAttachment;
    if (!textToSend && !attachmentToSend) return;

    const targetChat = activeChat;
    const clientMsgId = createClientMessageId(targetChat.id);
    const parsedReplyCall = replyingTo ? parseCallLogText(replyingTo.text) : null;
    const replySnippet = replyingTo
      ? (parsedReplyCall
          ? formatCallLogSummaryText(parsedReplyCall, lang, publicProfile.uid)
          : replyingTo.text || replyingTo.attachmentName || ''
        ).slice(0, 120)
      : '';

    clearOwnTyping(targetChat.id);
    setChatError('');
    if (!overrideText && overrideAttachment === undefined) {
      setMessageInput('');
      setPendingAttachment(null);
    }
    setReplyingTo(null);
    setShowEmojiPicker(false);
    setSendPulseKey((k) => k + 1);

    // Instant 0ms optimistic render
    const optimisticMsg: ChatMessage = {
      id: clientMsgId,
      chatId: targetChat.id,
      senderId: publicProfile.uid,
      senderName: publicProfile.displayName,
      text: textToSend,
      attachmentType: attachmentToSend ? attachmentToSend.attachmentType : 'none',
      attachmentName: attachmentToSend ? attachmentToSend.attachmentName : '',
      attachmentMime: attachmentToSend ? attachmentToSend.attachmentMime : '',
      attachmentSize: attachmentToSend ? attachmentToSend.attachmentSize : 0,
      attachmentData: attachmentToSend ? attachmentToSend.attachmentData : '',
      transport: targetChat.channel === 'gmail' ? 'gmail' : 'nearby',
      replyToText: replySnippet,
      createdAt: null,
      optimistic: true,
    };

    seenMessageIdsRef.current.add(clientMsgId);
    setJustSentIds((prev) => {
      const next = new Set(prev);
      next.add(clientMsgId);
      return next;
    });
    window.setTimeout(() => {
      setJustSentIds((prev) => {
        if (!prev.has(clientMsgId)) return prev;
        const next = new Set(prev);
        next.delete(clientMsgId);
        return next;
      });
    }, 1500);

    setOptimisticByChat((prev) => ({
      ...prev,
      [targetChat.id]: [...(prev[targetChat.id] || []), optimisticMsg],
    }));
    void playSentPop();
    if (attachmentToSend) {
      setUploadProgress(5);
    }

    try {
      await sendChatMessage({
        chat: targetChat,
        sender: publicProfile,
        text: textToSend,
        replyToText: replySnippet,
        clientMessageId: clientMsgId,
        attachment: attachmentToSend,
        onProgress: attachmentToSend ? (pct) => setUploadProgress(pct) : undefined,
      });

      const recipientUids = targetChat.participantIds.filter((id) => id !== publicProfile.uid);
      const previewText = buildPushMessagePreview({
        text: textToSend,
        attachmentType: attachmentToSend?.attachmentType,
        attachmentMime: attachmentToSend?.attachmentMime,
        attachmentName: attachmentToSend?.attachmentName,
      });

      let pushRes = { deliveredCount: 0, webPushCount: 0, wsCount: 0 };
      const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
      if (isOnlineNow && firebaseUser && recipientUids.length > 0 && targetChat.channel !== 'nearby') {
        pushRes = await dispatchDevicePushNotification({
          user: firebaseUser,
          chatId: targetChat.id,
          messageId: clientMsgId,
          recipientUids,
          senderName: publicProfile.displayName,
          senderPhoto: publicProfile.photoUrl,
          messagePreview: previewText,
        });
      }

      const peerProfile = getChatPeerProfile(targetChat);
      const nowMs = Date.now();
      const peerOnlineNow = isPeerOnline(peerProfile, nowMs);
      if (!isOnlineNow) {
        setPushToast(t(lang, 'offlineQueuedToast'));
        if (pushToastTimerRef.current !== null) {
          window.clearTimeout(pushToastTimerRef.current);
        }
        pushToastTimerRef.current = window.setTimeout(() => setPushToast(''), 2600);
      } else if (!peerOnlineNow && pushRes.deliveredCount > 0) {
        setPushToast(t(lang, 'pushDeliveredToast'));
        if (pushToastTimerRef.current !== null) {
          window.clearTimeout(pushToastTimerRef.current);
        }
        pushToastTimerRef.current = window.setTimeout(() => setPushToast(''), 2800);
      }

      const isOptedOut = offlineAlertOptOutChats.includes(targetChat.id);
      if (
        isOnlineNow &&
        !peerOnlineNow &&
        pushRes.deliveredCount === 0 &&
        targetChat.channel !== 'nearby' &&
        !isOptedOut
      ) {
        const lastPromptedAt = offlinePromptCooldownRef.current.get(targetChat.id) ?? 0;
        if (nowMs - lastPromptedAt > 120_000) {
          offlinePromptCooldownRef.current.set(targetChat.id, nowMs);
          const savedEmail =
            peerProfile?.showGmail === false
              ? ''
              : peerEmailsByChat[targetChat.id] || pendingEmailsByChat[targetChat.id] || '';
          setOfflineEmailPrompt({
            chatId: targetChat.id,
            peerName: getChatDisplayName(targetChat),
            presenceText: formatPresenceLabel(peerProfile, lang, nowMs),
            messagePreview: textToSend || attachmentToSend?.attachmentName || 'Attachment',
            toEmail: savedEmail,
            editingEmail: !savedEmail,
            sending: false,
            error: '',
          });
          if (!savedEmail && peerProfile?.showGmail !== false) {
            void fetchAllChatParticipantEmails([targetChat.id], publicProfile.uid).then((map) => {
              const found = map[targetChat.id];
              if (found) {
                setPeerEmailsByChat((prev) => ({ ...prev, [targetChat.id]: found }));
                setOfflineEmailPrompt((prev) =>
                  prev && prev.chatId === targetChat.id && !prev.toEmail
                    ? { ...prev, toEmail: found, editingEmail: false }
                    : prev
                );
              }
            });
          }
        }
      }
    } catch (err) {
      setOptimisticByChat((prev) => ({
        ...prev,
        [targetChat.id]: (prev[targetChat.id] || []).filter((m) => m.id !== clientMsgId),
      }));
      setChatError(formatFriendlyError(err));
      if (!overrideText && overrideAttachment === undefined && textToSend) {
        setMessageInput((curr) => (curr ? curr : textToSend));
      }
      if (attachmentToSend && overrideAttachment === undefined) {
        setPendingAttachment((curr) => curr ?? attachmentToSend);
      }
    } finally {
      setUploadProgress(null);
    }
  };

  const stopVoiceRecording = (intent: 'send' | 'cancel') => {
    voiceIntentRef.current = intent;
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        cleanupVoiceStream();
        setIsRecordingVoice(false);
        setVoiceRecordSeconds(0);
      }
    } else {
      cleanupVoiceStream();
      setIsRecordingVoice(false);
      setVoiceRecordSeconds(0);
    }
  };

  const startVoiceRecording = async () => {
    unlockAudioNow();
    setChatError('');
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setChatError(t(lang, 'voiceUnsupported'));
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      voiceStreamRef.current = stream;
      voiceChunksRef.current = [];
      voiceIntentRef.current = 'send';

      const mimeCandidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const chosenMime =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || ''
          : '';

      const recorder = new MediaRecorder(
        stream,
        chosenMime ? { mimeType: chosenMime, audioBitsPerSecond: 32000 } : { audioBitsPerSecond: 32000 }
      );
      mediaRecorderRef.current = recorder;
      voiceStartMsRef.current = Date.now();
      setVoiceRecordSeconds(0);
      setIsRecordingVoice(true);

      // Attach read-only Web Audio AnalyserNode for real-time voice loudness graph
      voiceLoudnessHistoryRef.current = Array(28).fill(0.08);
      setVoiceWaveform(Array(28).fill(0.08));
      setVoicePeakLevel(0);
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          analyser.smoothingTimeConstant = 0.65;
          source.connect(analyser);
          voiceAudioCtxRef.current = ctx;
          voiceAnalyserRef.current = analyser;
          if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => {});
          }

          const timeBuf = new Uint8Array(analyser.fftSize);
          const freqBuf = new Uint8Array(analyser.frequencyBinCount);
          const stepSample = (now: number) => {
            if (!voiceAnalyserRef.current) return;
            if (now - voiceWaveLastTickRef.current >= 44) {
              voiceWaveLastTickRef.current = now;
              voiceAnalyserRef.current.getByteTimeDomainData(timeBuf);
              voiceAnalyserRef.current.getByteFrequencyData(freqBuf);

              // True RMS amplitude loudness from time-domain waveform
              let sumSq = 0;
              for (let i = 0; i < timeBuf.length; i++) {
                const centered = (timeBuf[i] - 128) / 128;
                sumSq += centered * centered;
              }
              const rms = Math.sqrt(sumSq / timeBuf.length);

              // Speech frequency band energy (bins 1..20)
              const speechBins = Math.min(20, freqBuf.length);
              let freqSum = 0;
              for (let i = 1; i < speechBins; i++) {
                freqSum += freqBuf[i] / 255;
              }
              const vocalEnergy = speechBins > 1 ? freqSum / (speechBins - 1) : 0;

              const loudness = Math.min(1, Math.max(0.07, rms * 4.5 + vocalEnergy * 0.48));
              const nextHistory = voiceLoudnessHistoryRef.current.slice(1);
              nextHistory.push(loudness);
              voiceLoudnessHistoryRef.current = nextHistory;
              setVoiceWaveform(nextHistory);
              setVoicePeakLevel(loudness);
            }
            voiceAnimFrameRef.current = window.requestAnimationFrame(stepSample);
          };
          voiceAnimFrameRef.current = window.requestAnimationFrame(stepSample);
        }
      } catch {
        // Fallback gently if Web Audio API analyser is blocked
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          voiceChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const intent = voiceIntentRef.current;
        const elapsedSec = Math.max(1, Math.round((Date.now() - voiceStartMsRef.current) / 1000));
        const rawMime = recorder.mimeType || chosenMime || 'audio/webm';
        const cleanMime = rawMime.split(';')[0] || 'audio/webm';
        const chunks = voiceChunksRef.current.slice();
        voiceChunksRef.current = [];
        cleanupVoiceStream();
        setIsRecordingVoice(false);
        setVoiceRecordSeconds(0);

        if (intent !== 'send' || chunks.length === 0) return;

        const ext = cleanMime.includes('mp4')
          ? 'm4a'
          : cleanMime.includes('ogg')
          ? 'ogg'
          : 'webm';
        const mins = Math.floor(elapsedSec / 60);
        const secs = (elapsedSec % 60).toString().padStart(2, '0');
        const label = `Voice message (${mins}:${secs}).${ext}`;

        setVoiceBusy(true);
        try {
          const blob = new Blob(chunks, { type: cleanMime });
          const voiceFile = new File([blob], label, { type: cleanMime });
          const prepared = await prepareAttachment(voiceFile);
          await handleSendMessage(undefined, '', prepared);
        } catch (err) {
          setChatError(err instanceof Error ? err.message : 'Unable to send voice message.');
        } finally {
          setVoiceBusy(false);
        }
      };

      recorder.start(250);
      if (voiceTimerRef.current !== null) {
        window.clearInterval(voiceTimerRef.current);
      }
      voiceTimerRef.current = window.setInterval(() => {
        const sec = Math.floor((Date.now() - voiceStartMsRef.current) / 1000);
        setVoiceRecordSeconds(sec);
        if (sec >= 180) {
          stopVoiceRecording('send');
        }
      }, 250);
    } catch {
      cleanupVoiceStream();
      setIsRecordingVoice(false);
      setChatError(t(lang, 'micDenied'));
    }
  };

  const getInviteUrl = (inviteCode: string) => buildInviteShareUrl(inviteCode);

  const sharePublicApp = async () => {
    const url = getPublicAppOrigin();
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'LoopLy Chat',
          text: 'Chat with me on LoopLy via Gmail, Invite Code, or Nearby:',
          url,
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    await navigator.clipboard.writeText(url);
    setCopiedAppLink(true);
    setTimeout(() => setCopiedAppLink(false), 2200);
  };

  const copyChatInviteLink = async (chat: ChatRoom) => {
    if (!chat.inviteCode) return;
    await navigator.clipboard.writeText(getInviteUrl(chat.inviteCode));
    setCopiedInviteId(chat.id);
    setTimeout(() => setCopiedInviteId(null), 2000);
  };

  const shareChatInvite = async (chat: ChatRoom) => {
    if (!chat.inviteCode) return;
    const url = getInviteUrl(chat.inviteCode);
    const shareText = `Join my chat on LoopLy (Code: ${chat.inviteCode}): ${url}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'LoopLy Chat Invite', text: shareText, url });
        return;
      } catch {
        // Fall through to copy
      }
    }
    await copyChatInviteLink(chat);
  };

  const openChat = (chatId: string) => {
    unlockAudioNow();
    if (activeChatId !== chatId) {
      setMessages([]);
      setInChatSearchOpen(false);
      setInChatSearchQuery('');
    }
    pendingSnapBottomChatRef.current = chatId;
    userScrolledUpInOpenRef.current = false;
    isNearBottomRef.current = true;
    setActiveChatId(chatId);
    setWorkspaceView('chat');
    setReplyingTo(null);
    setPendingAttachment(null);
    setChatError('');
    setIncomingBanner((prev) => (prev?.chatId === chatId ? null : prev));
    const uid = publicProfile?.uid;
    const chatObj = chats.find((c) => c.id === chatId);
    const chatLatestTs = chatObj?.lastMessageAt?.toMillis?.() ?? 0;
    lastReadAtByChatIdRef.current[chatId] = Math.max(
      lastReadAtByChatIdRef.current[chatId] || 0,
      Date.now(),
      chatLatestTs
    );
    if (uid) {
      try {
        localStorage.setItem(
          `kl_last_read_at_${uid}`,
          JSON.stringify(lastReadAtByChatIdRef.current)
        );
      } catch {
        // Ignore storage errors
      }
    }
    setUnreadCountByChatId((prev) => {
      if (!prev[chatId]) return prev;
      const next = { ...prev };
      delete next[chatId];
      if (uid) {
        try {
          localStorage.setItem(`kl_unread_counts_${uid}`, JSON.stringify(next));
        } catch {
          // Ignore storage errors
        }
      }
      return next;
    });
    setUnreadChatIds((prev) => {
      if (!prev.has(chatId)) return prev;
      const next = new Set(prev);
      next.delete(chatId);
      if (next.size === 0) {
        setBgFcmUnreadCount(0);
      }
      return next;
    });
  };
  openChatRef.current = openChat;

  const handleStartChatFromSearch = async (target: UserSearchResult) => {
    if (!publicProfile || startingSearchUid) return;
    const existingDm = chats.find(
      (c) =>
        c.participantIds.length === 2 &&
        c.participantIds.includes(publicProfile.uid) &&
        c.participantIds.includes(target.uid)
    );
    if (existingDm) {
      setPreviewedUser(null);
      openChat(existingDm.id);
      return;
    }
    setStartingSearchUid(target.uid);
    try {
      const chatId = await startChatByUserProfile({
        currentUser: publicProfile,
        target,
        existingChats: chats,
      });
      setPreviewedUser(null);
      openChat(chatId);
    } catch (err) {
      setChatError(formatFriendlyError(err));
    } finally {
      setStartingSearchUid(null);
    }
  };

  const getChatDisplayName = (chat: ChatRoom): string => {
    if (!publicProfile) return chat.title;
    const peerUid = chat.participantIds.find((id) => id !== publicProfile.uid);
    const livePeer = peerUid ? peerProfiles[peerUid] : undefined;
    if (livePeer?.displayName?.trim()) {
      return livePeer.displayName;
    }
    if (chat.creatorId === publicProfile.uid) {
      return chat.peerName || chat.title;
    }
    return chat.creatorName || chat.title;
  };

  const getChatPeerProfile = (chat: ChatRoom): UserPublicProfile | undefined => {
    if (!publicProfile) return undefined;
    const peerUid = chat.participantIds.find((id) => id !== publicProfile.uid);
    return peerUid ? peerProfiles[peerUid] : undefined;
  };

  const handleStartCall = (chat: ChatRoom, mode: CallMode) => {
    unlockAudioNow();
    if (!publicProfile) return;
    const peerUid = chat.participantIds.find((id) => id !== publicProfile.uid);
    if (!peerUid) {
      setChatError(t(lang, 'callInviteWaitingWarn'));
      return;
    }
    if (privateInfo?.blockedUids?.includes(peerUid)) {
      setChatError(t(lang, 'blockedBannerText'));
      return;
    }
    const peer = peerProfiles[peerUid];
    const callId = generateCallId();
    if (firebaseUser) {
      void dispatchDevicePushNotification({
        user: firebaseUser,
        chatId: chat.id,
        messageId: callId,
        recipientUids: [peerUid],
        senderName: publicProfile.displayName,
        senderPhoto: publicProfile.photoUrl,
        messagePreview:
          mode === 'video' ? t(lang, 'incomingVideoCall') : t(lang, 'incomingVoiceCall'),
        isCall: true,
        callMode: mode,
      });
    }
    setActiveCall({
      callId,
      direction: 'outgoing',
      mode,
      chatId: chat.id,
      peerUid,
      peerName: peer?.displayName || getChatDisplayName(chat),
      peerPhoto: peer?.photoUrl || '',
    });
  };

  const showLaunchSplash = !splashDismissed && (!authReady || !splashMinDone);
  const isMobileDetailActive =
    workspaceView === 'chat' ||
    workspaceView === 'bluetooth';

  let appBody: React.ReactNode;

  if (!authReady) {
    appBody = (
      <div
        className="min-h-[100dvh] flex items-center justify-center bg-[#f6f8fc] dark:bg-[#080a0f] p-6 select-none"
        aria-hidden="true"
      >
        {splashDismissed && <LoopLyLogo variant="splash" />}
      </div>
    );
  } else if (!firebaseUser || !publicProfile || !privateInfo) {
    if (guestBluetoothOpen) {
      appBody = (
        <div className="h-[100dvh] w-full flex flex-col bg-[#f6f8fc] dark:bg-[#080a0f] pt-[env(safe-area-inset-top,0px)]">
          <BluetoothNearbyPanel
            lang={lang}
            currentUser={null}
            initialMode={deepOfflineCode || deepNearbyCode ? 'nearby' : 'wifi'}
            initialNearbyCode={deepNearbyCode}
            initialOfflineCode={deepOfflineCode}
            onRequireAuth={() => {
              setDeepOfflineCode('');
              setGuestBluetoothOpen(false);
            }}
            onClose={() => {
              setDeepOfflineCode('');
              setGuestBluetoothOpen(false);
            }}
          />
        </div>
      );
    } else {
      appBody = (
      <div className="h-[100dvh] w-full overflow-y-auto overflow-x-hidden overscroll-y-auto bg-[#f6f8fc] dark:bg-[#080a0f] bg-[radial-gradient(ellipse_at_top_right,rgba(37,99,235,0.08),transparent_52%)] dark:bg-[radial-gradient(ellipse_at_top_right,rgba(59,130,246,0.11),transparent_52%)] flex flex-col">
        {/* Clean 3-zone Top Bar */}
        <header className="sticky top-0 z-30 shrink-0 px-3 sm:px-6 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-3 sm:py-3.5 border-b border-slate-200/80 dark:border-white/[0.08] bg-white/88 dark:bg-[#0b0e15]/90 backdrop-blur-2xl flex items-center justify-between gap-2 sm:gap-6">
          <LoopLyLogo variant="compact" className="shrink-0" />

          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
            <span className="whitespace-nowrap shrink-0">Gmail</span>
            <span className="whitespace-nowrap shrink-0">Invite Code</span>
            <span className="whitespace-nowrap shrink-0">Offline Code / QR</span>
            <span className="whitespace-nowrap shrink-0">Web Bluetooth</span>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton lang={lang} />
            <div className="hidden sm:grid grid-cols-2 gap-0.5 p-0.5 rounded-xl bg-slate-100/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08]">
              {(
                [
                  { id: 'light' as const, label: t(lang, 'lightMode'), Icon: Sun },
                  { id: 'dark' as const, label: t(lang, 'darkMode'), Icon: Moon },
                ] as const
              ).map((opt) => {
                const Icon = opt.Icon;
                const active = themeMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectThemeMode(opt.id)}
                    className={`min-h-[34px] px-3 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                      active
                        ? opt.id === 'dark'
                          ? 'bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)] border border-[var(--looply-accent-border)] shadow-xs'
                          : 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={cycleThemeMode}
              aria-label="Switch theme"
              className="sm:hidden min-h-[38px] px-2 flex items-center justify-center gap-1 rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-white/70 dark:bg-[#141924] text-xs font-semibold text-slate-700 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#181e2c]"
            >
              {themeMode === 'dark' ? (
                <Moon className="w-4 h-4 shrink-0 text-[var(--looply-accent-text)]" />
              ) : (
                <Sun className="w-4 h-4 text-amber-500 shrink-0" />
              )}
              <span className="hidden xs:inline">{t(lang, themeMode === 'dark' ? 'darkMode' : 'lightMode')}</span>
            </button>
            <button
              ref={headerLangBtnRef}
              type="button"
              onClick={() => {
                setHeaderLangSearch('');
                setHeaderLangOpen((prev) => !prev);
              }}
              aria-label={t(lang, 'allLanguagesLabel')}
              aria-expanded={headerLangOpen}
              title={
                WORLD_LANGUAGES.find((item) => item.code === lang)?.nativeName ||
                t(lang, 'allLanguagesLabel')
              }
              className={`min-h-[38px] min-w-[38px] px-2.5 flex items-center justify-center rounded-xl border transition-colors ${
                headerLangOpen
                  ? 'bg-[var(--looply-accent-soft)] border-[var(--looply-accent-border)] text-[var(--looply-accent-text)]'
                  : 'border-slate-200/80 dark:border-white/[0.08] bg-white/70 dark:bg-[#141924] text-slate-700 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#181e2c]'
              }`}
            >
              <Globe className="w-4 h-4 shrink-0" />
            </button>

            <AnimatePresence>
              {headerLangOpen && (
                <motion.div
                  ref={headerLangMenuRef}
                  initial={{ opacity: 0, y: 6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.97 }}
                  transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
                  className="fixed top-[58px] sm:top-[62px] right-3 sm:right-6 z-50 w-[min(340px,calc(100vw-24px))] glass-panel border border-slate-200/80 dark:border-white/[0.08] rounded-2xl shadow-2xl overflow-hidden"
                >
                  <div className="px-3.5 py-2.5 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Globe className="w-4 h-4 text-[var(--looply-accent-text)] shrink-0" />
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {t(lang, 'allLanguagesLabel')}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setHeaderLangOpen(false)}
                      aria-label="Close"
                      className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-[#181e2c]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="p-2.5 border-b border-slate-200/80 dark:border-white/[0.08]">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={headerLangSearch}
                        onChange={(e) => setHeaderLangSearch(e.target.value)}
                        placeholder={t(lang, 'searchLanguagesPlaceholder')}
                        className="w-full min-h-[36px] pl-8 pr-8 rounded-xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]"
                      />
                      {headerLangSearch && (
                        <button
                          type="button"
                          onClick={() => setHeaderLangSearch('')}
                          aria-label="Clear"
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-100"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-2.5 grid grid-cols-2 gap-1.5 max-h-64 overflow-y-auto">
                    {WORLD_LANGUAGES.filter((item) => {
                      const q = headerLangSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        item.nativeName.toLowerCase().includes(q) ||
                        item.englishName.toLowerCase().includes(q) ||
                        item.code.toLowerCase().includes(q)
                      );
                    }).map((item) => {
                      const isSel = lang === item.code;
                      return (
                        <button
                          key={item.code}
                          type="button"
                          onClick={() => {
                            setLang(item.code);
                            setHeaderLangOpen(false);
                            setHeaderLangSearch('');
                          }}
                          className={`px-2.5 py-2 rounded-xl border text-left transition-colors flex items-center justify-between gap-1.5 ${
                            isSel
                              ? 'bg-[var(--looply-accent)] border-[var(--looply-accent)] text-[var(--looply-accent-fg)]'
                              : 'bg-slate-50/70 dark:bg-[#141924] border-slate-200/80 dark:border-white/[0.08] text-slate-800 dark:text-slate-100 hover:border-[var(--looply-accent-border)]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">{item.nativeName}</div>
                            <div
                              className={`text-[10px] truncate ${
                                isSel ? 'opacity-80' : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {item.englishName}
                            </div>
                          </div>
                          {isSel && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </header>

        {!isOnline && (
          <OfflineIndicator
            lang={lang}
            onOpenOfflineMode={() => {
              unlockAudioNow();
              setGuestBluetoothOpen(true);
            }}
          />
        )}

        <main className="flex-1 w-full px-3.5 sm:px-6 lg:px-8 py-5 sm:py-8 pb-12 flex flex-col">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-5xl w-full mx-auto my-auto grid grid-cols-1 md:grid-cols-12 gap-5 sm:gap-6 lg:gap-8 items-stretch"
          >
            {/* Left Sign-in Column */}
            <div className="md:col-span-7 glass-panel border border-slate-200/85 dark:border-white/[0.08] rounded-3xl p-4 sm:p-6 lg:p-8 flex flex-col justify-between space-y-5 sm:space-y-6 shadow-xl shadow-slate-900/[0.04] dark:shadow-black/50">
              <div className="space-y-4">
                <LoopLyLogo variant="hero" />
                <div className="space-y-2.5 pt-1">
                  <p className="text-xs font-semibold tracking-wide text-[var(--looply-accent-text)]">
                    Gmail · Invite Code · Bluetooth · Nearby P2P
                  </p>
                  <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
                    {t(lang, 'tagline')}
                  </h1>
                  <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                    Sign in once with your Gmail account and chat effortlessly using Gmail addresses, invite codes, or pair nearby devices directly over Web Bluetooth and 6-digit QR rooms.
                  </p>
                </div>
              </div>

              <div className="space-y-3.5">
                {!isOnline && (
                  <div className="p-3.5 sm:p-4 rounded-2xl bg-amber-50/95 dark:bg-amber-950/35 border border-amber-300/80 dark:border-amber-700/60 space-y-2.5">
                    <div className="flex items-start gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
                        <WifiOff className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-xs font-bold text-amber-950 dark:text-amber-200">
                          {t(lang, 'offlineLoginNoticeTitle')}
                        </div>
                        <p className="text-[11px] text-amber-900/90 dark:text-amber-200/85 leading-relaxed">
                          {t(lang, 'offlineLoginNoticeDesc')}
                        </p>
                      </div>
                    </div>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.98 }}
                      onClick={() => {
                        unlockAudioNow();
                        setGuestBluetoothOpen(true);
                      }}
                      className="w-full min-h-[42px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-bold shadow-sm transition-colors flex items-center justify-center gap-2"
                    >
                      <Wifi className="w-4 h-4" />
                      <span>{t(lang, 'offlineLoginActionBtn')}</span>
                    </motion.button>
                  </div>
                )}

                {authError && (
                  <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 leading-relaxed space-y-2">
                    {authError.startsWith('UNAUTHORIZED_DOMAIN::') ? (
                      <>
                        <p>
                          {lang === 'bn'
                            ? 'এই ডোমেইনটি এখনো Firebase Authorized Domains-এ যুক্ত নেই। Firebase Console -> Authentication -> Settings -> Authorized domains-এ নিচের ডোমেইনটি যোগ করুন:'
                            : 'This domain is not yet allowlisted in Firebase Auth. Add this hostname under Firebase Console -> Authentication -> Settings -> Authorized domains:'}
                        </p>
                        <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white/80 dark:bg-[#080a0f] border border-rose-200 dark:border-rose-900">
                          <code className="font-mono-tabular text-[11px] text-slate-900 dark:text-slate-100 truncate">
                            {authError.replace('UNAUTHORIZED_DOMAIN::', '')}
                          </code>
                          <button
                            type="button"
                            onClick={() => {
                              const host = authError.replace('UNAUTHORIZED_DOMAIN::', '');
                              if (host) void navigator.clipboard?.writeText(host);
                            }}
                            className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold shrink-0 flex items-center gap-1"
                          >
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </button>
                        </div>
                      </>
                    ) : (
                      authError
                    )}
                  </div>
                )}

                {/* Mandatory 18+ Age Confirmation Checkbox (No Date Input) */}
                <motion.div
                  animate={consentFlash && !age18Confirmed ? { x: [0, -6, 6, -4, 4, 0] } : { x: 0 }}
                  transition={{ duration: 0.35 }}
                  onClick={() => {
                    setAge18Confirmed((v) => !v);
                    setUnderageError('');
                    setAuthError('');
                  }}
                  className={`p-3.5 rounded-2xl border transition-colors cursor-pointer space-y-1.5 ${
                    age18Confirmed
                      ? 'bg-[var(--looply-accent-soft)] border-[var(--looply-accent-border)]'
                      : 'bg-slate-50/90 dark:bg-[#141924] border-slate-200/80 dark:border-white/[0.08] hover:border-[var(--looply-accent-border)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        role="checkbox"
                        id="preauth-age-18"
                        aria-checked={age18Confirmed}
                        aria-label={t(lang, 'age18CheckboxLabel')}
                        onClick={(e) => {
                          e.stopPropagation();
                          setAge18Confirmed((v) => !v);
                          setUnderageError('');
                          setAuthError('');
                        }}
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          age18Confirmed
                            ? 'bg-[var(--looply-accent)] border-[var(--looply-accent)] text-[var(--looply-accent-fg)]'
                            : 'bg-white dark:bg-[#080a0f] border-slate-300 dark:border-white/20 text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </button>
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100 leading-snug">
                        {t(lang, 'age18CheckboxLabel')}
                      </span>
                    </div>
                    {age18Confirmed && (
                      <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
                        {t(lang, 'ageVerifiedBadge')}
                      </span>
                    )}
                  </div>
                  {underageError && !age18Confirmed && (
                    <p className="pl-8 text-[11px] font-semibold text-rose-600 dark:text-rose-400 leading-snug">
                      {underageError}
                    </p>
                  )}
                </motion.div>

                {/* 3 Mandatory Unchecked Security & Legal Agreements */}
                <motion.div
                  animate={consentFlash ? { x: [0, -6, 6, -4, 4, 0] } : { x: 0 }}
                  transition={{ duration: 0.35 }}
                  className="p-3.5 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-200/80 dark:border-white/[0.08]">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-100">
                      <ShieldCheck className="w-3.5 h-3.5 text-[var(--looply-accent-text)] shrink-0" />
                      <span>{t(lang, 'encryptionActiveBadge')}</span>
                    </span>
                    <span className="text-[10px] font-medium font-mono-tabular text-slate-500 dark:text-slate-400">
                      {agreeTerms && agreePrivacy && agreeSecurity ? '3 / 3 ✓' : `${Number(agreeTerms) + Number(agreePrivacy) + Number(agreeSecurity)} / 3`}
                    </span>
                  </div>

                  {(
                    [
                      {
                        id: 'terms',
                        checked: agreeTerms,
                        onToggle: () => {
                          setAgreeTerms((v) => !v);
                          setAuthError('');
                        },
                        prefix: t(lang, 'consentTermsLabel'),
                        linkLabel: t(lang, 'termsOfServiceTitle'),
                        tab: 'terms' as PolicyTab,
                      },
                      {
                        id: 'privacy',
                        checked: agreePrivacy,
                        onToggle: () => {
                          setAgreePrivacy((v) => !v);
                          setAuthError('');
                        },
                        prefix: t(lang, 'consentPrivacyLabel'),
                        linkLabel: t(lang, 'privacyPolicyTitle'),
                        tab: 'privacy' as PolicyTab,
                      },
                      {
                        id: 'security',
                        checked: agreeSecurity,
                        onToggle: () => {
                          setAgreeSecurity((v) => !v);
                          setAuthError('');
                        },
                        prefix: t(lang, 'consentSecurityLabel'),
                        linkLabel: t(lang, 'consentSecurityLink'),
                        tab: 'security' as PolicyTab,
                      },
                    ] as const
                  ).map((box) => (
                    <div
                      key={box.id}
                      className={`min-h-[44px] px-2.5 py-2 rounded-xl border transition-colors flex items-center gap-3 cursor-pointer ${
                        box.checked
                          ? 'bg-[var(--looply-accent-soft)] border-[var(--looply-accent-border)]'
                          : 'bg-white dark:bg-[#0f131c] border-slate-200/80 dark:border-white/[0.08] hover:border-[var(--looply-accent-border)]'
                      }`}
                      onClick={box.onToggle}
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={box.checked}
                        aria-label={`${box.prefix} ${box.linkLabel}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          box.onToggle();
                        }}
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          box.checked
                            ? 'bg-[var(--looply-accent)] border-[var(--looply-accent)] text-[var(--looply-accent-fg)]'
                            : 'bg-white dark:bg-[#080a0f] border-slate-300 dark:border-white/20 text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </button>
                      <span className="text-xs text-slate-700 dark:text-slate-200 leading-snug">
                        {box.prefix}{' '}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setLegalModalState({ open: true, tab: box.tab });
                          }}
                          className="font-semibold text-[var(--looply-accent-text)] hover:underline inline"
                        >
                          {box.linkLabel}
                        </button>
                      </span>
                    </div>
                  ))}
                </motion.div>

                {/* Tab-isolated multi-account testing toggle */}
                <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/80 dark:bg-[#141924]/90 p-3 space-y-2">
                  <div className="flex items-start gap-2.5">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={tabIsolatedAuth}
                      onClick={() => void handleToggleTabIsolatedAuth(!tabIsolatedAuth)}
                      className={`mt-0.5 w-9 h-5 rounded-full shrink-0 transition-colors flex items-center px-0.5 ${
                        tabIsolatedAuth
                          ? 'bg-[var(--looply-accent)]'
                          : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${
                          tabIsolatedAuth ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => void handleToggleTabIsolatedAuth(!tabIsolatedAuth)}
                        className="text-left text-xs font-semibold text-slate-800 dark:text-slate-100 block"
                      >
                        {t(lang, 'tabIsolatedLabel')}
                      </button>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                        {t(lang, 'tabIsolatedHint')}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-white/[0.06]">
                    {tabIsolatedAuth ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                        <ShieldCheck className="w-3 h-3" />
                        {t(lang, 'tabIsolatedActiveBadge')}
                      </span>
                    ) : (
                      <span className="text-[10px] text-slate-400 dark:text-slate-500" />
                    )}
                    <a
                      href={buildIsolatedTabUrl()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--looply-accent-text)] hover:underline"
                    >
                      <UserPlus className="w-3 h-3" />
                      <span>{t(lang, 'openSecondAccountTabBtn')}</span>
                    </a>
                  </div>
                </div>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  disabled={
                    authLoading || !age18Confirmed || !agreeTerms || !agreePrivacy || !agreeSecurity
                  }
                  onClick={handleGoogleSignIn}
                  className="w-full min-h-[48px] px-6 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-[var(--looply-accent-fg)] text-sm font-bold shadow-lg shadow-slate-900/10 dark:shadow-black/45 transition-all flex items-center justify-center gap-2.5"
                >
                  {authLoading ? (
                    <LoopLyDotsWave size="md" />
                  ) : (
                    <Mail className="w-4 h-4" />
                  )}
                  {authLoading ? t(lang, 'signingIn') : t(lang, 'signInGoogle')}
                </motion.button>

                <button
                  type="button"
                  disabled={
                    authLoading || !age18Confirmed || !agreeTerms || !agreePrivacy || !agreeSecurity
                  }
                  onClick={() => void handleGoogleRedirectSignIn()}
                  className="w-full min-h-[40px] px-4 rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/80 dark:bg-[#141924] hover:bg-slate-100 dark:hover:bg-[#181e2c] disabled:opacity-45 disabled:cursor-not-allowed text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 text-xs font-semibold transition-colors flex items-center justify-center gap-2"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[var(--looply-accent-text)]" />
                  <span>{t(lang, 'redirectLoginBtn')}</span>
                </button>

                {(!age18Confirmed || !agreeTerms || !agreePrivacy || !agreeSecurity) ? (
                  <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400 text-center sm:text-left">
                    {!age18Confirmed ? t(lang, 'age18TickError') : t(lang, 'consentRequiredHint')}
                  </p>
                ) : (
                  !isOnline && (
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 text-center sm:text-left">
                      {t(lang, 'offlineNeedsInternetHint')}
                    </p>
                  )
                )}

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={() => {
                    unlockAudioNow();
                    setGuestBluetoothOpen(true);
                  }}
                  className="w-full min-h-[44px] px-6 rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-white/70 dark:bg-[#141924] hover:bg-slate-100 dark:hover:bg-[#181e2c] text-slate-700 dark:text-slate-100 text-sm font-medium transition-colors flex items-center justify-center gap-2"
                >
                  <Bluetooth className="w-4 h-4 text-[var(--looply-accent-text)]" />
                  {t(lang, 'tryBluetoothNow')}
                </motion.button>

                {!isAppInstalled && (
                  <div className="p-2.5 rounded-xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        {t(lang, 'freeApkTitle')}
                      </span>
                      <a
                        href="/api/download/apk"
                        download="LoopLy.apk"
                        className="min-h-[32px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors shadow-xs shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{t(lang, 'downloadRealApkBtn')}</span>
                      </a>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <a
                        href="/api/download/web-bundle"
                        download="looply-web-app.zip"
                        className="min-h-[28px] px-2 rounded-lg bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)] border border-[var(--looply-accent-border)] text-[10px] font-semibold inline-flex items-center gap-1 hover:opacity-90 transition-opacity"
                      >
                        <Download className="w-3 h-3" />
                        <span>{t(lang, 'downloadWebBundleBtn')}</span>
                      </a>
                      <a
                        href="/api/download/android-apk-kit"
                        download="looply-android-apk-kit.zip"
                        className="min-h-[28px] px-2 rounded-lg bg-white dark:bg-[#0f131c] text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-white/[0.08] text-[10px] font-semibold inline-flex items-center gap-1 hover:border-[var(--looply-accent-border)] transition-colors"
                      >
                        <Download className="w-3 h-3 text-amber-500" />
                        <span>{t(lang, 'downloadApkKitBtn')}</span>
                      </a>
                    </div>
                  </div>
                )}

                <div className="pt-1 flex flex-wrap items-center justify-center sm:justify-start gap-x-3 gap-y-1 text-[11px] font-semibold text-[var(--looply-accent-text)]">
                  {(
                    [
                      { id: 'privacy' as const, label: t(lang, 'privacyPolicyTitle') },
                      { id: 'terms' as const, label: t(lang, 'termsOfServiceTitle') },
                      { id: 'safety' as const, label: t(lang, 'safetyPolicyTitle') },
                      { id: 'security' as const, label: t(lang, 'securityInfoTitle') },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setLegalModalState({ open: true, tab: item.id })}
                      className="hover:underline"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Channel Overview Column */}
            <div className="md:col-span-5 glass-panel border border-slate-200/85 dark:border-white/[0.08] rounded-3xl p-5 sm:p-6 flex flex-col justify-between divide-y divide-slate-200/70 dark:divide-white/[0.08] shadow-xl shadow-slate-900/[0.04] dark:shadow-black/50">
              <div className="pb-5 flex items-start gap-4">
                <div className="w-10 h-10 rounded-xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] text-[var(--looply-accent-text)] flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t(lang, 'cardGmailTitle')}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {t(lang, 'cardGmailDesc')}
                  </p>
                </div>
              </div>

              <div className="py-5 flex items-start gap-4">
                <div className="w-10 h-10 rounded-xl bg-emerald-600/10 dark:bg-emerald-500/15 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t(lang, 'cardCodeTitle')}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {t(lang, 'cardCodeDesc')}
                  </p>
                </div>
              </div>

              <div className="pt-5 flex items-start gap-4">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/10 dark:bg-indigo-500/15 border border-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                  <Bluetooth className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t(lang, 'cardBtTitle')}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {t(lang, 'cardBtDesc')}
                  </p>
                </div>
              </div>
            </div>
          </motion.div>
        </main>
      </div>
      );
    }
  } else {
    appBody = (
    <div className="relative h-[100dvh] w-full pt-[env(safe-area-inset-top,0px)] overflow-hidden flex bg-[#f6f8fc] dark:bg-[#080a0f] text-slate-900 dark:text-slate-100">
      {/* Floating Incoming Message Notification Banner (plays with tone) */}
      <AnimatePresence>
        {incomingBanner && (
          <motion.div
            key={`banner-${incomingBanner.chatId}-${incomingBanner.text}`}
            initial={{ opacity: 0, y: -16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -14, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[92vw] max-w-sm"
          >
            <div className="glass-panel border border-[var(--looply-accent-border)] rounded-2xl shadow-xl p-3 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  if (incomingBanner.chatId) {
                    openChat(incomingBanner.chatId);
                  } else {
                    setIncomingBanner(null);
                  }
                }}
                className="flex-1 min-w-0 flex items-center gap-3 text-left"
              >
                {incomingBanner.senderPhoto || incomingBanner.chatId ? (
                  <UserAvatar
                    name={incomingBanner.senderName}
                    photoUrl={incomingBanner.senderPhoto}
                    size="sm"
                    isOnline
                    ringColorClass="ring-white dark:ring-[#0f131c]"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-xl bg-[var(--looply-accent)] text-[var(--looply-accent-fg)] flex items-center justify-center shrink-0">
                    <BellRing className="w-4 h-4" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                    {t(lang, 'newMsgFrom')} {incomingBanner.senderName}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 truncate">
                    {incomingBanner.text}
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setIncomingBanner(null)}
                aria-label="Dismiss alert"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-[#181e2c] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* COLUMN 1: DESKTOP AFTERGLOW VERTICAL NAVIGATION RAIL */}
      <nav
        aria-label="Primary Navigation"
        className="hidden md:flex w-[74px] shrink-0 flex-col items-center justify-between py-4 px-2 border-r border-slate-200/80 dark:border-white/[0.08] bg-white/90 dark:bg-[#0b0e15]/92 backdrop-blur-2xl h-full z-20"
      >
        <div className="flex flex-col items-center gap-3 w-full">
          <button
            type="button"
            onClick={() => {
              setActiveChatId(null);
              setWorkspaceView('hub');
            }}
            title="LoopLy Home"
            aria-label="LoopLy Home"
            className="w-11 h-11 rounded-2xl flex items-center justify-center hover:scale-105 transition-transform"
          >
            <LoopLyLogo variant="compact" className="[&>span:last-child]:hidden" />
          </button>

          <div className="w-8 h-px bg-slate-200/80 dark:bg-white/[0.08] my-0.5" />

          <button
            type="button"
            onClick={() => {
              setWorkspaceView(activeChatId ? 'chat' : 'hub');
            }}
            title={t(lang, 'messagesHeading')}
            aria-label={t(lang, 'messagesHeading')}
            className={`relative w-11 h-11 rounded-2xl flex items-center justify-center transition-colors ${
              workspaceView === 'hub' || workspaceView === 'chat'
                ? 'bg-[var(--looply-accent)] text-[var(--looply-accent-fg)] shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#181e2c] hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <MessageSquare className="w-5 h-5" />
            {totalUnreadMessages > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-500 text-white text-[10px] font-bold font-mono-tabular leading-none flex items-center justify-center ring-2 ring-white dark:ring-[#0b0e15]">
                {totalUnreadMessages > 99 ? '99+' : totalUnreadMessages}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              unlockAudioNow();
              setConnectModalTab('search');
              setConnectModalOpen(true);
            }}
            title={t(lang, 'contactsNavLabel')}
            aria-label={t(lang, 'contactsNavLabel')}
            className="w-11 h-11 rounded-2xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#181e2c] hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
          >
            <UserPlus className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setProfileModalTab('settings');
              setProfileModalOpen(true);
            }}
            title={t(lang, 'callsNavLabel')}
            aria-label={t(lang, 'callsNavLabel')}
            className="w-11 h-11 rounded-2xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#181e2c] hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
          >
            <History className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              unlockAudioNow();
              setActiveChatId(null);
              setBtInitialMode('wifi');
              setWorkspaceView('bluetooth');
            }}
            title={t(lang, 'nearbyHeader')}
            aria-label={t(lang, 'nearbyHeader')}
            className={`w-11 h-11 rounded-2xl flex items-center justify-center transition-colors ${
              workspaceView === 'bluetooth'
                ? 'bg-[var(--looply-accent)] text-[var(--looply-accent-fg)] shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#181e2c] hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Wifi className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-2.5 w-full">
          <button
            type="button"
            onClick={cycleThemeMode}
            title={`${t(lang, 'themeLabel')}: ${t(lang, themeMode === 'dark' ? 'darkMode' : 'lightMode')}`}
            aria-label="Switch theme"
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#181e2c] transition-colors"
          >
            {themeMode === 'dark' ? (
              <Moon className="w-4 h-4 text-[var(--looply-accent-text)]" />
            ) : (
              <Sun className="w-4 h-4 text-amber-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setProfileModalTab('profile');
              setProfileModalOpen(true);
            }}
            title={t(lang, 'settingsTab')}
            aria-label="Settings"
            className="w-10 h-10 rounded-xl flex items-center justify-center settings-btn-secondary text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 active:scale-90 active:-rotate-12"
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setProfileModalTab('profile');
              setProfileModalOpen(true);
            }}
            title={publicProfile.displayName}
            aria-label={publicProfile.displayName}
            className="rounded-full p-0.5 hover:ring-2 hover:ring-[var(--looply-accent-border)] transition-[transform,box-shadow] duration-150"
          >
            <UserAvatar
              name={publicProfile.displayName}
              photoUrl={publicProfile.photoUrl}
              size="sm"
              isOnline={publicProfile.showOnlineStatus !== false}
              hasStatus={statusAuthorUids.has(publicProfile.uid)}
              ringColorClass="ring-white dark:ring-[#0b0e15]"
            />
          </button>
        </div>
      </nav>

      {/* COLUMN 2: CONVERSATION SIDEBAR */}
      <aside
        className={`${
          isMobileDetailActive ? 'hidden md:flex' : 'flex'
        } w-full md:w-[308px] lg:w-[336px] xl:w-[348px] shrink-0 flex-col border-r border-slate-200/80 dark:border-white/[0.08] bg-white/90 dark:bg-[#0f131c]/90 backdrop-blur-2xl h-full min-h-0 overflow-hidden`}
      >
        {/* Sidebar Header */}
        <div className="px-3 sm:px-4 py-3 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveChatId(null);
              setWorkspaceView('hub');
            }}
            className="text-left shrink-0 flex items-center gap-2"
          >
            <span className="md:hidden">
              <LoopLyLogo
                variant="compact"
                wordmarkDotClassName="inline-block w-[0.9em] h-[0.9em] mx-[0.025em] translate-y-[0.03em] shrink-0"
              />
            </span>
            <span className="hidden md:inline font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {t(lang, 'messagesHeading')}
            </span>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                unlockAudioNow();
                setConnectModalTab('search');
                setConnectModalOpen(true);
              }}
              title={t(lang, 'newChat')}
              aria-label={t(lang, 'newChat')}
              className="hidden md:flex min-h-[34px] min-w-[34px] items-center justify-center rounded-xl bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)] border border-[var(--looply-accent-border)] hover:opacity-90 transition-opacity"
            >
              <MessageSquarePlus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={cycleThemeMode}
              title={`${t(lang, 'themeLabel')}: ${t(lang, themeMode === 'dark' ? 'darkMode' : 'lightMode')}`}
              aria-label="Switch theme"
              className="min-h-[38px] px-2 flex items-center justify-center gap-1 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#181e2c] transition-colors shrink-0"
            >
                {themeMode === 'dark' ? (
                <Moon className="w-4 h-4 shrink-0 text-[var(--looply-accent-text)]" />
              ) : (
                <Sun className="w-4 h-4 text-amber-500 shrink-0" />
              )}
              <span className="hidden sm:inline md:hidden">
                {t(lang, themeMode === 'dark' ? 'darkMode' : 'lightMode')}
              </span>
            </button>
            {isAppLockEnabled(publicProfile.uid) && (
              <button
                type="button"
                onClick={() => setAppLocked(true)}
                title={t(lang, 'appLockNowBtn')}
                aria-label={t(lang, 'appLockNowBtn')}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-[var(--looply-accent-text)] hover:bg-[var(--looply-accent-soft)] transition-colors"
              >
                <Lock className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setProfileModalTab('profile');
                setProfileModalOpen(true);
              }}
              aria-label="Settings"
              className="md:hidden min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl settings-btn-secondary text-slate-600 dark:text-slate-300 active:scale-90 active:-rotate-12"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        {!isOnline && (
          <OfflineIndicator
            lang={lang}
            onOpenOfflineMode={() => {
              setActiveChatId(null);
              setBtInitialMode('wifi');
              setWorkspaceView('bluetooth');
            }}
          />
        )}

        {/* Search & Channel Filter (All | Unread | Status) */}
        <div className="p-3 space-y-2.5 border-b border-slate-200/70 dark:border-white/[0.08] shrink-0">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t(lang, 'searchPlaceholder')}
              className="w-full min-h-[40px] pl-9 pr-9 rounded-xl bg-slate-100/90 dark:bg-[#141924] border border-slate-200/70 dark:border-white/[0.08] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-[#181e2c] flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {searchQuery.trim().length > 0 && Array.from(searchQuery.trim()).length < 3 && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 px-1">
              {t(lang, 'searchMinCharsHint')}
            </p>
          )}

          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100/90 dark:bg-[#0b0e15] border border-slate-200/70 dark:border-white/[0.08] rounded-xl">
            {(
              [
                { id: 'all', label: t(lang, 'allChats') },
                { id: 'unread', label: t(lang, 'unreadFilterLabel') },
                { id: 'status', label: t(lang, 'statusTabLabel') },
              ] as const
            ).map((tab) => {
              const hasFriendStatusDot =
                tab.id === 'status' &&
                statuses.some(
                  (s) => s.uid && s.uid !== publicProfile.uid && !viewedStatusIds.has(s.id)
                );
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`py-1.5 px-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap truncate inline-flex items-center justify-center gap-1.5 ${
                    filterTab === tab.id
                      ? 'bg-white dark:bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)] shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <span>{tab.label}</span>
                  {hasFriendStatusDot && (
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full bg-lime-500 dark:bg-lime-400 shrink-0"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {notifPermission === 'default' && !notifBannerDismissed && !isNativeApkRuntime() && (
          <section className="mx-3 mt-2.5 px-3 py-2 rounded-xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <BellRing className="w-4 h-4 text-[var(--looply-accent-text)] shrink-0" />
              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200 leading-snug line-clamp-2">
                {t(lang, 'enableRealNotifsBanner')}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void handleRequestBgNotifications()}
                className="px-2.5 py-1 rounded-lg bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-[11px] font-semibold whitespace-nowrap transition-colors"
              >
                {t(lang, 'enableRealNotifsAction')}
              </button>
              <button
                type="button"
                onClick={() => setNotifBannerDismissed(true)}
                aria-label="Dismiss"
                className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </section>
        )}

        {/* Chat List or Integrated Status View */}
        <div
          className={`flex-1 min-h-0 px-3 pt-3 space-y-1 chat-list-scroll${
            hasNetlifyBadge ? ' has-netlify-badge' : ''
          }`}
        >
          {filterTab === 'status' ? (() => {
            const myStatuses = statuses.filter((s) => s.uid === publicProfile.uid);
            const friendStatusGroups = new Map<string, UserStatus[]>();
            for (const s of statuses) {
              if (s.uid === publicProfile.uid) continue;
              const list = friendStatusGroups.get(s.uid) || [];
              list.push(s);
              friendStatusGroups.set(s.uid, list);
            }
            const qStatus = searchQuery.trim().toLowerCase();
            const friendEntries = Array.from(friendStatusGroups.entries()).filter(([uid, group]) => {
              if (!qStatus) return true;
              const first = group[0];
              const peerProf = peerProfiles[uid];
              const authorName = (peerProf?.displayName || first.displayName || '').toLowerCase();
              return (
                authorName.includes(qStatus) ||
                group.some((st) => (st.text || '').toLowerCase().includes(qStatus))
              );
            });

            return (
              <div className="space-y-2 pb-2">
                {/* My Status Row */}
                <div className="chat-row-item rounded-xl p-2 bg-slate-50/90 dark:bg-[#141924]/85 border border-slate-200/75 dark:border-white/[0.08] flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (myStatuses.length > 0) {
                        const firstUnseen = myStatuses.findIndex((s) => !viewedStatusIds.has(s.id));
                        setStatusViewer({
                          statuses: myStatuses,
                          initialIndex: firstUnseen >= 0 ? firstUnseen : 0,
                          authorOnline: true,
                        });
                      } else {
                        setStatusCreateOpen(true);
                      }
                    }}
                    className="flex-1 min-w-0 flex items-center gap-3 text-left rounded-lg active:scale-[0.99] transition-transform duration-150"
                  >
                    <UserAvatar
                      name={publicProfile.displayName}
                      photoUrl={publicProfile.photoUrl}
                      size="lg"
                      hasStatus={statusAuthorUids.has(publicProfile.uid)}
                      ringColorClass="ring-white dark:ring-[#141924]"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {t(lang, 'myStatus')}
                        </span>
                        {myStatuses.length > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-lime-500/15 text-lime-600 dark:text-lime-400 text-[10px] font-bold font-mono-tabular">
                            {myStatuses.length}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {myStatuses.length > 0
                          ? t(lang, 'tapToViewStatus')
                          : t(lang, 'tapToAddStatus')}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusCreateOpen(true)}
                    aria-label={t(lang, 'addStatus')}
                    className="shrink-0 min-h-[34px] px-2.5 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-semibold inline-flex items-center gap-1 shadow-xs active:scale-95 transition-transform duration-150"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t(lang, 'addStatus')}</span>
                  </button>
                </div>

                {/* Friends' 24h Statuses */}
                {friendEntries.length === 0 ? (
                  <div className="py-8 px-4 text-center space-y-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {t(lang, 'statusEmptyFriends')}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    {friendEntries.map(([uid, group]) => {
                      const first = group[0];
                      const latest = group[group.length - 1] || first;
                      const peerProf = peerProfiles[uid];
                      const showPres = canSeePeerPresence(peerProf, true);
                      const online = isPeerOnline(peerProf, nowTick, true);
                      const statusAuthorPhoto = peerProf ? peerProf.photoUrl : first.photoUrl;
                      const statusAuthorName = peerProf?.displayName || first.displayName;
                      const previewUrl =
                        first.mediaType === 'image' && first.imageData
                          ? first.imageData
                          : statusAuthorPhoto;
                      const firstUnseenIdx = group.findIndex((s) => !viewedStatusIds.has(s.id));
                      const hasUnseenStatus = firstUnseenIdx >= 0;
                      return (
                        <button
                          key={uid}
                          type="button"
                          onClick={() =>
                            setStatusViewer({
                              statuses: group,
                              initialIndex: hasUnseenStatus ? firstUnseenIdx : 0,
                              authorOnline: showPres ? online : undefined,
                            })
                          }
                          className="chat-row-item w-full min-h-[64px] px-2.5 py-2 rounded-xl border border-transparent hover:bg-slate-100/75 dark:hover:bg-[#141924]/70 flex items-center gap-3 text-left active:scale-[0.99] transition-transform duration-150"
                        >
                          <UserAvatar
                            name={statusAuthorName}
                            photoUrl={previewUrl}
                            size="lg"
                            isOnline={showPres ? online : undefined}
                            hasStatus={hasUnseenStatus}
                            ringColorClass="ring-white dark:ring-[#0f131c]"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {statusAuthorName}
                              </span>
                              <span className="text-[11px] font-mono-tabular text-slate-400 dark:text-slate-500 shrink-0">
                                {formatTime(latest.createdAt)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 mt-0.5">
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {latest.text ||
                                  (latest.mediaType === 'image'
                                    ? t(lang, 'statusPhotoTab')
                                    : t(lang, 'activeStatuses'))}
                              </p>
                              {group.length > 1 && (
                                <span className="shrink-0 min-w-[20px] h-5 px-1.5 rounded-full bg-lime-500/15 text-lime-600 dark:text-lime-400 text-[11px] font-bold font-mono-tabular inline-flex items-center justify-center">
                                  {group.length}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })() : filteredChats.length === 0 && !(searchQuery.trim() && Array.from(searchQuery.trim()).length >= 3) ? (
            <div className="py-10 px-4 text-center space-y-3">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                {t(lang, 'noChatsTitle')}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {t(lang, 'noChatsBody')}
              </p>
              <button
                type="button"
                onClick={() => {
                  setConnectModalTab('search');
                  setConnectModalOpen(true);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors"
              >
                <UserPlus className="w-3.5 h-3.5" />
                {t(lang, 'startFirstChat')}
              </button>
            </div>
          ) : (
            <>
              {filteredChats.map((chat) => {
                const name = getChatDisplayName(chat);
                const peer = getChatPeerProfile(chat);
                const showPres = canSeePeerPresence(peer, true);
                const online = isPeerOnline(peer, nowTick, true);
                const presenceText = formatPresenceLabel(peer, lang, nowTick, true);
                const isSelected = activeChatId === chat.id && workspaceView === 'chat';
                const unreadCount = unreadCountByChatId[chat.id] ?? (unreadChatIds.has(chat.id) ? 1 : 0);
                const hasUnread = unreadCount > 0;
                const isPinned = pinnedOrderMap.has(chat.id);
                const chatPeerUid = chat.participantIds.find((id) => id !== publicProfile.uid);
                const peerHasStatus = Boolean(chatPeerUid && statusAuthorUids.has(chatPeerUid));
                const isPeerBlocked = Boolean(chatPeerUid && privateInfo.blockedUids?.includes(chatPeerUid));
                const chatTypers = activeTypersByChatId[chat.id] || [];
                const isPeerTypingInList = chatTypers.length > 0;
                const longPressPayload = {
                  chat,
                  peerUid: chatPeerUid,
                  displayName: name,
                  photoUrl: peer?.photoUrl,
                  subtitle: presenceText,
                };
                return (
                  <div
                    key={chat.id}
                    className={`group relative w-full min-h-[64px] px-2 py-1.5 rounded-xl flex items-center gap-1.5 border chat-row-item ${
                      isSelected
                        ? 'bg-[var(--looply-accent-soft)] border-[var(--looply-accent-border)]'
                        : isPeerTypingInList
                        ? 'bg-emerald-50/75 dark:bg-emerald-950/20 border-emerald-300/70 dark:border-emerald-700/40'
                        : isPinned
                        ? 'bg-slate-50/90 dark:bg-[#141924]/80 border-slate-200/70 dark:border-white/[0.07] hover:bg-slate-100/80 dark:hover:bg-[#181e2c]'
                        : 'border-transparent hover:bg-slate-100/75 dark:hover:bg-[#141924]/70'
                    }`}
                  >
                    <button
                      type="button"
                      onPointerDown={(e) => startChatRowLongPress(e, longPressPayload)}
                      onPointerMove={moveChatRowLongPress}
                      onPointerUp={endChatRowLongPress}
                      onPointerLeave={cancelChatRowLongPress}
                      onPointerCancel={endChatRowLongPress}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        cancelChatRowLongPress();
                        if (!chatRowLongPressFiredRef.current) {
                          openChatLongPressActions(longPressPayload);
                        }
                      }}
                      onClick={(e) => {
                        if (chatRowLongPressFiredRef.current) {
                          chatRowLongPressFiredRef.current = false;
                          e.preventDefault();
                          e.stopPropagation();
                          return;
                        }
                        openChat(chat.id);
                      }}
                      className="long-press-target flex-1 min-w-0 px-1 py-1 rounded-lg text-left flex items-center gap-3 active:scale-[0.99] transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--looply-accent)]"
                    >
                      <UserAvatar
                        name={name}
                        photoUrl={peer?.photoUrl}
                        size="lg"
                        isOnline={showPres ? online : undefined}
                        hasStatus={peerHasStatus}
                        presenceTitle={presenceText}
                        ringColorClass="ring-white dark:ring-[#0f131c]"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-sm truncate ${
                              hasUnread
                                ? 'font-bold text-slate-950 dark:text-white'
                                : 'font-semibold text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {name}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isPinned && (
                              <Pin
                                className="w-3 h-3 text-[var(--looply-accent-text)] rotate-45 fill-current"
                                aria-label={t(lang, 'pinnedBadge')}
                              />
                            )}
                            {isPeerBlocked && (
                              <Ban
                                className="w-3 h-3 text-rose-500"
                                aria-label={t(lang, 'blockUserBtn')}
                              />
                            )}
                            {mutedChatIds.includes(chat.id) && (
                              <BellOff className="w-3.5 h-3.5 text-slate-400" aria-label={t(lang, 'mutedBadge')} />
                            )}
                            <span
                              className={`text-[11px] font-mono-tabular ${
                                hasUnread
                                  ? 'font-semibold text-[var(--looply-accent-text)]'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {formatTime(chat.lastMessageAt)}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <div
                            className={`flex items-center gap-1.5 text-xs truncate min-w-0 flex-1 ${
                              hasUnread
                                ? 'text-slate-800 dark:text-slate-200 font-medium'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <span
                              className={`shrink-0 font-medium ${
                                online ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-500'
                              }`}
                            >
                              {presenceText}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">
                              {isPeerTypingInList ? (
                                <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                                  <span className="inline-flex items-center gap-[2px]" aria-hidden="true">
                                    <span className="w-1 h-1 rounded-full bg-emerald-500 looply-dot-wave-item" style={{ animationDelay: '0ms' }} />
                                    <span className="w-1 h-1 rounded-full bg-emerald-500 looply-dot-wave-item" style={{ animationDelay: '130ms' }} />
                                    <span className="w-1 h-1 rounded-full bg-emerald-500 looply-dot-wave-item" style={{ animationDelay: '260ms' }} />
                                  </span>
                                  <span className="truncate">{t(lang, 'typingIndicator')}</span>
                                </span>
                              ) : (
                                chat.lastMessageText
                              )}
                            </span>
                          </div>
                          {unreadCount > 0 && (
                            <span
                              aria-label={`${unreadCount} unread messages`}
                              className="shrink-0 min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--looply-accent)] text-[var(--looply-accent-fg)] text-[11px] font-bold font-mono-tabular leading-none inline-flex items-center justify-center shadow-xs"
                            >
                              {unreadCount > 99 ? '99+' : unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  </div>
                );
              })}

              {/* Global 3-letter Prefix User Discovery inside Sidebar Search */}
              {Array.from(searchQuery.trim()).length >= 3 && (() => {
                const shownPeerUids = new Set(
                  filteredChats
                    .flatMap((c) => c.participantIds)
                    .filter((id) => id !== publicProfile.uid)
                );
                const discoverable = sidebarPeopleResults.filter((u) => !shownPeerUids.has(u.uid));
                return (
                  <div className="pt-2.5 mt-2 border-t border-slate-200/70 dark:border-white/[0.08] space-y-1.5">
                    <div className="px-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <span>{t(lang, 'peopleOnLoopLy')}</span>
                      {sidebarSearchingPeople && (
                        <LoopLyDotsWave size="sm" className="text-[var(--looply-accent-text)]" />
                      )}
                    </div>

                    {discoverable.length === 0 && sidebarSearchingPeople ? (
                      <RadarSearchLoader label={t(lang, 'searchingPeople')} compact />
                    ) : discoverable.length === 0 && !sidebarSearchingPeople ? (
                      filteredChats.length === 0 ? (
                        <div className="py-5 px-3 text-center space-y-2.5">
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {t(lang, 'noPeopleFound')}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setConnectModalTab('gmail');
                              setConnectModalOpen(true);
                            }}
                            className="min-h-[36px] px-3.5 rounded-lg bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-medium inline-flex items-center gap-1.5"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            <span>{t(lang, 'cardGmailAction')}</span>
                          </button>
                        </div>
                      ) : null
                    ) : (
                      discoverable.map((person) => {
                        const existingDm = chats.find(
                          (c) =>
                            c.participantIds.length === 2 &&
                            c.participantIds.includes(publicProfile.uid) &&
                            c.participantIds.includes(person.uid)
                        );
                        const canSeePres = canSeePeerPresence(person, Boolean(existingDm));
                        const online =
                          canSeePres && person.onlineStatus === 'online';
                        const isBusy = startingSearchUid === person.uid;
                        const personLongPressPayload = {
                          chat: existingDm,
                          peerUid: person.uid,
                          displayName: person.displayName,
                          photoUrl: person.photoUrl,
                          subtitle:
                            (person.showGmail !== false && person.maskedEmail) ||
                            person.bio ||
                            t(lang, 'noBioYet'),
                        };
                        return (
                          <div
                            key={`search-user-${person.uid}`}
                            className="w-full min-h-[60px] px-2 py-1.5 rounded-xl bg-slate-50/85 dark:bg-[#141924] hover:border-[var(--looply-accent-border)] border border-slate-200/75 dark:border-white/[0.08] flex items-center gap-2 transition-colors"
                          >
                            <button
                              type="button"
                              onPointerDown={(e) => startChatRowLongPress(e, personLongPressPayload)}
                              onPointerMove={moveChatRowLongPress}
                              onPointerUp={endChatRowLongPress}
                              onPointerLeave={cancelChatRowLongPress}
                              onPointerCancel={endChatRowLongPress}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                cancelChatRowLongPress();
                                if (!chatRowLongPressFiredRef.current) {
                                  openChatLongPressActions(personLongPressPayload);
                                }
                              }}
                              onClick={(e) => {
                                if (chatRowLongPressFiredRef.current) {
                                  chatRowLongPressFiredRef.current = false;
                                  e.preventDefault();
                                  e.stopPropagation();
                                  return;
                                }
                                setPreviewedUser(person);
                              }}
                              className="long-press-target flex-1 min-w-0 flex items-center gap-2.5 text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--looply-accent)]"
                            >
                              <UserAvatar
                                name={person.displayName}
                                photoUrl={person.photoUrl}
                                size="md"
                                isOnline={canSeePres ? online : undefined}
                                hasStatus={statusAuthorUids.has(person.uid)}
                                ringColorClass="ring-white dark:ring-[#141924]"
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                    {person.displayName}
                                  </span>
                                  {existingDm && (
                                    <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                  )}
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {(person.showGmail !== false && person.maskedEmail) ||
                                    person.bio ||
                                    t(lang, 'noBioYet')}
                                </p>
                              </div>
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(startingSearchUid)}
                              onClick={() => void handleStartChatFromSearch(person)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-50 text-[var(--looply-accent-fg)] text-[11px] font-semibold flex items-center gap-1 shrink-0 transition-colors"
                            >
                              {isBusy ? (
                                <LoopLyDotsWave size="sm" />
                              ) : (
                                <MessageSquare className="w-3 h-3" />
                              )}
                              <span>{existingDm ? t(lang, 'openChatBtn') : t(lang, 'messageBtn')}</span>
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                );
              })()}
            </>
          )}
        </div>

        {/* Bottom Profile Bar (Desktop) & Good Conversations Footer */}
        <div className="hidden md:flex flex-col surface-elevated-bar shrink-0">
          <div className="px-3 py-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setProfileModalTab('profile');
                setProfileModalOpen(true);
              }}
              className="flex-1 min-w-0 flex items-center gap-2.5 p-1.5 rounded-xl border border-transparent hover:border-slate-200/80 dark:hover:border-white/[0.08] hover:bg-slate-100/90 dark:hover:bg-[#181e2c] text-left transition-colors"
            >
              <UserAvatar
                name={publicProfile.displayName}
                photoUrl={publicProfile.photoUrl}
                size="sm"
                isOnline={publicProfile.showOnlineStatus !== false}
                ringColorClass="ring-white dark:ring-[#0f131c]"
              />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate flex items-center gap-1.5">
                  <span className="truncate">{publicProfile.displayName}</span>
                  {tabIsolatedAuth && (
                    <span
                      title={t(lang, 'tabIsolatedActiveBadge')}
                      className="shrink-0 w-2 h-2 rounded-full bg-emerald-500"
                    />
                  )}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {publicProfile.bio?.trim()
                    ? publicProfile.bio
                    : privateInfo.email}
                </div>
              </div>
            </button>
            <a
              href={buildIsolatedTabUrl()}
              target="_blank"
              rel="noopener noreferrer"
              title={t(lang, 'openSecondAccountTabBtn')}
              aria-label={t(lang, 'openSecondAccountTabBtn')}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl settings-btn-secondary text-slate-600 dark:text-slate-300 hover:text-[var(--looply-accent-text)] shrink-0"
            >
              <UserPlus className="w-4 h-4" />
            </a>
            <button
              type="button"
              onClick={() => {
                setProfileModalTab('profile');
                setProfileModalOpen(true);
              }}
              aria-label="Settings"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl settings-btn-secondary text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 shrink-0 active:scale-90 active:-rotate-12"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
          <div className="px-4 pb-2 text-[11px] font-medium text-slate-400 dark:text-slate-500 tracking-wide">
            {t(lang, 'goodConversationsNote')}
          </div>
        </div>

        {/* Bottom Action Dock (Mobile): Chats, New Chat & Wi-Fi / BT */}
        <div className="md:hidden shrink-0 bg-white/92 dark:bg-[#0f131c]/95 backdrop-blur-2xl border-t border-slate-200/80 dark:border-white/[0.08] chat-dock-container">
          <nav
            className={`h-14 sm:h-16 ${
              hasNetlifyBadge ? 'w-[68%] md:w-full' : 'w-full'
            } grid grid-cols-3 items-center`}
          >
            <button
              type="button"
              onClick={() => setWorkspaceView('hub')}
              className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
                workspaceView === 'hub'
                  ? 'text-[var(--looply-accent-text)]'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <MessageSquarePlus className="w-5 h-5" />
              <span className="text-[10px] font-medium whitespace-nowrap">{t(lang, 'backToChats')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                unlockAudioNow();
                setConnectModalTab('search');
                setConnectModalOpen(true);
              }}
              className="h-full flex flex-col items-center justify-center gap-0.5 text-slate-600 dark:text-slate-400 hover:text-[var(--looply-accent-text)] transition-colors"
            >
              <UserPlus className="w-5 h-5" />
              <span className="text-[10px] font-medium whitespace-nowrap">{t(lang, 'newChat')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                unlockAudioNow();
                setActiveChatId(null);
                setBtInitialMode('wifi');
                setWorkspaceView('bluetooth');
              }}
              className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
                workspaceView === 'bluetooth'
                  ? 'text-[var(--looply-accent-text)]'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[var(--looply-accent-text)]'
              }`}
            >
              <Wifi className="w-5 h-5" />
              <span className="text-[10px] font-medium whitespace-nowrap">Wi-Fi / BT</span>
            </button>
          </nav>
        </div>
      </aside>

      {/* COLUMN 3: MAIN VIEWPORT */}
      <main
        className={`${
          isMobileDetailActive ? 'flex' : 'hidden md:flex'
        } flex-1 min-w-0 min-h-0 flex-col h-full bg-[#f6f8fc] dark:bg-[#080a0f] overflow-hidden`}
      >
        <AnimatePresence mode="wait">
        {workspaceView === 'bluetooth' ? (
          <motion.div
            key="view-bluetooth"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="flex-1 min-h-0 min-w-0 flex flex-col h-full overflow-hidden"
          >
            <BluetoothNearbyPanel
              lang={lang}
              currentUser={publicProfile}
              initialMode={btInitialMode}
              initialNearbyCode={deepNearbyCode}
              initialOfflineCode={deepOfflineCode}
              onRequireAuth={handleGoogleSignIn}
              onClose={() => {
                setDeepOfflineCode('');
                setWorkspaceView('hub');
              }}
            />
          </motion.div>
        ) : workspaceView === 'chat' && activeChat ? (
          <motion.div
            key={`view-chat-${activeChat.id}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingOver(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setIsDraggingOver(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleAttachmentPicked(file);
            }}
            className="relative flex-1 min-h-0 min-w-0 flex flex-col h-full bg-[#f4f6fb] dark:bg-[#080a0f] overflow-hidden"
          >
            {/* Drag & Drop File Overlay */}
            <AnimatePresence>
              {isDraggingOver && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className="absolute inset-0 z-30 bg-[var(--looply-accent-soft)] border-2 border-dashed border-[var(--looply-accent)] rounded-2xl m-3 flex flex-col items-center justify-center gap-2 pointer-events-none"
                >
                  <Upload className="w-8 h-8 text-[var(--looply-accent-text)]" />
                  <p className="text-sm font-semibold text-[var(--looply-accent-text)]">
                    {t(lang, 'dropHere')}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Active Chat Header (Blinking Online Ring + Voice/Video Call + In-Chat Search + Details Drawer) */}
            {(() => {
              const activePeer = getChatPeerProfile(activeChat);
              const activePeerUid = activeChat.participantIds.find((id) => id !== publicProfile.uid);
              const isActivePeerBlocked = Boolean(
                activePeerUid && privateInfo.blockedUids?.includes(activePeerUid)
              );
              const canSeeActivePres = canSeePeerPresence(activePeer, true);
              const activePeerOnline = isPeerOnline(activePeer, nowTick, true);
              const activePresenceText = formatPresenceLabel(activePeer, lang, nowTick, true);
              const canCallPeer = activeChat.participantIds.length >= 2 && !isActivePeerBlocked;
              return (
                <header className="px-2.5 sm:px-6 py-2.5 sm:py-3 border-b border-slate-200/80 dark:border-white/[0.08] bg-white/90 dark:bg-[#0f131c]/90 backdrop-blur-2xl flex items-center justify-between gap-1.5 sm:gap-2 shrink-0">
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveChatId(null);
                        setWorkspaceView('hub');
                      }}
                      aria-label={t(lang, 'backBtn')}
                      className="min-h-[38px] min-w-[38px] sm:min-h-[40px] px-2 sm:px-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-[#181e2c] border border-slate-200/70 dark:border-white/[0.08] hover:bg-slate-200/80 dark:hover:bg-[#1f2738] text-slate-700 dark:text-slate-100 text-xs font-semibold shrink-0 transition-colors"
                    >
                      <ArrowLeft className="w-4 h-4 shrink-0" />
                      <span className="hidden sm:inline">{t(lang, 'backBtn')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPeerProfileModalOpen(true)}
                      title={t(lang, 'viewProfile')}
                      className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 text-left rounded-xl p-1 -m-1 hover:bg-slate-100/80 dark:hover:bg-[#141924] transition-colors"
                    >
                      <UserAvatar
                        name={getChatDisplayName(activeChat)}
                        photoUrl={activePeer?.photoUrl}
                        size="md"
                        isOnline={canSeeActivePres ? activePeerOnline : undefined}
                        hasStatus={Boolean(activePeer?.uid && statusAuthorUids.has(activePeer.uid))}
                        presenceTitle={activePresenceText}
                        ringColorClass="ring-white dark:ring-[#0f131c]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                            {getChatDisplayName(activeChat)}
                          </h2>
                          {mutedChatIds.includes(activeChat.id) && (
                            <BellOff className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-label={t(lang, 'mutedBadge')} />
                          )}
                        </div>
                        {activePeerTypers.length > 0 ? (() => {
                          const leadTyper = activePeerTypers[0];
                          const leadTyperProfile = peerProfiles[leadTyper.uid] || activePeer;
                          return (
                          <div className="text-xs font-medium text-[var(--looply-accent-text)] flex items-center gap-1.5 truncate">
                            <UserAvatar
                              name={leadTyper.displayName}
                              photoUrl={leadTyperProfile?.photoUrl}
                              size="xs"
                              className="!w-4 !h-4 [&>div]:!text-[9px] shrink-0"
                              ringColorClass="ring-white dark:ring-[#0f131c]"
                            />
                            <span className="truncate">
                              {activePeerTypers.map((p) => p.displayName).join(', ')}{' '}
                              {lang === 'bn' ? 'লিখছেন...' : 'is typing...'}
                            </span>
                            <span className="inline-flex items-center gap-0.5 shrink-0" aria-hidden="true">
                              {[0, 1, 2].map((d) => (
                                <span
                                  key={d}
                                  className="w-1 h-1 rounded-full bg-[var(--looply-accent-text)] looply-dot-wave-item"
                                  style={{ animationDelay: `${d * 130}ms` }}
                                />
                              ))}
                            </span>
                          </div>
                          );
                        })() : (
                          <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 truncate">
                            {activePeer && (
                              <>
                                <span
                                  className={
                                    activePeerOnline
                                      ? 'text-emerald-600 dark:text-emerald-400 font-medium shrink-0'
                                      : canSeeActivePres
                                      ? 'text-rose-500 dark:text-rose-400 font-medium shrink-0'
                                      : 'text-slate-400 dark:text-slate-500 font-medium shrink-0'
                                  }
                                >
                                  {activePresenceText}
                                </span>
                                <span aria-hidden="true">·</span>
                              </>
                            )}
                            <span className="shrink-0">
                              {activeChat.channel === 'gmail'
                                ? 'Gmail'
                                : activeChat.channel === 'phone'
                                ? 'Code'
                                : 'Nearby'}
                            </span>
                            <span className="hidden sm:inline" aria-hidden="true">·</span>
                            <span className="hidden sm:inline font-mono-tabular truncate">
                              {resolvePeerMaskedHint({
                                targetHint: activeChat.targetHint,
                                channel: activeChat.channel,
                                peerMaskedEmail: activePeer?.maskedEmail,
                                peerEmail:
                                  activePeer?.showGmail === false
                                    ? ''
                                    : peerEmailsByChat[activeChat.id] ||
                                      pendingEmailsByChat[activeChat.id] ||
                                      '',
                                peerShowGmail: activePeer?.showGmail,
                                viewerEmail: privateInfo?.email || firebaseUser?.email || '',
                                lang,
                              })}
                            </span>
                            {activeChat.participantIds.length === 1 && activeChat.inviteCode && (
                              <>
                                <span className="hidden xs:inline" aria-hidden="true">·</span>
                                <span className="hidden xs:inline text-amber-600 dark:text-amber-400 truncate">
                                  {t(lang, 'inviteWaiting')}
                                </span>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </button>
                  </div>

                  <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setInChatSearchOpen((prev) => {
                          if (prev) setInChatSearchQuery('');
                          return !prev;
                        });
                      }}
                      title={t(lang, 'inChatSearchBtn')}
                      aria-label={t(lang, 'inChatSearchBtn')}
                      className={`min-h-[38px] min-w-[38px] sm:min-h-[40px] sm:min-w-[40px] rounded-xl border flex items-center justify-center transition-colors ${
                        inChatSearchOpen
                          ? 'bg-[var(--looply-accent-soft)] border-[var(--looply-accent-border)] text-[var(--looply-accent-text)]'
                          : 'bg-slate-100/90 dark:bg-[#141924] border-slate-200/70 dark:border-white/[0.08] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <Search className="w-4 h-4 shrink-0" />
                    </button>

                    {canCallPeer && (
                      <>
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.92 }}
                          onClick={() => handleStartCall(activeChat, 'audio')}
                          title={t(lang, 'voiceCall')}
                          aria-label={t(lang, 'voiceCall')}
                          className="min-h-[38px] min-w-[38px] sm:min-h-[40px] sm:min-w-[40px] px-2 sm:px-2.5 rounded-xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] hover:opacity-90 text-[var(--looply-accent-text)] flex items-center justify-center gap-1.5 text-xs font-semibold whitespace-nowrap transition-opacity"
                        >
                          <Phone className="w-4 h-4 shrink-0" />
                          <span className="hidden 2xl:inline">{t(lang, 'voiceCall')}</span>
                        </motion.button>
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.92 }}
                          onClick={() => handleStartCall(activeChat, 'video')}
                          title={t(lang, 'videoCall')}
                          aria-label={t(lang, 'videoCall')}
                          className="min-h-[38px] min-w-[38px] sm:min-h-[40px] sm:min-w-[40px] px-2 sm:px-2.5 rounded-xl bg-slate-100 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] hover:bg-slate-200/80 dark:hover:bg-[#181e2c] text-slate-800 dark:text-slate-100 flex items-center justify-center gap-1.5 text-xs font-semibold whitespace-nowrap transition-colors"
                        >
                          <Video className="w-4 h-4 shrink-0" />
                          <span className="hidden 2xl:inline">{t(lang, 'videoCall')}</span>
                        </motion.button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setDesktopDetailsOpen((v) => !v)}
                      title={t(lang, 'detailsPanelTitle')}
                      aria-label={t(lang, 'detailsPanelTitle')}
                      className={`hidden xl:flex min-h-[40px] min-w-[40px] rounded-xl border items-center justify-center transition-colors ${
                        desktopDetailsOpen
                          ? 'bg-[var(--looply-accent-soft)] border-[var(--looply-accent-border)] text-[var(--looply-accent-text)]'
                          : 'bg-slate-100/90 dark:bg-[#141924] border-slate-200/70 dark:border-white/[0.08] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <PanelRight className="w-4 h-4 shrink-0" />
                    </button>

                    {activeChat.inviteCode && activeChat.participantIds.length === 1 && (
                      <>
                        {activeChat.channel === 'gmail' && (
                          <button
                            type="button"
                            onClick={() => {
                              const savedEmail =
                                pendingEmailsByChat[activeChat.id] ||
                                peerEmailsByChat[activeChat.id] ||
                                '';
                              const latestPreview =
                                activeChat.lastMessageText ||
                                messages[messages.length - 1]?.text ||
                                (lang === 'bn'
                                  ? 'LoopLy-এ আপনাকে মেসেজ করেছেন'
                                  : 'Sent you a message on LoopLy');
                              setOfflineEmailPrompt({
                                chatId: activeChat.id,
                                peerName: getChatDisplayName(activeChat),
                                presenceText: t(lang, 'inviteWaiting'),
                                messagePreview: latestPreview,
                                toEmail: savedEmail,
                                editingEmail: !savedEmail,
                                sending: false,
                                error: '',
                              });
                              if (!savedEmail) {
                                void fetchAllChatParticipantEmails([activeChat.id], publicProfile.uid).then(
                                  (map) => {
                                    const found = map[activeChat.id];
                                    if (found) {
                                      setPeerEmailsByChat((prev) => ({
                                        ...prev,
                                        [activeChat.id]: found,
                                      }));
                                      setOfflineEmailPrompt((prev) =>
                                        prev && prev.chatId === activeChat.id && !prev.toEmail
                                          ? { ...prev, toEmail: found, editingEmail: false }
                                          : prev
                                      );
                                    }
                                  }
                                );
                              }
                            }}
                            title={t(lang, 'notifyViaEmail')}
                            aria-label={t(lang, 'notifyViaEmail')}
                            className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-3 rounded-xl border border-[var(--looply-accent-border)] bg-[var(--looply-accent-soft)] hover:opacity-90 text-xs font-medium text-[var(--looply-accent-text)] flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Mail className="w-3.5 h-3.5 shrink-0" />
                            <span className="hidden sm:inline">{t(lang, 'notifyViaEmail')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => copyChatInviteLink(activeChat)}
                          className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-3 rounded-xl border border-slate-200/80 dark:border-white/[0.08] hover:bg-slate-50 dark:hover:bg-[#181e2c] text-xs font-medium text-slate-700 dark:text-slate-100 flex items-center gap-1 whitespace-nowrap"
                        >
                          {copiedInviteId === activeChat.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span className="hidden sm:inline">{t(lang, 'copied')}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5 shrink-0" />
                              <span className="font-mono-tabular text-[11px] sm:text-xs">{activeChat.inviteCode}</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => shareChatInvite(activeChat)}
                          aria-label="Share invite link"
                          className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-3 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Share2 className="w-3.5 h-3.5 shrink-0" />
                          <span className="hidden sm:inline">Share Link</span>
                        </button>
                      </>
                    )}
                  </div>
                </header>
              );
            })()}

            {!isOnline && (
              <div className="md:hidden shrink-0">
                <OfflineIndicator
                  lang={lang}
                  onOpenOfflineMode={() => {
                    setActiveChatId(null);
                    setBtInitialMode('wifi');
                    setWorkspaceView('bluetooth');
                  }}
                />
              </div>
            )}

            {notifPermission === 'default' && !notifBannerDismissed && !isNativeApkRuntime() && (
              <div className="md:hidden mx-2.5 mt-2 px-3 py-2 rounded-xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <BellRing className="w-4 h-4 text-[var(--looply-accent-text)] shrink-0" />
                  <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200 leading-snug line-clamp-2">
                    {t(lang, 'enableRealNotifsBanner')}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleRequestBgNotifications()}
                    className="px-2.5 py-1 rounded-lg bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-[11px] font-semibold whitespace-nowrap transition-colors"
                  >
                    {t(lang, 'enableRealNotifsAction')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotifBannerDismissed(true)}
                    aria-label="Dismiss"
                    className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Collapsible In-Chat Search Bar */}
            <AnimatePresence>
              {inChatSearchOpen && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.14 }}
                  className="overflow-hidden border-b border-slate-200/80 dark:border-white/[0.08] bg-white/88 dark:bg-[#0f131c]/90 backdrop-blur-xl shrink-0"
                >
                  <div className="px-4 sm:px-6 py-2 flex items-center gap-2">
                    <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                    <input
                      type="text"
                      value={inChatSearchQuery}
                      onChange={(e) => setInChatSearchQuery(e.target.value)}
                      placeholder={t(lang, 'inChatSearchBtn') + '...'}
                      autoFocus
                      className="flex-1 min-h-[34px] px-2 bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                    />
                    {inChatSearchQuery.trim() && (
                      <span className="text-[11px] font-mono-tabular text-[var(--looply-accent-text)] shrink-0">
                        {
                          renderedMessages.filter((m) =>
                            `${m.text || ''} ${m.attachmentName || ''}`
                              .toLowerCase()
                              .includes(inChatSearchQuery.trim().toLowerCase())
                          ).length
                        }
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setInChatSearchQuery('');
                        setInChatSearchOpen(false);
                      }}
                      aria-label="Close search"
                      className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-[#181e2c]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Pending Gmail Auto-Delivery Info Strip */}
            {activeChat.channel === 'gmail' && activeChat.participantIds.length === 1 && (
              <div className="px-4 sm:px-6 py-2 bg-[var(--looply-accent-soft)] border-b border-[var(--looply-accent-border)] text-xs text-[var(--looply-accent-text)] flex items-center gap-2 shrink-0">
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span className="leading-snug">{t(lang, 'pendingAutoDeliverNote')}</span>
              </div>
            )}

            {/* Message Feed & New Message Button */}
            <div className="relative flex-1 flex flex-col overflow-hidden min-h-0 chat-wallpaper-surface">
              <div className="chat-wallpaper-layer" aria-hidden="true" />
              <div
                ref={setFeedScrollNode}
                onScroll={handleFeedScroll}
                className="relative z-[1] flex-1 chat-feed-scroll px-2.5 sm:px-5 pt-3 pb-1.5 space-y-2.5"
              >
                {(() => {
                  const qChat = inChatSearchQuery.trim().toLowerCase();
                  const visibleFeedMessages = qChat
                    ? renderedMessages.filter((m) =>
                        `${m.text || ''} ${m.attachmentName || ''}`.toLowerCase().includes(qChat)
                      )
                    : renderedMessages;
                  if (visibleFeedMessages.length === 0) {
                    return (
                  <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto space-y-4">
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      {qChat
                        ? t(lang, 'noPeopleFound')
                        : `Start chatting with ${getChatDisplayName(activeChat)}.${
                            activeChat.channel === 'gmail' && activeChat.participantIds.length === 1
                              ? ` ${t(lang, 'pendingAutoDeliverNote')}`
                              : activeChat.participantIds.length === 1 && activeChat.inviteCode
                              ? ` Share invite code ${activeChat.inviteCode} so they can join directly.`
                              : ''
                          }`}
                    </p>
                    {!qChat && (
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {['Hello! 👋', 'Kemon acho?', 'Free to talk?'].map((quick) => (
                          <button
                            key={quick}
                            type="button"
                            onClick={() => handleSendMessage(undefined, quick)}
                            className="px-3.5 py-2 rounded-xl bg-white/95 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] hover:border-[var(--looply-accent-border)] text-xs font-medium text-slate-700 dark:text-slate-100 transition-colors"
                          >
                            {quick}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                    );
                  }
                  return visibleFeedMessages.map((msg) => {
                    const origIdx = renderedMessages.findIndex((m) => m.id === msg.id);
                    return (
                    <MessageBubble
                      key={msg.id}
                      id={msg.id}
                      lang={lang}
                      currentUid={publicProfile.uid}
                      text={msg.text}
                      senderName={msg.senderName}
                      timestampText={formatTime(msg.createdAt, msg.optimistic || !msg.createdAt)}
                      isMe={msg.senderId === publicProfile.uid}
                      replyToText={msg.replyToText}
                      attachmentType={msg.attachmentType}
                      attachmentName={msg.attachmentName}
                      attachmentMime={msg.attachmentMime}
                      attachmentSize={msg.attachmentSize}
                      attachmentData={msg.attachmentData}
                      deliveredAt={msg.deliveredAt}
                      readAt={msg.readAt}
                      optimistic={msg.optimistic}
                      pendingSync={!msg.createdAt}
                      justSent={justSentIds.has(msg.id)}
                      justArrived={justArrivedIds.has(msg.id)}
                      reactions={reactionsByMessage.get(msg.id) || []}
                      onReact={(emoji) =>
                        void toggleMessageReaction({
                          chatId: activeChat.id,
                          messageId: msg.id,
                          uid: publicProfile.uid,
                          emoji,
                          currentEmoji: myReactionByMessage.get(msg.id) || null,
                        })
                      }
                      onReply={() => setReplyingTo(msg)}
                      onCopy={() => {
                        if (msg.text) {
                          const parsedCall = parseCallLogText(msg.text);
                          const copyVal = parsedCall
                            ? formatCallLogSummaryText(parsedCall, lang, publicProfile.uid)
                            : msg.text;
                          void navigator.clipboard?.writeText(copyVal).catch(() => null);
                        }
                      }}
                      onShowInfo={() => setMessageInfoTarget(msg)}
                      onBeforeDeleteSand={(rect, isSelf) =>
                        sandDissolveRef.current?.triggerBurst(rect, {
                          isMe: isSelf,
                          isDark: themeMode === 'dark',
                        })
                      }
                      onDelete={() =>
                        deleteChatMessage({
                          chat: activeChat,
                          message: msg,
                          previousMessage: origIdx > 0 ? renderedMessages[origIdx - 1] : null,
                          isLatest: origIdx >= 0 && origIdx === renderedMessages.length - 1,
                          currentUid: publicProfile.uid,
                        })
                      }
                      onPreviewImage={(url, name) => setLightboxImage({ url, name })}
                      onResolveAttachment={(msgId, marker) =>
                        resolveChunkedAttachment(activeChat.id, msgId, marker)
                      }
                    />
                    );
                  });
                })()}

                {/* Real-time Animated Peer Typing Indicator */}
                <AnimatePresence>
                  {activePeerTypers.length > 0 && (() => {
                    const leadTyper = activePeerTypers[0];
                    const leadTyperProfile =
                      peerProfiles[leadTyper.uid] || getChatPeerProfile(activeChat);
                    return (
                    <motion.div
                      key="peer-typing-bubble"
                      initial={{ opacity: 0, y: 10, scale: 0.94 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.96 }}
                      transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                      className="flex items-center gap-2 pt-0.5"
                    >
                      <div className="px-3.5 py-2 rounded-2xl bg-white/95 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] flex items-center gap-2 shadow-sm">
                        <UserAvatar
                          name={leadTyper.displayName}
                          photoUrl={leadTyperProfile?.photoUrl}
                          size="xs"
                          className="!w-6 !h-6 [&>div]:!text-[11px] shrink-0"
                          ringColorClass="ring-white dark:ring-[#141924]"
                        />
                        <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                          {leadTyper.displayName}
                        </span>
                        <span className="flex items-center gap-1" aria-label="typing">
                          {[0, 1, 2].map((dot) => (
                            <span
                              key={dot}
                              className="w-1.5 h-1.5 rounded-full bg-[var(--looply-accent-text)] looply-dot-wave-item"
                              style={{ animationDelay: `${dot * 130}ms` }}
                            />
                          ))}
                        </span>
                      </div>
                    </motion.div>
                    );
                  })()}
                </AnimatePresence>

                <div ref={messagesEndRef} className="!mt-0 h-0" aria-hidden="true" />
              </div>

              {/* Floating 'New Message' Action Button when user is scrolled up */}
              <AnimatePresence>
                {showNewMsgBtn && (
                  <motion.button
                    type="button"
                    initial={{ opacity: 0, y: 14, scale: 0.92 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 12, scale: 0.92 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => scrollFeedToBottom(true)}
                    className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 min-h-[38px] px-4 rounded-full bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-semibold shadow-lg flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ArrowDown className="w-3.5 h-3.5 shrink-0" />
                    <span>{t(lang, 'newMessageBtn')}</span>
                    {unseenScrollCount > 1 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-[10px] font-mono-tabular">
                        {unseenScrollCount}
                      </span>
                    )}
                  </motion.button>
                )}
              </AnimatePresence>
            </div>

            {/* Reply Strip */}
            <AnimatePresence>
              {replyingTo && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.14 }}
                  className="px-4 sm:px-6 py-2 bg-slate-100/90 dark:bg-[#0f131c] border-t border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 truncate text-slate-600 dark:text-slate-300">
                    <span className="font-semibold">{t(lang, 'replyingTo')}: </span>
                    {(() => {
                      const parsedReplyCall = parseCallLogText(replyingTo.text);
                      if (parsedReplyCall) {
                        return formatCallLogSummaryText(parsedReplyCall, lang, publicProfile.uid);
                      }
                      return replyingTo.text || replyingTo.attachmentName;
                    })()}
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyingTo(null)}
                    className="text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 shrink-0 font-medium"
                  >
                    {t(lang, 'cancel')}
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Pending Image / File Attachment Preview & Upload Progress Strip */}
            <AnimatePresence>
              {(pendingAttachment || preparingAttachment || uploadProgress !== null) && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.15 }}
                  className="px-4 sm:px-6 py-2.5 bg-slate-50/90 dark:bg-[#0f131c] border-t border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3"
                >
                  {uploadProgress !== null ? (
                    <MediaUploadWaveBar
                      label={t(lang, 'uploadingFile')}
                      progress={uploadProgress}
                    />
                  ) : preparingAttachment ? (
                    <MediaUploadWaveBar
                      label={lang === 'bn' ? 'ফাইল প্রস্তুত হচ্ছে...' : 'Preparing upload...'}
                      progress={null}
                    />
                  ) : pendingAttachment ? (
                    <>
                      <div className="flex items-center gap-3 min-w-0">
                        {pendingAttachment.attachmentType === 'image' ? (
                          <img
                            src={pendingAttachment.attachmentData}
                            alt={pendingAttachment.attachmentName}
                            referrerPolicy="no-referrer"
                            className="w-11 h-11 rounded-xl object-cover border border-slate-200/80 dark:border-white/[0.08] shrink-0"
                          />
                        ) : pendingAttachment.attachmentMime.startsWith('video/') ? (
                          <div className="w-10 h-10 rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                            <Film className="w-5 h-5" />
                          </div>
                        ) : (
                          <div className="w-10 h-10 rounded-xl bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)] flex items-center justify-center shrink-0">
                            <FileText className="w-5 h-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {pendingAttachment.attachmentName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular">
                            {formatFileSize(pendingAttachment.attachmentSize)}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPendingAttachment(null)}
                        aria-label="Remove attachment"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-[#181e2c] shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </>
                  ) : null}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Quick Emoji Picker */}
            <AnimatePresence>
              {showEmojiPicker && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.14 }}
                  className="px-4 sm:px-6 py-2 bg-white/95 dark:bg-[#0f131c] border-t border-slate-200/80 dark:border-white/[0.08] flex items-center gap-2 overflow-x-auto"
                >
                  {QUICK_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => handleComposerChange(messageInput + em)}
                      className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-slate-100 dark:hover:bg-[#181e2c] text-lg flex items-center justify-center"
                    >
                      {em}
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>

            {chatError && (
              <div className="px-4 sm:px-6 py-2 bg-rose-50 dark:bg-rose-950/40 border-t border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
                <span>{chatError}</span>
                <button
                  type="button"
                  onClick={() => setChatError('')}
                  className="font-semibold underline shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Hidden File Inputs (supports images, videos, and any file up to 100 MB) */}
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void handleAttachmentPicked(file);
              }}
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void handleAttachmentPicked(file);
              }}
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="*/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void handleAttachmentPicked(file);
              }}
            />

            {/* Organized 2-Row Composer Dock (or Blocked Contact Banner) */}
            <div
              className={`relative z-30 overflow-visible border-t border-slate-200/80 dark:border-white/[0.08] bg-white/92 dark:bg-[#0f131c]/92 backdrop-blur-2xl shrink-0 chat-composer-container${
                hasNetlifyBadge ? ' has-netlify-badge' : ''
              }`}
            >
              {(() => {
                const composerPeerUid = activeChat.participantIds.find((id) => id !== publicProfile.uid);
                const composerPeerBlocked = Boolean(
                  composerPeerUid && privateInfo.blockedUids?.includes(composerPeerUid)
                );
                if (composerPeerBlocked && composerPeerUid) {
                  return (
                    <div className="px-4 py-3.5 flex flex-col sm:flex-row items-center justify-between gap-3 bg-amber-50/80 dark:bg-amber-950/25">
                      <div className="flex items-center gap-2.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                        <Ban className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        <span>{t(lang, 'blockedBannerText')}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleToggleBlockUid(composerPeerUid, false)}
                        className="min-h-[38px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                      >
                        {t(lang, 'unblockUserBtn')}
                      </button>
                    </div>
                  );
                }
                return (
              <form
                onSubmit={(e) => handleSendMessage(e)}
                className="px-2.5 pt-2 pb-2 sm:px-4 sm:pt-2.5 sm:pb-3 space-y-2"
              >
                {/* Row 1 (Top): Photo (Files vs Live Camera Menu), Emoji & File options above the message input */}
                <div ref={photoMenuRef} className="relative z-40">
                  <AnimatePresence>
                    {photoMenuOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 8, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 6, scale: 0.96 }}
                        transition={{ duration: 0.14 }}
                        className="absolute bottom-full left-0 mb-2.5 z-50 w-64 max-w-[calc(100vw-24px)] rounded-2xl glass-panel border border-slate-200/80 dark:border-white/[0.08] shadow-2xl p-1.5 space-y-1"
                      >
                        <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                          {t(lang, 'photoSourceTitle')}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setPhotoMenuOpen(false);
                            imageInputRef.current?.click();
                          }}
                          className="w-full min-h-[42px] px-3 rounded-xl hover:bg-slate-100 dark:hover:bg-[#181e2c] text-left flex items-center gap-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors"
                        >
                          <span className="w-8 h-8 rounded-lg bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)] flex items-center justify-center shrink-0">
                            <ImagePlus className="w-4 h-4" />
                          </span>
                          <span className="truncate">{t(lang, 'chooseFromFiles')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPhotoMenuOpen(false);
                            setChatCameraOpen(true);
                          }}
                          className="w-full min-h-[42px] px-3 rounded-xl hover:bg-slate-100 dark:hover:bg-[#181e2c] text-left flex items-center gap-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors"
                        >
                          <span className="w-8 h-8 rounded-lg bg-emerald-600/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                            <Camera className="w-4 h-4" />
                          </span>
                          <span className="truncate">{t(lang, 'takePhotoNow')}</span>
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div className="flex items-center gap-1.5 justify-start overflow-x-auto no-scrollbar min-h-[38px]">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.92 }}
                      onClick={() => setPhotoMenuOpen((v) => !v)}
                      title={t(lang, 'photoSourceTitle')}
                      aria-label={t(lang, 'photoSourceTitle')}
                      aria-expanded={photoMenuOpen}
                      className={`min-h-[36px] px-2.5 rounded-xl border flex items-center gap-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 touch-manipulation ${
                        photoMenuOpen
                          ? 'bg-[var(--looply-accent)] border-[var(--looply-accent)] text-[var(--looply-accent-fg)]'
                          : 'bg-slate-100/90 dark:bg-[#141924] border-slate-200/70 dark:border-white/[0.08] text-slate-700 dark:text-slate-100 hover:bg-slate-200/80 dark:hover:bg-[#181e2c]'
                      }`}
                    >
                      <ImagePlus
                        className={`w-3.5 h-3.5 shrink-0 ${
                          photoMenuOpen ? 'text-current' : 'text-[var(--looply-accent-text)]'
                        }`}
                      />
                      <span>{t(lang, 'photoBtn')}</span>
                    </motion.button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.92 }}
                      onClick={() => videoInputRef.current?.click()}
                      title={t(lang, 'videoBtn')}
                      aria-label={t(lang, 'videoBtn')}
                      className="min-h-[36px] px-2.5 rounded-xl bg-slate-100/90 dark:bg-[#141924] border border-slate-200/70 dark:border-white/[0.08] text-slate-700 dark:text-slate-100 hover:bg-slate-200/80 dark:hover:bg-[#181e2c] flex items-center gap-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 touch-manipulation"
                    >
                      <Film className="w-3.5 h-3.5 shrink-0 text-indigo-500 dark:text-indigo-400" />
                      <span>{t(lang, 'videoBtn')}</span>
                    </motion.button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.92 }}
                      onClick={() => setShowEmojiPicker((v) => !v)}
                      aria-label="Toggle emojis"
                      className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl border transition-colors shrink-0 touch-manipulation ${
                        showEmojiPicker
                          ? 'bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)] border-[var(--looply-accent-border)]'
                          : 'bg-slate-100/90 dark:bg-[#141924] border-slate-200/70 dark:border-white/[0.08] text-slate-600 dark:text-slate-400 hover:bg-slate-200/80 dark:hover:bg-[#181e2c]'
                      }`}
                    >
                      <Smile className="w-4 h-4" />
                    </motion.button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.92 }}
                      onClick={() => fileInputRef.current?.click()}
                      title={t(lang, 'uploadFile')}
                      aria-label={t(lang, 'uploadFile')}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl bg-slate-100/90 dark:bg-[#141924] border border-slate-200/70 dark:border-white/[0.08] text-emerald-600 dark:text-emerald-400 hover:bg-slate-200/80 dark:hover:bg-[#181e2c] transition-colors shrink-0 touch-manipulation"
                    >
                      <Paperclip className="w-4 h-4 shrink-0" />
                    </motion.button>
                  </div>
                </div>

                {/* Row 2 (Bottom): Full-width Message Input / Live Voice Waveform + Voice Button + Send Button */}
                {isRecordingVoice ? (
                  <div className="flex items-center gap-2 p-2 rounded-2xl bg-rose-50/90 dark:bg-rose-950/45 border border-rose-200/90 dark:border-rose-900/60">
                    <div
                      className="w-8 h-8 rounded-xl bg-rose-500/15 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0 transition-transform duration-75"
                      style={{ transform: `scale(${1 + voicePeakLevel * 0.16})` }}
                    >
                      <AudioLines className="w-4 h-4 animate-pulse" />
                    </div>
                    <span className="text-xs font-mono-tabular font-bold text-rose-600 dark:text-rose-400 shrink-0 min-w-[34px]">
                      {Math.floor(voiceRecordSeconds / 60)}:
                      {(voiceRecordSeconds % 60).toString().padStart(2, '0')}
                    </span>
                    {/* Live Voice Loudness Graph (RMS amplitude + vocal band scrolling meter) */}
                    <div
                      role="img"
                      aria-label={t(lang, 'voiceLoudnessLabel')}
                      className="relative flex-1 min-w-[72px] h-10 px-2 py-1.5 rounded-xl bg-white/90 dark:bg-[#080a0f]/85 border border-rose-200/75 dark:border-rose-900/45 flex items-end justify-between gap-[2.5px] overflow-hidden"
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-2 top-1/2 border-t border-dashed border-slate-300/60 dark:border-white/10"
                      />
                      {voiceWaveform.map((level, idx) => {
                        const pct = Math.max(10, Math.min(100, Math.round(level * 100)));
                        const barTone =
                          level > 0.68
                            ? 'from-rose-600 via-red-500 to-amber-400'
                            : level > 0.34
                            ? 'from-amber-500 via-orange-400 to-rose-400'
                            : 'from-emerald-500 to-teal-400';
                        return (
                          <span
                            key={idx}
                            className={`relative z-10 flex-1 max-w-[4px] min-w-[2px] rounded-full bg-gradient-to-t ${barTone} transition-[height] duration-75 ease-out`}
                            style={{ height: `${pct}%` }}
                          />
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => stopVoiceRecording('cancel')}
                      aria-label={t(lang, 'cancelVoice')}
                      title={t(lang, 'cancelVoice')}
                      className="min-h-[40px] min-w-[40px] px-2 rounded-xl bg-white dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] text-slate-600 dark:text-slate-100 hover:text-rose-600 flex items-center justify-center shrink-0 touch-manipulation"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => stopVoiceRecording('send')}
                      disabled={voiceBusy}
                      aria-label={t(lang, 'sendVoice')}
                      className="min-h-[40px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-sm shadow-rose-600/25 touch-manipulation"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span className="hidden xs:inline sm:inline">{t(lang, 'sendVoice')}</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 sm:gap-2 p-1.5 rounded-2xl bg-slate-100/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] focus-within:border-[var(--looply-accent)] transition-colors">
                    <div className="relative flex-1 min-w-0 flex items-center">
                      <textarea
                        rows={1}
                        maxLength={2000}
                        value={messageInput}
                        onChange={(e) => handleComposerChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            if (enterToSend && !e.shiftKey) {
                              e.preventDefault();
                              void handleSendMessage();
                            } else if (!enterToSend && (e.ctrlKey || e.metaKey)) {
                              e.preventDefault();
                              void handleSendMessage();
                            }
                          }
                        }}
                        onBlur={() => clearOwnTyping(activeChat.id)}
                        onPaste={(e) => {
                          const items = e.clipboardData?.items;
                          if (!items) return;
                          for (let i = 0; i < items.length; i++) {
                            const item = items[i];
                            if (item.type.startsWith('image/')) {
                              const blob = item.getAsFile();
                              if (blob) {
                                e.preventDefault();
                                void handleAttachmentPicked(blob);
                                break;
                              }
                            }
                          }
                        }}
                        placeholder={t(lang, 'typeMessage')}
                        className="w-full min-h-[40px] max-h-28 py-2.5 px-2.5 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none resize-none leading-snug"
                      />
                    </div>

                    {/* Voice Record Button right next to Send */}
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.9 }}
                      disabled={isRecordingVoice || voiceBusy}
                      onClick={() => void startVoiceRecording()}
                      title={t(lang, 'voiceBtn')}
                      aria-label={t(lang, 'voiceBtn')}
                      className="min-h-[42px] min-w-[42px] sm:min-h-[40px] sm:min-w-[40px] px-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/50 disabled:opacity-40 flex items-center justify-center gap-1 text-xs font-semibold transition-colors shrink-0 touch-manipulation"
                    >
                      <AudioLines className="w-4 h-4 shrink-0" />
                      <span className="hidden sm:inline">{t(lang, 'voiceBtn')}</span>
                    </motion.button>

                    {/* Send Button */}
                    <motion.button
                      type="submit"
                      whileHover={{ scale: 1.03 }}
                      whileTap={{ scale: 0.91 }}
                      disabled={
                        (!messageInput.trim() && !pendingAttachment) ||
                        preparingAttachment ||
                        voiceBusy
                      }
                      className="min-h-[40px] px-3.5 sm:px-4 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-40 text-[var(--looply-accent-fg)] text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors overflow-hidden shadow-sm"
                    >
                      <motion.span
                        key={sendPulseKey}
                        initial={sendPulseKey > 0 ? { x: -10, y: 10, scale: 0.65, rotate: -15 } : false}
                        animate={{ x: 0, y: 0, scale: 1, rotate: 0 }}
                        transition={{ type: 'spring', stiffness: 380, damping: 18 }}
                        className="inline-flex items-center"
                      >
                        <Send className="w-4 h-4" />
                      </motion.span>
                      <span className="hidden sm:inline">{t(lang, 'send')}</span>
                    </motion.button>
                  </div>
                )}
              </form>
                );
              })()}
            </div>
          </motion.div>
        ) : (
          /* Desktop & Tablet Quick Connect Hub */
          <motion.div
            key="view-hub"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="flex-1 min-h-0 min-w-0 h-full overflow-y-auto p-5 sm:p-6 lg:p-10 flex flex-col"
          >
            <div className="max-w-4xl w-full mx-auto my-auto space-y-6 sm:space-y-8">
              <div className="space-y-2">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
                  {t(lang, 'hubTitle')}
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
                  {t(lang, 'hubSubtitle')}
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
                {/* Gmail Card */}
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  whileHover={{ y: -3 }}
                  transition={{ duration: 0.18, delay: 0.02, ease: [0.16, 1, 0.3, 1] }}
                  className="glass-panel border border-slate-200/80 dark:border-white/[0.08] rounded-3xl p-5 sm:p-6 flex flex-col justify-between space-y-5 shadow-sm"
                >
                  <div className="space-y-3">
                    <div className="w-11 h-11 rounded-2xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] text-[var(--looply-accent-text)] flex items-center justify-center">
                      <Mail className="w-5 h-5" />
                    </div>
                    <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                      {t(lang, 'cardGmailTitle')}
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {t(lang, 'cardGmailDesc')}
                    </p>
                  </div>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => {
                      setConnectModalTab('gmail');
                      setConnectModalOpen(true);
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-bold transition-colors text-center leading-snug shadow-sm"
                  >
                    {t(lang, 'cardGmailAction')}
                  </motion.button>
                </motion.div>

                {/* Invite Code Card */}
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  whileHover={{ y: -3 }}
                  transition={{ duration: 0.18, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
                  className="glass-panel border border-slate-200/80 dark:border-white/[0.08] rounded-3xl p-5 sm:p-6 flex flex-col justify-between space-y-5 shadow-sm"
                >
                  <div className="space-y-3">
                    <div className="w-11 h-11 rounded-2xl bg-emerald-600/10 dark:bg-emerald-500/15 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                      <KeyRound className="w-5 h-5" />
                    </div>
                    <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                      {t(lang, 'cardCodeTitle')}
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {t(lang, 'cardCodeDesc')}
                    </p>
                  </div>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => {
                      setConnectModalTab('invite');
                      setConnectModalOpen(true);
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-slate-900 dark:bg-[#181e2c] hover:bg-slate-800 dark:hover:bg-[#1f2738] border border-transparent dark:border-white/[0.08] text-white dark:text-slate-100 text-xs font-semibold transition-colors text-center leading-snug"
                  >
                    {t(lang, 'cardCodeAction')}
                  </motion.button>
                </motion.div>

                {/* Bluetooth & Nearby Card */}
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  whileHover={{ y: -3 }}
                  transition={{ duration: 0.18, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                  className="glass-panel border border-slate-200/80 dark:border-white/[0.08] rounded-3xl p-5 sm:p-6 flex flex-col justify-between space-y-5 shadow-sm"
                >
                  <div className="space-y-3">
                    <div className="w-11 h-11 rounded-2xl bg-indigo-500/10 dark:bg-indigo-500/15 border border-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
                      <Wifi className="w-5 h-5" />
                    </div>
                    <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                      {t(lang, 'cardBtTitle')}
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {t(lang, 'cardBtDesc')}
                    </p>
                  </div>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => {
                      setBtInitialMode('wifi');
                      setWorkspaceView('bluetooth');
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-white/80 dark:bg-[#141924] hover:bg-slate-50 dark:hover:bg-[#181e2c] text-slate-800 dark:text-slate-100 text-xs font-semibold transition-colors text-center leading-snug"
                  >
                    {t(lang, 'cardBtAction')}
                  </motion.button>
                </motion.div>
              </div>

              {/* Join by Invite Code & Share Quick Bar */}
              <div className="pt-4 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200/80 dark:border-white/[0.08]">
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <KeyRound className="w-4 h-4 text-[var(--looply-accent-text)]" />
                  <span>Got an invite code from a friend?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setConnectModalTab('invite');
                      setConnectModalOpen(true);
                    }}
                    className="font-semibold text-[var(--looply-accent-text)] hover:underline ml-1"
                  >
                    Enter Invite Code
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void sharePublicApp()}
                    className="min-h-[38px] px-3.5 rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-white/90 dark:bg-[#141924] hover:bg-slate-50 dark:hover:bg-[#181e2c] text-slate-700 dark:text-slate-100 text-xs font-medium flex items-center gap-2 whitespace-nowrap transition-colors"
                  >
                    {copiedAppLink ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        {t(lang, 'appLinkCopied')}
                      </>
                    ) : (
                      <>
                        <Share2 className="w-4 h-4 text-[var(--looply-accent-text)]" />
                        {t(lang, 'shareAppLink')}
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
        </AnimatePresence>
      </main>

      {/* COLUMN 4: DESKTOP AFTERGLOW DETAILS & SHARED MOMENTS DRAWER */}
      {workspaceView === 'chat' && activeChat && desktopDetailsOpen && (() => {
        const activePeer = getChatPeerProfile(activeChat);
        const peerUid = activeChat.participantIds.find((id) => id !== publicProfile.uid);
        const canSeePres = canSeePeerPresence(activePeer, true);
        const peerOnline = isPeerOnline(activePeer, nowTick, true);
        const peerPresText = formatPresenceLabel(activePeer, lang, nowTick, true);
        const isPeerBlocked = Boolean(peerUid && privateInfo.blockedUids?.includes(peerUid));
        const isPinned = pinnedOrderMap.has(activeChat.id);
        const isMuted = mutedChatIds.includes(activeChat.id);
        const isSoundMuted = mutedSoundChatIds.includes(activeChat.id);
        const canCallPeer = activeChat.participantIds.length >= 2 && !isPeerBlocked;
        const sharedImages = renderedMessages.filter(
          (m) =>
            m.attachmentType === 'image' &&
            typeof m.attachmentData === 'string' &&
            !m.attachmentData.startsWith('CHUNKED::') &&
            m.attachmentData.length > 0
        );
        const peerMasked = resolvePeerMaskedHint({
          targetHint: activeChat.targetHint,
          channel: activeChat.channel,
          peerMaskedEmail: activePeer?.maskedEmail,
          peerEmail:
            activePeer?.showGmail === false
              ? ''
              : peerEmailsByChat[activeChat.id] || pendingEmailsByChat[activeChat.id] || '',
          peerShowGmail: activePeer?.showGmail,
          viewerEmail: privateInfo?.email || firebaseUser?.email || '',
          lang,
        });

        return (
          <aside className="hidden xl:flex w-[292px] shrink-0 flex-col border-l border-slate-200/80 dark:border-white/[0.08] bg-white/90 dark:bg-[#0f131c]/90 backdrop-blur-2xl h-full overflow-y-auto">
            <div className="px-4 py-3.5 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
              <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                {t(lang, 'detailsPanelTitle')}
              </span>
              <button
                type="button"
                onClick={() => setDesktopDetailsOpen(false)}
                aria-label="Close Details"
                className="min-h-[30px] min-w-[30px] rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-[#181e2c] hover:text-slate-700 dark:hover:text-slate-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="p-4 space-y-5">
              {/* Peer Avatar & Quick Actions */}
              <div className="flex flex-col items-center text-center space-y-2.5 pt-1">
                {activePeer?.photoUrl ? (
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxImage({
                        url: activePeer.photoUrl,
                        name: getChatDisplayName(activeChat),
                        isAvatar: true,
                      })
                    }
                    title={t(lang, 'tapToEnlargePhoto')}
                    aria-label={t(lang, 'tapToEnlargePhoto')}
                    className="group relative rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--looply-accent)] transition-transform hover:scale-[1.03] active:scale-95 cursor-zoom-in"
                  >
                    <UserAvatar
                      name={getChatDisplayName(activeChat)}
                      photoUrl={activePeer.photoUrl}
                      size="xl"
                      isOnline={canSeePres ? peerOnline : undefined}
                      hasStatus={statusAuthorUids.has(activePeer.uid)}
                      ringColorClass="ring-white dark:ring-[#0f131c]"
                    />
                    <span className="absolute -bottom-0.5 -left-0.5 w-6 h-6 rounded-full bg-white/95 dark:bg-[#141924] border border-slate-200 dark:border-white/15 text-slate-700 dark:text-slate-100 shadow-md flex items-center justify-center group-hover:scale-110 transition-transform">
                      <Maximize2 className="w-3 h-3" />
                    </span>
                  </button>
                ) : (
                  <UserAvatar
                    name={getChatDisplayName(activeChat)}
                    photoUrl={activePeer?.photoUrl}
                    size="xl"
                    isOnline={canSeePres ? peerOnline : undefined}
                    hasStatus={Boolean(activePeer?.uid && statusAuthorUids.has(activePeer.uid))}
                    ringColorClass="ring-white dark:ring-[#0f131c]"
                  />
                )}
                <div className="space-y-0.5 min-w-0 w-full">
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                    {getChatDisplayName(activeChat)}
                  </h3>
                  <p className={`text-xs font-medium ${peerOnline ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
                    {peerPresText}
                  </p>
                  {peerMasked && (
                    <p className="text-[11px] font-mono-tabular text-slate-400 dark:text-slate-500 truncate">
                      {peerMasked}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-center gap-2.5 pt-1">
                  {canCallPeer && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleStartCall(activeChat, 'audio')}
                        title={t(lang, 'voiceCall')}
                        aria-label={t(lang, 'voiceCall')}
                        className="w-10 h-10 rounded-xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] text-[var(--looply-accent-text)] hover:opacity-90 flex items-center justify-center transition-opacity"
                      >
                        <PhoneCall className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStartCall(activeChat, 'video')}
                        title={t(lang, 'videoCall')}
                        aria-label={t(lang, 'videoCall')}
                        className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] text-slate-700 dark:text-slate-100 hover:bg-slate-200/80 dark:hover:bg-[#181e2c] flex items-center justify-center transition-colors"
                      >
                        <Video className="w-4 h-4" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setPeerProfileModalOpen(true)}
                    title={t(lang, 'viewProfile')}
                    aria-label={t(lang, 'viewProfile')}
                    className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] text-slate-700 dark:text-slate-100 hover:bg-slate-200/80 dark:hover:bg-[#181e2c] flex items-center justify-center transition-colors"
                  >
                    <Info className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Bio Card */}
              <div className="p-3.5 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  {t(lang, 'bioLabel')}
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                  {activePeer?.bio?.trim() || t(lang, 'noBioYet')}
                </p>
              </div>

              {/* Shared Moments Gallery */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    {t(lang, 'sharedMomentsTitle')}
                  </span>
                  {sharedImages.length > 0 && (
                    <span className="text-[11px] font-mono-tabular text-[var(--looply-accent-text)]">
                      {sharedImages.length}
                    </span>
                  )}
                </div>
                {sharedImages.length === 0 ? (
                  <p className="p-3 rounded-2xl bg-slate-50/75 dark:bg-[#141924]/70 border border-dashed border-slate-200/80 dark:border-white/[0.10] text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {t(lang, 'sharedMomentsEmpty')}
                  </p>
                ) : (
                  <div className="grid grid-cols-3 gap-1.5">
                    {sharedImages.slice(-6).reverse().map((imgMsg) => (
                      <button
                        key={`moment-${imgMsg.id}`}
                        type="button"
                        onClick={() =>
                          setLightboxImage({
                            url: imgMsg.attachmentData!,
                            name: imgMsg.attachmentName || 'Shared moment',
                          })
                        }
                        className="aspect-square rounded-xl overflow-hidden border border-slate-200/80 dark:border-white/[0.08] hover:ring-2 hover:ring-[var(--looply-accent)] transition-all"
                      >
                        <img
                          src={imgMsg.attachmentData}
                          alt={imgMsg.attachmentName || 'Shared moment'}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Conversation Settings & Safety Controls */}
              <div className="space-y-1.5 pt-1 border-t border-slate-200/80 dark:border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => handleTogglePinChat(activeChat.id)}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50/90 dark:bg-[#141924] hover:bg-slate-100 dark:hover:bg-[#181e2c] border border-slate-200/70 dark:border-white/[0.08] flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-100 transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Pin className={`w-3.5 h-3.5 ${isPinned ? 'text-[var(--looply-accent-text)] rotate-45' : ''}`} />
                    <span>{isPinned ? t(lang, 'unpinChat') : t(lang, 'pinChat')}</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setMutedChatIds((prev) =>
                      prev.includes(activeChat.id)
                        ? prev.filter((id) => id !== activeChat.id)
                        : [...prev, activeChat.id]
                    )
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50/90 dark:bg-[#141924] hover:bg-slate-100 dark:hover:bg-[#181e2c] border border-slate-200/70 dark:border-white/[0.08] flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-100 transition-colors"
                >
                  <span className="flex items-center gap-2">
                    {isMuted ? <BellOff className="w-3.5 h-3.5 text-amber-500" /> : <Bell className="w-3.5 h-3.5" />}
                    <span>{isMuted ? t(lang, 'unmuteChatLabel') : t(lang, 'muteChatLabel')}</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setMutedSoundChatIds((prev) =>
                      prev.includes(activeChat.id)
                        ? prev.filter((id) => id !== activeChat.id)
                        : [...prev, activeChat.id]
                    )
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50/90 dark:bg-[#141924] hover:bg-slate-100 dark:hover:bg-[#181e2c] border border-slate-200/70 dark:border-white/[0.08] flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-100 transition-colors"
                >
                  <span className="flex items-center gap-2">
                    {isSoundMuted ? <VolumeX className="w-3.5 h-3.5 text-amber-500" /> : <Volume2 className="w-3.5 h-3.5" />}
                    <span>{isSoundMuted ? t(lang, 'unmuteSoundLabel') : t(lang, 'muteSoundLabel')}</span>
                  </span>
                </button>

                {peerUid && (
                  <button
                    type="button"
                    onClick={() => void handleToggleBlockUid(peerUid)}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50/90 dark:bg-[#141924] hover:bg-rose-50 dark:hover:bg-rose-950/30 border border-slate-200/70 dark:border-white/[0.08] flex items-center justify-between text-xs font-semibold text-rose-600 dark:text-rose-400 transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <Ban className="w-3.5 h-3.5" />
                      <span>{isPeerBlocked ? t(lang, 'unblockUserBtn') : t(lang, 'blockUserBtn')}</span>
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleDeleteChat(activeChat)}
                  className="w-full px-3 py-2.5 rounded-xl bg-rose-50/75 dark:bg-rose-950/25 hover:bg-rose-100 dark:hover:bg-rose-950/45 border border-rose-200/60 dark:border-rose-900/40 flex items-center justify-between text-xs font-semibold text-rose-600 dark:text-rose-400 transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t(lang, 'deleteChatBtn')}</span>
                  </span>
                </button>
              </div>
            </div>
          </aside>
        );
      })()}

      {/* Modals */}
      <AnimatePresence>
        {connectModalOpen && (
          <motion.div
            key="connect-modal-wrap"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50"
          >
            <ConnectModal
              isOpen={connectModalOpen}
              initialTab={connectModalTab}
              initialInviteCode={deepInviteCode}
              lang={lang}
              currentUser={publicProfile}
              existingChats={chats}
              knownProfiles={peerProfiles}
              blockedUids={privateInfo.blockedUids || []}
              onClose={() => {
                setConnectModalOpen(false);
                setDeepInviteCode('');
              }}
              onChatReady={(chatId, meta) => {
                if (meta?.pendingEmail) {
                  setPendingEmailsByChat((prev) => ({ ...prev, [chatId]: meta.pendingEmail! }));
                }
                if (meta?.recipientEmail) {
                  setPeerEmailsByChat((prev) => ({ ...prev, [chatId]: meta.recipientEmail! }));
                }
                openChat(chatId);
              }}
              onPreviewUserProfile={(person) => {
                setConnectModalOpen(false);
                setPreviewedUser(person);
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Discovered User Profile Preview Modal */}
      <AnimatePresence>
        {previewedUser && (
          <motion.div
            key="discovered-user-preview"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => setPreviewedUser(null)}
            className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 14 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm glass-panel border border-slate-200/80 dark:border-white/[0.08] rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl mobile-sheet-safe"
            >
              <div className="sm:hidden flex justify-center pt-2.5 pb-0.5">
                <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
              </div>
              <div className="px-4 py-3.5 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setPreviewedUser(null)}
                    aria-label={t(lang, 'backBtn')}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-[#181e2c] hover:bg-slate-200/80 dark:hover:bg-[#1f2738] text-slate-700 dark:text-slate-100"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {t(lang, 'userProfilePreviewTitle')}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewedUser(null)}
                  aria-label="Close"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#181e2c]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 flex flex-col items-center text-center space-y-4">
                {(() => {
                  const existingDm = chats.find(
                    (c) =>
                      c.participantIds.length === 2 &&
                      c.participantIds.includes(publicProfile.uid) &&
                      c.participantIds.includes(previewedUser.uid)
                  );
                  const canSeePres = canSeePeerPresence(previewedUser, Boolean(existingDm));
                  const isOnline =
                    canSeePres && previewedUser.onlineStatus === 'online';
                  const isBusy = startingSearchUid === previewedUser.uid;
                  return (
                    <>
                      {previewedUser.photoUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxImage({
                              url: previewedUser.photoUrl,
                              name: previewedUser.displayName,
                              isAvatar: true,
                            })
                          }
                          title={t(lang, 'tapToEnlargePhoto')}
                          aria-label={t(lang, 'tapToEnlargePhoto')}
                          className="group relative rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--looply-accent)] transition-transform hover:scale-[1.03] active:scale-95 cursor-zoom-in"
                        >
                          <UserAvatar
                            name={previewedUser.displayName}
                            photoUrl={previewedUser.photoUrl}
                            size="xl"
                            isOnline={canSeePres ? isOnline : undefined}
                            hasStatus={statusAuthorUids.has(previewedUser.uid)}
                            ringColorClass="ring-white dark:ring-[#0f131c]"
                          />
                          <span className="absolute -bottom-0.5 -left-0.5 w-6 h-6 rounded-full bg-white/95 dark:bg-[#141924] border border-slate-200 dark:border-white/15 text-slate-700 dark:text-slate-100 shadow-md flex items-center justify-center group-hover:scale-110 transition-transform">
                            <Maximize2 className="w-3 h-3" />
                          </span>
                        </button>
                      ) : (
                        <UserAvatar
                          name={previewedUser.displayName}
                          photoUrl={previewedUser.photoUrl}
                          size="xl"
                          isOnline={canSeePres ? isOnline : undefined}
                          hasStatus={statusAuthorUids.has(previewedUser.uid)}
                          ringColorClass="ring-white dark:ring-[#0f131c]"
                        />
                      )}
                      <div className="space-y-1">
                        <h4 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                          {previewedUser.displayName}
                        </h4>
                        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          {canSeePres ? (
                            isOnline ? (
                              <span className="text-emerald-600 dark:text-emerald-400">
                                ● {t(lang, 'online')}
                              </span>
                            ) : (
                              <span>{t(lang, 'offline')}</span>
                            )
                          ) : (
                            <span>{t(lang, 'presenceHidden')}</span>
                          )}
                          {previewedUser.showGmail !== false && previewedUser.maskedEmail ? (
                            <>
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              <span className="font-mono-tabular">{previewedUser.maskedEmail}</span>
                            </>
                          ) : null}
                        </div>
                      </div>
                      <div className="w-full p-3 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] text-left">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-500">
                          {t(lang, 'bioLabel')}
                        </div>
                        <p className="text-xs text-slate-700 dark:text-slate-200 mt-1 leading-relaxed">
                          {previewedUser.bio?.trim() ? previewedUser.bio : t(lang, 'noBioYet')}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(startingSearchUid)}
                        onClick={() => void handleStartChatFromSearch(previewedUser)}
                        className="w-full min-h-[44px] px-4 rounded-2xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-50 text-[var(--looply-accent-fg)] text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
                      >
                        {isBusy ? (
                          <LoopLyDotsWave size="sm" />
                        ) : (
                          <MessageSquare className="w-4 h-4" />
                        )}
                        <span>{existingDm ? t(lang, 'openChatBtn') : t(lang, 'startChatBtn')}</span>
                      </button>
                    </>
                  );
                })()}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {profileModalOpen && (
          <ProfileModal
            key="profile-settings-modal"
            isOpen={profileModalOpen}
            initialTab={profileModalTab}
          lang={lang}
          themeMode={themeMode}
          accentTheme={accentTheme}
          chatWallpaper={chatWallpaper}
          soundOn={soundOn}
          notifPermission={notifPermission}
          pushRegistered={pushRegistered}
          isAppInstalled={isAppInstalled}
          enterToSend={enterToSend}
          publicProfile={publicProfile}
          privateInfo={privateInfo}
          peerProfiles={peerProfiles}
          callHistory={callHistory}
          onClose={() => setProfileModalOpen(false)}
          onOpenChatFromCall={(chatId) => {
            setProfileModalOpen(false);
            openChat(chatId);
          }}
          onStartCallFromHistory={(chatId, mode) => {
            const targetChat = chats.find((c) => c.id === chatId);
            if (targetChat) {
              setProfileModalOpen(false);
              handleStartCall(targetChat, mode);
            }
          }}
          onUpdated={(updates) => {
            setPublicProfile((prev) =>
              prev
                ? {
                    ...prev,
                    displayName: updates.displayName,
                    bio: updates.bio,
                    photoUrl: updates.photoUrl,
                    showGmail: updates.showGmail,
                    onlineVisibility: updates.onlineVisibility,
                    showOnlineStatus: updates.showOnlineStatus,
                    searchable: updates.searchable,
                  }
                : prev
            );
            setPrivateInfo((prev) =>
              prev
                ? {
                    ...prev,
                    language: updates.language,
                    readReceiptsEnabled: updates.readReceiptsEnabled,
                  }
                : prev
            );
            setLang(updates.language);
          }}
          onChangeTheme={(mode) => handleSelectThemeMode(mode)}
          onChangeAccentTheme={handleChangeAccentTheme}
          onChangeChatWallpaper={handleChangeChatWallpaper}
          onChangeLanguage={(nextLang) => setLang(nextLang)}
          onToggleSound={toggleSound}
          onRequestBgNotifications={() => void handleRequestBgNotifications()}
          onRepairPushSync={() => handleRepairPushSync()}
          onTestClosedAppPush={() => handleTestAlert()}
          onToggleEnterToSend={toggleEnterToSend}
          onUnblockUser={(uid) => handleToggleBlockUid(uid, false)}
          onOpenLegalModal={(tab) => setLegalModalState({ open: true, tab })}
          onOpenInviteModal={() => {
            setConnectModalTab('invite');
            setConnectModalOpen(true);
          }}
          onPreviewPhoto={(url, name) => setLightboxImage({ url, name, isAvatar: true })}
          onExportData={handleExportMyData}
          onLockAppNow={() => setAppLocked(true)}
          onAppLockChanged={() => setAppLockVersion((v) => v + 1)}
          isTabIsolated={tabIsolatedAuth}
          firebaseUser={firebaseUser}
          pendingAppUpdate={pendingAppUpdate}
            onSwitchAccount={() => void handleSwitchAccount()}
            onSignOut={handleSignOut}
            onDeleteAccount={handleDeleteAccount}
          />
        )}
      </AnimatePresence>

      {/* Contact / Peer Profile Modal (with active 24h statuses + Safety + Delete Chat) */}
      <AnimatePresence>
        {peerProfileModalOpen && activeChat && (() => {
          const activePeer = getChatPeerProfile(activeChat);
          const peerUid = activeChat.participantIds.find((id) => id !== publicProfile.uid);
          const peerStatuses = peerUid ? statuses.filter((s) => s.uid === peerUid) : [];
          const peerOnline = isPeerOnline(activePeer, nowTick, true);
          const peerIsBlocked = Boolean(peerUid && privateInfo.blockedUids?.includes(peerUid));
          return (
            <motion.div
              key="peer-profile-wrap"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="fixed inset-0 z-50"
            >
              <PeerProfileModal
                isOpen={peerProfileModalOpen}
                lang={lang}
                chat={activeChat}
                displayName={getChatDisplayName(activeChat)}
                peerProfile={activePeer}
                isOnline={peerOnline}
                presenceLabel={formatPresenceLabel(activePeer, lang, nowTick, true)}
                peerStatuses={peerStatuses}
                isChatMuted={mutedChatIds.includes(activeChat.id)}
                isChatSoundMuted={mutedSoundChatIds.includes(activeChat.id)}
                isPinned={pinnedOrderMap.has(activeChat.id)}
                isBlocked={peerIsBlocked}
                savedPeerEmail={
                  activePeer?.showGmail === false
                    ? ''
                    : peerEmailsByChat[activeChat.id] || pendingEmailsByChat[activeChat.id] || ''
                }
                viewerEmail={privateInfo?.email || firebaseUser?.email || ''}
                autoOfferOfflineGmail={!offlineAlertOptOutChats.includes(activeChat.id)}
                officialMailerReady={officialMailerReady}
                onToggleChatMute={() => {
                  setMutedChatIds((prev) =>
                    prev.includes(activeChat.id)
                      ? prev.filter((id) => id !== activeChat.id)
                      : [...prev, activeChat.id]
                  );
                }}
                onToggleChatSoundMute={() => {
                  setMutedSoundChatIds((prev) =>
                    prev.includes(activeChat.id)
                      ? prev.filter((id) => id !== activeChat.id)
                      : [...prev, activeChat.id]
                  );
                }}
                onTogglePinChat={() => handleTogglePinChat(activeChat.id)}
                onToggleBlock={
                  peerUid ? () => handleToggleBlockUid(peerUid) : undefined
                }
                onOpenReport={
                  peerUid
                    ? () => {
                        setPeerProfileModalOpen(false);
                        setReportTarget({
                          uid: peerUid,
                          name: getChatDisplayName(activeChat),
                          chatId: activeChat.id,
                        });
                      }
                    : undefined
                }
                onSavePeerEmail={(email) => {
                  if (email) {
                    setPeerEmailsByChat((prev) => ({ ...prev, [activeChat.id]: email }));
                  }
                }}
                onToggleAutoOfferOfflineGmail={() => {
                  setOfflineAlertOptOutChats((prev) =>
                    prev.includes(activeChat.id)
                      ? prev.filter((id) => id !== activeChat.id)
                      : [...prev, activeChat.id]
                  );
                }}
                onSendGmailAlert={async (toEmail) =>
                  sendGmailAlertEmail({
                    to: toEmail,
                    senderName: publicProfile.displayName,
                    senderEmail: privateInfo.email,
                    messagePreview: activeChat.lastMessageText || 'Sent you a message on LoopLy',
                    appUrl: `${getPublicAppOrigin()}/?chat=${encodeURIComponent(activeChat.id)}`,
                    isBangla: lang === 'bn',
                  })
                }
                getGmailComposeUrl={(toEmail) =>
                  buildGmailWebComposeUrl({
                    to: toEmail,
                    senderName: publicProfile.displayName,
                    messagePreview: activeChat.lastMessageText || 'Sent you a message on LoopLy',
                    appUrl: `${getPublicAppOrigin()}/?chat=${encodeURIComponent(activeChat.id)}`,
                    isBangla: lang === 'bn',
                  })
                }
                getMobileMailtoUrl={(toEmail) =>
                  buildMobileMailtoUrl({
                    to: toEmail,
                    senderName: publicProfile.displayName,
                    messagePreview: activeChat.lastMessageText || 'Sent you a message on LoopLy',
                    appUrl: `${getPublicAppOrigin()}/?chat=${encodeURIComponent(activeChat.id)}`,
                    isBangla: lang === 'bn',
                  })
                }
                onStartCall={(mode) => handleStartCall(activeChat, mode)}
                onOpenStatus={(list, idx) => {
                  setPeerProfileModalOpen(false);
                  setStatusViewer({
                    statuses: list,
                    initialIndex: idx,
                    authorOnline: peerOnline,
                  });
                }}
                onPreviewPhoto={(url, name) => setLightboxImage({ url, name, isAvatar: true })}
                onDeleteChat={() => handleDeleteChat(activeChat)}
                onClose={() => setPeerProfileModalOpen(false)}
              />
            </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* Report User & Safety Modal */}
      {reportTarget && (
        <ReportUserModal
          isOpen={Boolean(reportTarget)}
          lang={lang}
          targetName={reportTarget.name}
          isAlreadyBlocked={Boolean(privateInfo.blockedUids?.includes(reportTarget.uid))}
          onSubmitReport={async ({ reason, details, alsoBlock }) => {
            await submitUserReport({
              reporterUid: publicProfile.uid,
              reportedUid: reportTarget.uid,
              chatId: reportTarget.chatId,
              reason: reason as ReportReason,
              details,
            });
            if (alsoBlock) {
              await handleToggleBlockUid(reportTarget.uid, true);
            }
          }}
          onClose={() => setReportTarget(null)}
        />
      )}

      {/* Create 24h Status Modal */}
      <AnimatePresence>
        {statusCreateOpen && (
          <motion.div
            key="status-create-wrap"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50"
          >
            <StatusModal
              mode="create"
              lang={lang}
              currentUser={publicProfile}
              onClose={() => setStatusCreateOpen(false)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* 24h Status Story Viewer */}
      <AnimatePresence>
        {statusViewer && (
          <motion.div
            key="status-viewer-wrap"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50"
          >
            <StatusModal
              mode="view"
              lang={lang}
              currentUser={publicProfile}
              peerProfiles={peerProfiles}
              statuses={statusViewer.statuses}
              initialIndex={statusViewer.initialIndex}
              authorOnline={statusViewer.authorOnline}
              onStatusViewed={markStatusViewed}
              onClose={() => setStatusViewer(null)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <CameraCaptureModal
        isOpen={chatCameraOpen}
        mode="chat"
        lang={lang}
        onCaptureFile={async (file) => {
          const prepared = await prepareAttachment(file);
          await handleSendMessage(undefined, '', prepared);
        }}
        onClose={() => setChatCameraOpen(false)}
      />

      {/* Smooth Image & Profile Photo Lightbox Preview */}
      <AnimatePresence>
        {lightboxImage && (() => {
          const displayLightboxUrl =
            lightboxImage.isAvatar &&
            lightboxImage.url.includes('googleusercontent.com') &&
            /=s\d+-c$/.test(lightboxImage.url)
              ? lightboxImage.url.replace(/=s\d+-c$/, '=s512-c')
              : lightboxImage.url;
          return (
          <motion.div
            key="image-lightbox"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setLightboxImage(null)}
            className="fixed inset-0 z-[70] bg-black/88 backdrop-blur-sm flex flex-col items-center justify-center p-4 gap-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-3xl flex items-center justify-between text-white gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  aria-label={t(lang, 'backBtn')}
                  className="min-h-[40px] px-3 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{t(lang, 'backBtn')}</span>
                </button>
                <span className="text-sm font-medium truncate">{lightboxImage.name}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => triggerFileDownload(displayLightboxUrl, lightboxImage.name)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  {t(lang, 'downloadFile')}
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  aria-label="Close image preview"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/15 hover:bg-white/25 text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <motion.img
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.92 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              src={displayLightboxUrl}
              alt={lightboxImage.name}
              referrerPolicy="no-referrer"
              className={
                lightboxImage.isAvatar
                  ? 'w-72 h-72 sm:w-96 sm:h-96 max-w-[88vw] max-h-[75dvh] aspect-square rounded-3xl object-cover shadow-2xl border border-white/15 bg-black/50'
                  : 'max-h-[80dvh] max-w-full rounded-2xl object-contain shadow-2xl'
              }
            />
          </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* Message Delivery & Seen Info Dialog */}
      <AnimatePresence>
        {liveMessageInfo && (
          <motion.div
            key="message-info-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setMessageInfoTarget(null)}
            className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 14 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm glass-panel border border-slate-200/80 dark:border-white/[0.08] rounded-t-3xl sm:rounded-3xl p-5 pt-3 sm:pt-5 shadow-2xl space-y-4 mobile-sheet-safe"
            >
              <div className="sm:hidden flex justify-center pb-0.5">
                <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
              </div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] text-[var(--looply-accent-text)] flex items-center justify-center shrink-0">
                    <Info className="w-4 h-4" />
                  </div>
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {t(lang, 'msgInfoTitle')}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setMessageInfoTarget(null)}
                  aria-label="Close"
                  className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl text-slate-400 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#181e2c]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 rounded-2xl bg-[var(--looply-bubble-bg)] text-[var(--looply-bubble-fg)] font-medium text-xs leading-relaxed break-words max-h-28 overflow-y-auto shadow-sm">
                {liveMessageInfo.text || liveMessageInfo.attachmentName || 'Attachment'}
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-xl bg-slate-800 dark:bg-[#181e2c] flex items-center justify-center shrink-0">
                      <Send className="w-3.5 h-3.5 -rotate-12 text-white dark:text-slate-100" strokeWidth={2.2} />
                    </span>
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {t(lang, 'msgSentLabel')}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 text-right">
                    {formatFullDateTime(liveMessageInfo.createdAt, lang) || formatTime(liveMessageInfo.createdAt, true)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-xl bg-amber-500/15 flex items-center justify-center shrink-0">
                      <Send className="w-3.5 h-3.5 -rotate-12 text-amber-500" strokeWidth={2.2} />
                    </span>
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {t(lang, 'msgDeliveredLabel')}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 text-right">
                    {formatFullDateTime(liveMessageInfo.deliveredAt || liveMessageInfo.readAt, lang) ||
                      t(lang, 'msgStatusPending')}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-xl bg-emerald-500/15 flex items-center justify-center shrink-0">
                      <Send className="w-3.5 h-3.5 -rotate-12 text-emerald-500 dark:text-emerald-400" strokeWidth={2.2} />
                    </span>
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {t(lang, 'msgSeenLabel')}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 text-right">
                    {formatFullDateTime(liveMessageInfo.readAt, lang) ||
                      (liveMessageInfo.deliveredAt ? t(lang, 'msgNotSeenYet') : '—')}
                  </span>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Offline Peer Gmail Alert Confirmation Dialog */}
      <AnimatePresence>
        {offlineEmailPrompt && (
          <motion.div
            key="offline-gmail-prompt"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => !offlineEmailPrompt.sending && setOfflineEmailPrompt(null)}
            className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 14 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm glass-panel border border-slate-200/80 dark:border-white/[0.08] rounded-t-3xl sm:rounded-3xl p-5 pt-3 sm:pt-5 shadow-2xl space-y-4 mobile-sheet-safe"
            >
              <div className="sm:hidden flex justify-center pb-0.5">
                <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
              </div>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] text-[var(--looply-accent-text)] flex items-center justify-center shrink-0">
                    <Mail className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {offlineEmailPrompt.peerName} {t(lang, 'offlinePromptTitle')}
                    </h3>
                    <p className="text-[11px] text-rose-500 dark:text-rose-400 font-medium truncate">
                      {offlineEmailPrompt.presenceText}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={offlineEmailPrompt.sending}
                  onClick={() => setOfflineEmailPrompt(null)}
                  aria-label="Close"
                  className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl text-slate-400 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#181e2c]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {t(lang, 'offlinePromptDesc')}
              </p>

              <div className="space-y-1.5">
                {!offlineEmailPrompt.editingEmail &&
                /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(offlineEmailPrompt.toEmail.trim()) ? (
                  <div className="px-3.5 py-2.5 rounded-2xl bg-emerald-50/85 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/40 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        {t(lang, 'sendingToGmailLabel')}
                      </div>
                      <div className="text-xs font-mono-tabular font-bold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                        {maskEmail(offlineEmailPrompt.toEmail.trim().toLowerCase())}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={offlineEmailPrompt.sending}
                      onClick={() =>
                        setOfflineEmailPrompt((prev) =>
                          prev ? { ...prev, toEmail: '', editingEmail: true } : prev
                        )
                      }
                      className="text-[11px] font-semibold text-[var(--looply-accent-text)] hover:underline shrink-0"
                    >
                      {t(lang, 'editEmailBtn')}
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        {t(lang, 'sendingToGmailLabel')}
                      </label>
                      {(
                        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(offlineEmailPrompt.toEmail.trim()) ||
                        Boolean(
                          peerEmailsByChat[offlineEmailPrompt.chatId] ||
                            pendingEmailsByChat[offlineEmailPrompt.chatId]
                        )
                      ) && (
                        <button
                          type="button"
                          onClick={() =>
                            setOfflineEmailPrompt((prev) => {
                              if (!prev) return prev;
                              const trimmed = prev.toEmail.trim().toLowerCase();
                              const fallbackSaved =
                                peerEmailsByChat[prev.chatId] ||
                                pendingEmailsByChat[prev.chatId] ||
                                '';
                              return {
                                ...prev,
                                toEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)
                                  ? trimmed
                                  : fallbackSaved,
                                editingEmail: false,
                              };
                            })
                          }
                          className="text-[11px] font-semibold text-[var(--looply-accent-text)] hover:underline"
                        >
                          {/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(offlineEmailPrompt.toEmail.trim())
                            ? t(lang, 'done')
                            : t(lang, 'cancel')}
                        </button>
                      )}
                    </div>
                    <input
                      type="email"
                      value={offlineEmailPrompt.toEmail}
                      onChange={(e) =>
                        setOfflineEmailPrompt((prev) =>
                          prev ? { ...prev, toEmail: e.target.value, error: '' } : prev
                        )
                      }
                      placeholder={t(lang, 'recipientGmailPlaceholder')}
                      className="w-full min-h-[42px] px-3 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]"
                    />
                  </>
                )}
              </div>

              {officialMailerReady === true && !offlineEmailPrompt.error && (
                <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  ✓ {t(lang, 'officialMailerReadyNote')}
                </p>
              )}

              {offlineEmailPrompt.error && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium leading-snug">
                  {offlineEmailPrompt.error}
                </p>
              )}

              {(offlineEmailPrompt.error || officialMailerReady !== true) &&
                /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(offlineEmailPrompt.toEmail.trim()) && (
                  <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-2 gap-2">
                    <a
                      href={buildMobileMailtoUrl({
                        to: offlineEmailPrompt.toEmail.trim().toLowerCase(),
                        senderName: publicProfile.displayName,
                        messagePreview: offlineEmailPrompt.messagePreview,
                        appUrl: `${getPublicAppOrigin()}/?chat=${encodeURIComponent(offlineEmailPrompt.chatId)}`,
                        isBangla: lang === 'bn',
                      })}
                      onClick={() => {
                        const cleanTo = offlineEmailPrompt.toEmail.trim().toLowerCase();
                        setPeerEmailsByChat((prev) => ({
                          ...prev,
                          [offlineEmailPrompt.chatId]: cleanTo,
                        }));
                        setOfflineEmailPrompt(null);
                      }}
                      className="w-full min-h-[42px] px-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors touch-manipulation"
                    >
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{t(lang, 'openMobileGmailAppBtn')}</span>
                    </a>
                    <a
                      href={buildGmailWebComposeUrl({
                        to: offlineEmailPrompt.toEmail.trim().toLowerCase(),
                        senderName: publicProfile.displayName,
                        messagePreview: offlineEmailPrompt.messagePreview,
                        appUrl: `${getPublicAppOrigin()}/?chat=${encodeURIComponent(offlineEmailPrompt.chatId)}`,
                        isBangla: lang === 'bn',
                      })}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        const cleanTo = offlineEmailPrompt.toEmail.trim().toLowerCase();
                        setPeerEmailsByChat((prev) => ({
                          ...prev,
                          [offlineEmailPrompt.chatId]: cleanTo,
                        }));
                        setOfflineEmailPrompt(null);
                      }}
                      className="w-full min-h-[42px] px-3 rounded-2xl border border-[var(--looply-accent-border)] bg-[var(--looply-accent-soft)] hover:opacity-90 text-[var(--looply-accent-text)] text-xs font-semibold flex items-center justify-center gap-1.5 transition-opacity touch-manipulation"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{t(lang, 'gmailWebFallbackBtn')}</span>
                    </a>
                  </div>
                )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={offlineEmailPrompt.sending}
                  onClick={() => setOfflineEmailPrompt(null)}
                  className="min-h-[42px] px-3.5 rounded-2xl border border-slate-200/80 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#181e2c]"
                >
                  {t(lang, 'dontAskOfflineChat')}
                </button>
                <button
                  type="button"
                  disabled={
                    offlineEmailPrompt.sending ||
                    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(offlineEmailPrompt.toEmail.trim())
                  }
                  onClick={async () => {
                    if (!offlineEmailPrompt) return;
                    const cleanTo = offlineEmailPrompt.toEmail.trim().toLowerCase();
                    setOfflineEmailPrompt((prev) => (prev ? { ...prev, sending: true, error: '' } : prev));
                    try {
                      setPeerEmailsByChat((prev) => ({
                        ...prev,
                        [offlineEmailPrompt.chatId]: cleanTo,
                      }));
                      const mailRes = await sendGmailAlertEmail({
                        to: cleanTo,
                        senderName: publicProfile.displayName,
                        senderEmail: privateInfo.email,
                        messagePreview: offlineEmailPrompt.messagePreview,
                        appUrl: `${getPublicAppOrigin()}/?chat=${encodeURIComponent(offlineEmailPrompt.chatId)}`,
                        isBangla: lang === 'bn',
                      });
                      setOfflineEmailPrompt(null);
                      if (mailRes.mode === 'mailto' && mailRes.mailtoUrl) {
                        setGmailToast(`${t(lang, 'gmailAlertOpenedMobile')} (${maskEmail(cleanTo)})`);
                        window.setTimeout(() => setGmailToast(''), 4000);
                        window.location.href = mailRes.mailtoUrl;
                      } else {
                        setGmailToast(`${t(lang, 'gmailAlertSent')} (${maskEmail(cleanTo)})`);
                        window.setTimeout(() => setGmailToast(''), 4000);
                      }
                    } catch (err) {
                      setOfflineEmailPrompt((prev) =>
                        prev
                          ? {
                              ...prev,
                              sending: false,
                              error: err instanceof Error ? err.message : 'Unable to send Gmail alert.',
                            }
                          : prev
                      );
                    }
                  }}
                  className="flex-1 min-h-[42px] px-4 rounded-2xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-45 text-[var(--looply-accent-fg)] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                >
                  {offlineEmailPrompt.sending ? (
                    <LoopLyDotsWave size="sm" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {offlineEmailPrompt.sending
                      ? t(lang, 'sendingGmailAlert')
                      : t(lang, 'sendGmailAlertBtn')}
                  </span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Gmail Sent Success Toast */}
      <AnimatePresence>
        {gmailToast && (
          <motion.div
            key="gmail-sent-toast"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold shadow-lg flex items-center gap-2 whitespace-nowrap"
          >
            <Check className="w-4 h-4 shrink-0" />
            <span>{gmailToast}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Background Push Delivered Toast */}
      <AnimatePresence>
        {pushToast && !gmailToast && (
          <motion.div
            key="push-delivered-toast"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-xl bg-slate-900/95 dark:bg-emerald-700 text-white text-xs font-semibold shadow-lg flex items-center gap-2 whitespace-nowrap border border-white/10"
          >
            <BellRing className="w-3.5 h-3.5 shrink-0 text-emerald-300" />
            <span>{pushToast}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Active 1-on-1 Voice / Video Call Overlay */}
      {activeCall && publicProfile && (
        <CallOverlay
          key={activeCall.callId}
          lang={lang}
          currentUser={publicProfile}
          activeCall={activeCall}
          onClose={() => {
            const closedCall = activeCall;
            dismissedCallIdsRef.current.add(closedCall.callId);
            if (closedCall.chatId) {
              setActiveChatId(closedCall.chatId);
              setWorkspaceView('chat');
            }
            setActiveCall(null);
          }}
        />
      )}

      {/* Long-Press Profile / Chat Quick Actions Sheet (Pin, Delete, Block) */}
      <AnimatePresence>
        {chatLongPressMenu && (() => {
          const targetChat = chatLongPressMenu.chat;
          const targetPeerUid = chatLongPressMenu.peerUid;
          const isTargetPinned = targetChat ? pinnedOrderMap.has(targetChat.id) : false;
          const isTargetBlocked = Boolean(
            targetPeerUid && privateInfo.blockedUids?.includes(targetPeerUid)
          );
          return (
            <motion.div
              key="chat-long-press-menu"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
              onClick={() => !chatLongPressMenu.busy && setChatLongPressMenu(null)}
              className="fixed inset-0 z-[72] bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
            >
              <motion.div
                initial={{ opacity: 0, y: 20, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 16, scale: 0.96 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm glass-panel border border-slate-200/80 dark:border-white/[0.08] rounded-t-3xl sm:rounded-3xl p-4 pt-3 sm:p-5 shadow-2xl space-y-3 mobile-sheet-safe"
              >
                <div className="sm:hidden flex justify-center pb-0.5">
                  <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
                </div>

                <div className="flex items-center justify-between gap-3 pb-2 border-b border-slate-200/75 dark:border-white/[0.08]">
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar
                      name={chatLongPressMenu.displayName}
                      photoUrl={chatLongPressMenu.photoUrl}
                      size="md"
                      ringColorClass="ring-white dark:ring-[#141924]"
                    />
                    <div className="min-w-0">
                      <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                        {chatLongPressMenu.displayName}
                      </h3>
                      {chatLongPressMenu.subtitle && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {chatLongPressMenu.subtitle}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={chatLongPressMenu.busy}
                    onClick={() => setChatLongPressMenu(null)}
                    aria-label={t(lang, 'cancel')}
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-[#181e2c]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  {targetChat && (
                    <button
                      type="button"
                      disabled={chatLongPressMenu.busy}
                      onClick={() => {
                        handleTogglePinChat(targetChat.id);
                        setChatLongPressMenu(null);
                      }}
                      className="w-full min-h-[46px] px-3.5 rounded-2xl bg-slate-50/90 dark:bg-[#141924] hover:bg-slate-100 dark:hover:bg-[#181e2c] border border-slate-200/75 dark:border-white/[0.08] flex items-center gap-3 text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors"
                    >
                      <span
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                          isTargetPinned
                            ? 'bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)]'
                            : 'bg-slate-200/70 dark:bg-white/[0.08] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Pin className={`w-4 h-4 ${isTargetPinned ? 'rotate-45 fill-current' : ''}`} />
                      </span>
                      <span className="truncate">
                        {isTargetPinned ? t(lang, 'unpinChat') : t(lang, 'pinChat')}
                      </span>
                    </button>
                  )}

                  {targetPeerUid && (
                    <button
                      type="button"
                      disabled={chatLongPressMenu.busy}
                      onClick={async () => {
                        setChatLongPressMenu((prev) => (prev ? { ...prev, busy: true } : prev));
                        try {
                          await handleToggleBlockUid(targetPeerUid);
                        } finally {
                          setChatLongPressMenu(null);
                        }
                      }}
                      className={`w-full min-h-[46px] px-3.5 rounded-2xl border flex items-center gap-3 text-sm font-semibold transition-colors ${
                        isTargetBlocked
                          ? 'bg-amber-50/90 dark:bg-amber-950/30 hover:bg-amber-100/80 dark:hover:bg-amber-950/45 border-amber-200/80 dark:border-amber-800/40 text-amber-800 dark:text-amber-300'
                          : 'bg-slate-50/90 dark:bg-[#141924] hover:bg-slate-100 dark:hover:bg-[#181e2c] border-slate-200/75 dark:border-white/[0.08] text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      <span
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                          isTargetBlocked
                            ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400'
                            : 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        <Ban className="w-4 h-4" />
                      </span>
                      <span className="truncate">
                        {isTargetBlocked ? t(lang, 'unblockUserBtn') : t(lang, 'blockUserBtn')}
                      </span>
                    </button>
                  )}

                  {targetChat && (
                    <button
                      type="button"
                      disabled={chatLongPressMenu.busy}
                      onClick={async () => {
                        if (!chatLongPressMenu.confirmDelete) {
                          setChatLongPressMenu((prev) =>
                            prev ? { ...prev, confirmDelete: true } : prev
                          );
                          return;
                        }
                        setChatLongPressMenu((prev) => (prev ? { ...prev, busy: true } : prev));
                        try {
                          await handleDeleteChat(targetChat);
                          setChatLongPressMenu(null);
                        } catch {
                          setChatLongPressMenu((prev) =>
                            prev ? { ...prev, busy: false, confirmDelete: false } : prev
                          );
                        }
                      }}
                      className={`w-full min-h-[46px] px-3.5 rounded-2xl border flex items-center gap-3 text-sm font-semibold transition-colors ${
                        chatLongPressMenu.confirmDelete
                          ? 'bg-rose-600 hover:bg-rose-700 border-rose-600 text-white'
                          : 'bg-rose-50/85 dark:bg-rose-950/25 hover:bg-rose-100/80 dark:hover:bg-rose-950/40 border-rose-200/80 dark:border-rose-900/40 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      <span
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                          chatLongPressMenu.confirmDelete
                            ? 'bg-white/20 text-white'
                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </span>
                      <span className="truncate">
                        {chatLongPressMenu.busy
                          ? t(lang, 'deletingChat')
                          : chatLongPressMenu.confirmDelete
                          ? t(lang, 'confirmDeleteChat')
                          : t(lang, 'deleteChat')}
                      </span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={chatLongPressMenu.busy}
                  onClick={() => setChatLongPressMenu(null)}
                  className="w-full min-h-[42px] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#181e2c] transition-colors"
                >
                  {t(lang, 'cancel')}
                </button>
              </motion.div>
            </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* Mandatory 18+ Age Verification Blocking Gate (Post-Auth) */}
      {firebaseUser &&
        publicProfile &&
        privateInfo &&
        privateInfo.ageVerified18Plus !== true &&
        !appLocked && (
          <div className="fixed inset-0 z-[70] bg-black/75 dark:bg-[#080a0f]/92 backdrop-blur-2xl flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-md glass-panel border border-slate-200/80 dark:border-white/[0.08] rounded-3xl p-6 sm:p-7 shadow-2xl space-y-5"
            >
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] text-[var(--looply-accent-text)] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                    {t(lang, 'ageGateTitle')}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {publicProfile.displayName}
                  </p>
                </div>
              </div>

              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {t(lang, 'ageGateDesc')}
              </p>

              <div
                onClick={() => {
                  setAgeModalConfirmed((v) => !v);
                  setAgeModalError('');
                }}
                className={`p-3.5 rounded-2xl border transition-colors flex items-center gap-3 cursor-pointer ${
                  ageModalConfirmed
                    ? 'bg-[var(--looply-accent-soft)] border-[var(--looply-accent-border)]'
                    : 'bg-slate-50/90 dark:bg-[#141924] border-slate-200/80 dark:border-white/[0.08] hover:border-[var(--looply-accent-border)]'
                }`}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={ageModalConfirmed}
                  aria-label={t(lang, 'age18CheckboxLabel')}
                  onClick={(e) => {
                    e.stopPropagation();
                    setAgeModalConfirmed((v) => !v);
                    setAgeModalError('');
                  }}
                  className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                    ageModalConfirmed
                      ? 'bg-[var(--looply-accent)] border-[var(--looply-accent)] text-[var(--looply-accent-fg)]'
                      : 'bg-white dark:bg-[#080a0f] border-slate-300 dark:border-white/20 text-transparent'
                  }`}
                >
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </button>
                <span className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 leading-snug">
                  {t(lang, 'age18CheckboxLabel')}
                </span>
              </div>

              {ageModalError && (
                <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-xs font-medium text-rose-600 dark:text-rose-400">
                  {ageModalError}
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={savingAge}
                  className="min-h-[44px] px-4 rounded-2xl border border-slate-200/80 dark:border-white/[0.08] text-xs font-semibold text-slate-700 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-[#181e2c] transition-colors"
                >
                  {t(lang, 'signOut')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmAgeModal()}
                  disabled={savingAge || !ageModalConfirmed}
                  className="flex-1 min-h-[44px] px-4 rounded-2xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-45 text-[var(--looply-accent-fg)] text-xs font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                  {savingAge ? (
                    <LoopLyDotsWave size="sm" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  <span>{t(lang, 'ageVerifyConfirmBtn')}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}

      {/* 4-Digit App PIN Lock Screen */}
      {appLocked && isAppLockEnabled(publicProfile.uid) && (
        <AppLockScreen
          uid={publicProfile.uid}
          displayName={publicProfile.displayName}
          lang={lang}
          onUnlocked={() => setAppLocked(false)}
          onSignOut={handleSignOut}
        />
      )}
    </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      {appBody}
      <AnimatePresence>
        {pendingAppUpdate?.updateAvailable && !versionSyncOpen && (
          <motion.div
            key="app-update-reminder"
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.97 }}
            transition={{ duration: 0.18 }}
            className="fixed bottom-4 left-3 right-3 sm:left-auto sm:right-5 sm:bottom-5 sm:w-[370px] z-[85]"
          >
            <div className="rounded-2xl glass-panel border border-[var(--looply-accent-border)] bg-white/95 dark:bg-[#111622]/95 shadow-2xl p-3.5 sm:p-4 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <span className="w-10 h-10 rounded-xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] text-[var(--looply-accent-text)] flex items-center justify-center shrink-0">
                  <RefreshCw className="w-4.5 h-4.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h4 className="font-display text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                      {t(lang, 'updateReminderTitle')}
                    </h4>
                    {pendingAppUpdate.latestVersion && (
                      <span className="px-1.5 py-0.5 rounded-md bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)] text-[10px] font-mono font-bold">
                        v{pendingAppUpdate.latestVersion.slice(0, 6)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                    {pendingAppUpdate.releaseNote || t(lang, 'updateReminderBody')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    dismissUpdateReminderForVersion(pendingAppUpdate.latestVersion);
                    setPendingAppUpdate(null);
                  }}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] shrink-0"
                  aria-label={t(lang, 'updateLaterBtn')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    dismissUpdateReminderForVersion(pendingAppUpdate.latestVersion);
                    setPendingAppUpdate(null);
                  }}
                  className="min-h-[38px] px-3 rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-white dark:bg-[#141924] hover:bg-slate-50 dark:hover:bg-[#181e2c] text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  {t(lang, 'updateLaterBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => void startInAppVersionSync(true)}
                  className="flex-1 min-h-[38px] px-3 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{t(lang, 'updateNowBtn')}</span>
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {versionSyncOpen && (
          <VersionSyncOverlay
            key="version-sync-overlay"
            open={versionSyncOpen}
            lang={lang}
            progress={versionSyncProgress}
            onRetry={() => void startInAppVersionSync(false)}
            onForceRefresh={() => void startInAppVersionSync(true)}
            onClose={() => setVersionSyncOpen(false)}
          />
        )}
      </AnimatePresence>
      <LegalPolicyModal
        isOpen={legalModalState.open}
        initialTab={legalModalState.tab}
        lang={lang}
        isAuthenticated={Boolean(firebaseUser && publicProfile)}
        acceptedVersion={privateInfo?.acceptedPolicyVersion}
        onAcceptPolicy={publicProfile ? handleAcceptPolicy : undefined}
        onClose={() => setLegalModalState((prev) => ({ ...prev, open: false }))}
      />
      <SandDissolveOverlay ref={sandDissolveRef} />
      <LaunchSplash
        visible={showLaunchSplash}
        onDismiss={() => setSplashDismissed(true)}
      />
    </MotionConfig>
  );
}
