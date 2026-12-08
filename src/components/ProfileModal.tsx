import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Ban,
  Bell,
  BellRing,
  Camera,
  Check,
  CheckCheck,
  ChevronRight,
  Clock,
  Copy,
  CornerDownLeft,
  Crop,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  Globe,
  HardDrive,
  ImagePlus,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Maximize2,
  MessageSquare,
  Mic,
  Moon,
  Package,
  Palette,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  RefreshCw,
  Scale,
  Search,
  Send,
  Settings,
  Share2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Trash2,
  Upload,
  User,
  UserPlus,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ACCENT_PRESETS,
  AccentPresetId,
  AccentThemeConfig,
  DEFAULT_ACCENT_THEME,
} from '../lib/accentTheme';
import {
  CHAT_WALLPAPER_PRESETS,
  ChatWallpaperConfig,
  DEFAULT_CHAT_WALLPAPER,
  prepareWallpaperImage,
  saveWallpaperImageDataUrl,
  WallpaperDimStrength,
} from '../lib/chatWallpaper';
import {
  AppLockConfig,
  AutoLockDelayMinutes,
  disableAppLockPin,
  enableAppLockPin,
  getAppLockConfig,
  updateAppLockDelay,
} from '../lib/appLock';
import { prepareProfileAvatar } from '../lib/attachments';
import {
  extractSessionTiming,
  formatCallDateLabel,
  formatCallDurationClock,
  formatCallTimeRange,
} from '../lib/callLog';
import { formatFriendlyError, updateUserSettings } from '../lib/chatService';
import { buildIsolatedTabUrl } from '../lib/firebase';
import { t } from '../lib/i18n';
import { getPublicAppOrigin } from '../lib/shareLink';
import { getLoopLyBridge, getNativeOtaInfo, isNativeApkRuntime } from '../lib/wifiLan';
import {
  AppLanguage,
  AppTheme,
  CallMode,
  CallSession,
  CURRENT_POLICY_VERSION,
  OnlineVisibility,
  UserPrivateInfo,
  UserPublicProfile,
  WORLD_LANGUAGES,
} from '../types/chat';
import { usePWAInstall } from '../hooks/usePWA';
import {
  AppUpdateInfo,
  fetchAppVersionAdminStatus,
  getRunningAppVersion,
  getSavedAppVersion,
  performInAppVersionSync,
  sendOldVersionUpdateReminder,
  VersionSyncProgress,
} from '../lib/versionSync';
import { AvatarCropModal } from './AvatarCropModal';
import { CameraCaptureModal } from './CameraCaptureModal';
import { PolicyTab } from './LegalPolicyModal';
import { PWAInstallButton } from './PWAInstallButton';
import { UserAvatar } from './UserAvatar';
import { VersionSyncOverlay } from './VersionSyncOverlay';

interface Props {
  isOpen: boolean;
  initialTab?: 'profile' | 'settings' | 'account';
  lang: AppLanguage;
  themeMode: AppTheme;
  accentTheme?: AccentThemeConfig;
  chatWallpaper?: ChatWallpaperConfig;
  soundOn: boolean;
  notifPermission: NotificationPermission | 'unsupported';
  pushRegistered?: boolean;
  isAppInstalled?: boolean;
  enterToSend: boolean;
  publicProfile: UserPublicProfile;
  privateInfo: UserPrivateInfo;
  peerProfiles: Record<string, UserPublicProfile>;
  callHistory?: CallSession[];
  onClose: () => void;
  onOpenChatFromCall?: (chatId: string) => void;
  onStartCallFromHistory?: (chatId: string, mode: CallMode) => void;
  onUpdated: (updates: {
    displayName: string;
    bio: string;
    photoUrl: string;
    language: AppLanguage;
    showGmail: boolean;
    onlineVisibility: OnlineVisibility;
    showOnlineStatus: boolean;
    searchable: boolean;
    readReceiptsEnabled: boolean;
  }) => void;
  onChangeTheme: (mode: AppTheme) => void;
  onChangeAccentTheme?: (next: AccentThemeConfig) => void;
  onChangeChatWallpaper?: (next: ChatWallpaperConfig) => void;
  onChangeLanguage?: (lang: AppLanguage) => void;
  onToggleSound: () => void;
  onRequestBgNotifications: () => void;
  onRepairPushSync?: () => Promise<void> | void;
  onTestClosedAppPush?: () => Promise<void> | void;
  onToggleEnterToSend: (val: boolean) => void;
  onUnblockUser: (targetUid: string) => Promise<void>;
  onOpenLegalModal: (tab: PolicyTab) => void;
  onOpenInviteModal?: () => void;
  onPreviewPhoto?: (url: string, name: string) => void;
  onExportData: () => void;
  onLockAppNow: () => void;
  onAppLockChanged: () => void;
  isTabIsolated?: boolean;
  firebaseUser?: FirebaseUser | null;
  pendingAppUpdate?: AppUpdateInfo | null;
  onSwitchAccount?: () => void;
  onSignOut: () => void;
  onDeleteAccount: () => Promise<void>;
}

const BIO_PRESETS_EN = [
  'Available on LoopLy',
  'Busy right now',
  'At work',
  'In a meeting',
  'Let’s chat!',
];

const BIO_PRESETS_BN = [
  'LoopLy-এ আছি',
  'এখন ব্যস্ত আছি',
  'কাজে আছি',
  'মিটিংয়ে আছি',
  'চলুন কথা বলি!',
];

interface AnimatedSwitchProps {
  checked: boolean;
  onToggle: () => void;
  label: string;
}

const PRESET_SWATCH_CLASSES: Record<AccentPresetId, string> = {
  'classic-blue': 'bg-[#2563eb]',
  'afterglow-lime': 'bg-[#d2f885]',
  emerald: 'bg-[#10b981]',
  violet: 'bg-[#7c3aed]',
  rose: 'bg-[#e11d48]',
  amber: 'bg-[#f59e0b]',
  cyan: 'bg-[#06b6d4]',
  indigo: 'bg-[#6366f1]',
};

const AnimatedSwitch: React.FC<AnimatedSwitchProps> = ({ checked, onToggle, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={onToggle}
    className={`relative w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
      checked ? 'bg-[var(--looply-accent)]' : 'bg-slate-300 dark:bg-[#1e2638]'
    }`}
  >
    <motion.span
      layout
      transition={{ type: 'spring', stiffness: 500, damping: 32 }}
      className={`block w-5 h-5 rounded-full shadow-sm ${
        checked ? 'ml-auto bg-[var(--looply-accent-fg)]' : 'mr-auto bg-white dark:bg-slate-400'
      }`}
    />
  </button>
);

export const ProfileModal: React.FC<Props> = ({
  isOpen,
  initialTab = 'profile',
  lang,
  themeMode,
  accentTheme = DEFAULT_ACCENT_THEME,
  chatWallpaper = DEFAULT_CHAT_WALLPAPER,
  soundOn,
  notifPermission,
  pushRegistered = false,
  isAppInstalled: isAppInstalledProp,
  enterToSend,
  publicProfile,
  privateInfo,
  peerProfiles,
  callHistory = [],
  onClose,
  onOpenChatFromCall,
  onStartCallFromHistory,
  onUpdated,
  onChangeTheme,
  onChangeAccentTheme,
  onChangeChatWallpaper,
  onChangeLanguage,
  onToggleSound,
  onRequestBgNotifications,
  onRepairPushSync,
  onTestClosedAppPush,
  onToggleEnterToSend,
  onUnblockUser,
  onOpenLegalModal,
  onOpenInviteModal,
  onPreviewPhoto,
  onExportData,
  onLockAppNow,
  onAppLockChanged,
  isTabIsolated = false,
  firebaseUser = null,
  pendingAppUpdate = null,
  onSwitchAccount,
  onSignOut,
  onDeleteAccount,
}) => {
  const [activeTab, setActiveTab] = useState<'profile' | 'settings' | 'account'>(initialTab);
  const [settingsSection, setSettingsSection] = useState<
    'menu' | 'theme' | 'privacy' | 'install' | 'notifications' | 'calls'
  >('menu');
  const [displayName, setDisplayName] = useState(publicProfile.displayName);
  const [bio, setBio] = useState(
    publicProfile.bio && publicProfile.bio !== 'Available on KothaLink'
      ? publicProfile.bio
      : 'Available on LoopLy'
  );
  const [photoUrl, setPhotoUrl] = useState(publicProfile.photoUrl || '');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [avatarCameraOpen, setAvatarCameraOpen] = useState(false);
  const [pendingCropBlob, setPendingCropBlob] = useState<Blob | null>(null);
  const avatarFileInputRef = useRef<HTMLInputElement>(null);
  const wallpaperFileInputRef = useRef<HTMLInputElement>(null);
  const [wallpaperBusy, setWallpaperBusy] = useState(false);
  const [wallpaperError, setWallpaperError] = useState('');

  const [selectedLang, setSelectedLang] = useState<AppLanguage>(lang);
  const [worldLangOpen, setWorldLangOpen] = useState(false);
  const [langSearch, setLangSearch] = useState('');

  const [showGmail, setShowGmail] = useState<boolean>(publicProfile.showGmail !== false);
  const [onlineVisibility, setOnlineVisibility] = useState<OnlineVisibility>(() => {
    if (
      publicProfile.onlineVisibility === 'everyone' ||
      publicProfile.onlineVisibility === 'contacts' ||
      publicProfile.onlineVisibility === 'nobody'
    ) {
      return publicProfile.onlineVisibility;
    }
    return publicProfile.showOnlineStatus === false ? 'nobody' : 'everyone';
  });
  const [searchable, setSearchable] = useState<boolean>(publicProfile.searchable !== false);
  const [readReceiptsEnabled, setReadReceiptsEnabled] = useState<boolean>(
    privateInfo.readReceiptsEnabled !== false
  );

  // Permissions & Storage state
  const [cameraPerm, setCameraPerm] = useState<'granted' | 'denied' | 'prompt' | 'unknown'>('unknown');
  const [micPerm, setMicPerm] = useState<'granted' | 'denied' | 'prompt' | 'unknown'>('unknown');
  const [storageInfo, setStorageInfo] = useState<{
    usedMb: string;
    quotaMb: string;
    persisted: boolean | null;
  }>({ usedMb: '0.0', quotaMb: '—', persisted: null });
  const [cacheNotice, setCacheNotice] = useState('');
  const [copiedInviteLink, setCopiedInviteLink] = useState(false);
  const [copiedPrivacyUrl, setCopiedPrivacyUrl] = useState(false);

  const [appLockConfig, setAppLockConfig] = useState<AppLockConfig | null>(() =>
    getAppLockConfig(publicProfile.uid)
  );
  const [showPinEditor, setShowPinEditor] = useState(false);
  const [pinDraft, setPinDraft] = useState('');
  const [pinSaving, setPinSaving] = useState(false);
  const [pinError, setPinError] = useState('');
  const [autoLockMinutes, setAutoLockMinutes] = useState<AutoLockDelayMinutes>(
    () => getAppLockConfig(publicProfile.uid)?.autoLockMinutes ?? 1
  );
  const [unblockingUid, setUnblockingUid] = useState<string | null>(null);
  const [callHistoryFilter, setCallHistoryFilter] = useState<'all' | 'connected' | 'missed'>('all');
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [error, setError] = useState('');

  const isApkEnv = isNativeApkRuntime();
  const { isInstalled: pwaInstalled } = usePWAInstall();
  const isInstalledApp = Boolean(isAppInstalledProp || pwaInstalled || isApkEnv);

  useEffect(() => {
    if (isInstalledApp && settingsSection === 'install') {
      setSettingsSection('menu');
    }
  }, [isInstalledApp, settingsSection]);
  const [otaUrl, setOtaUrl] = useState(() => {
    const info = getNativeOtaInfo();
    return info?.syncUrl || getPublicAppOrigin();
  });
  const [otaLiveMode, setOtaLiveMode] = useState(() => Boolean(getNativeOtaInfo()?.liveMode));
  const [otaVersion, setOtaVersion] = useState(() => getNativeOtaInfo()?.version || '');
  const [otaSyncBusy, setOtaSyncBusy] = useState(false);
  const [otaStatusMsg, setOtaStatusMsg] = useState('');
  const [versionSyncOpen, setVersionSyncOpen] = useState(false);
  const [versionSyncProgress, setVersionSyncProgress] = useState<VersionSyncProgress>({
    phase: 'checking',
    percent: 18,
  });
  const [savedAppVersion, setSavedAppVersion] = useState(
    () => getRunningAppVersion() || getSavedAppVersion()
  );
  const [adminStatus, setAdminStatus] = useState<{
    isAdmin: boolean;
    currentVersion: string;
    releaseNote: string;
    totalDeviceCount?: number;
    oldDeviceCount?: number;
  } | null>(null);
  const [reminderNoteDraft, setReminderNoteDraft] = useState('');
  const [sendingReminder, setSendingReminder] = useState(false);
  const [reminderFeedback, setReminderFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const handleStartNewVersionSync = useCallback(async (forceRefresh = false) => {
    setVersionSyncOpen(true);
    setVersionSyncProgress({ phase: 'checking', percent: 18 });
    await performInAppVersionSync((p) => {
      setVersionSyncProgress(p);
    }, forceRefresh);
    setSavedAppVersion(getRunningAppVersion() || getSavedAppVersion());
  }, []);

  useEffect(() => {
    if (!isOpen || activeTab !== 'settings' || !firebaseUser) return;
    let cancelled = false;
    void fetchAppVersionAdminStatus(firebaseUser).then((status) => {
      if (cancelled) return;
      setAdminStatus(status);
      if (status?.releaseNote) {
        setReminderNoteDraft((prev) => prev || status.releaseNote);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab, firebaseUser]);

  const handleSendOldVersionReminder = useCallback(async () => {
    if (!firebaseUser || sendingReminder) return;
    setSendingReminder(true);
    setReminderFeedback(null);
    try {
      const res = await sendOldVersionUpdateReminder(firebaseUser, {
        releaseNote: reminderNoteDraft.trim(),
        forceResend: true,
      });
      if (!res.ok) {
        setReminderFeedback({
          type: 'err',
          text: res.error || 'Failed to send update reminder.',
        });
        return;
      }
      const reached = res.remindedPushCount + res.notifiedWsCount;
      setReminderFeedback({
        type: 'ok',
        text: `${t(lang, 'updateReminderSentSuccess')} (${reached}/${res.oldDeviceCount || reached})`,
      });
      const fresh = await fetchAppVersionAdminStatus(firebaseUser);
      if (fresh) setAdminStatus(fresh);
    } finally {
      setSendingReminder(false);
    }
  }, [firebaseUser, lang, reminderNoteDraft, sendingReminder]);

  useEffect(() => {
    if (!isOpen) return;
    const info = getNativeOtaInfo();
    if (info) {
      if (info.syncUrl) setOtaUrl(info.syncUrl);
      setOtaLiveMode(Boolean(info.liveMode));
      setOtaVersion(info.version || '');
    }
    const onOtaEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        status?: string;
        message?: string;
        version?: string;
        liveMode?: boolean;
      }>).detail;
      if (!detail) return;
      if (detail.version) setOtaVersion(detail.version);
      if (typeof detail.liveMode === 'boolean') setOtaLiveMode(detail.liveMode);
      if (detail.message) setOtaStatusMsg(detail.message);
      setOtaSyncBusy(detail.status === 'checking' || detail.status === 'downloading');
    };
    window.addEventListener('looply:ota-status', onOtaEvent);
    return () => window.removeEventListener('looply:ota-status', onOtaEvent);
  }, [isOpen]);

  const refreshDevicePermissionsAndStorage = useCallback(async () => {
    if (typeof navigator === 'undefined') return;
    if (navigator.permissions?.query) {
      for (const [name, setter] of [
        ['camera', setCameraPerm],
        ['microphone', setMicPerm],
      ] as const) {
        try {
          const status = await navigator.permissions.query({ name: name as PermissionName });
          setter(status.state);
        } catch {
          setter('prompt');
        }
      }
    } else {
      setCameraPerm('prompt');
      setMicPerm('prompt');
    }

    if (navigator.storage) {
      try {
        const est = await navigator.storage.estimate();
        const used = est.usage ? (est.usage / (1024 * 1024)).toFixed(1) : '0.0';
        const quota = est.quota ? `${Math.round(est.quota / (1024 * 1024))} MB` : '—';
        const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : null;
        setStorageInfo({ usedMb: used, quotaMb: quota, persisted });
      } catch {
        // Ignore estimate failures
      }
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setSettingsSection('menu');
      setDisplayName(publicProfile.displayName);
      setBio(
        publicProfile.bio && publicProfile.bio !== 'Available on KothaLink'
          ? publicProfile.bio
          : 'Available on LoopLy'
      );
      setPhotoUrl(publicProfile.photoUrl || '');
      setSelectedLang(lang);
      setShowGmail(publicProfile.showGmail !== false);
      setOnlineVisibility(
        publicProfile.onlineVisibility === 'everyone' ||
          publicProfile.onlineVisibility === 'contacts' ||
          publicProfile.onlineVisibility === 'nobody'
          ? publicProfile.onlineVisibility
          : publicProfile.showOnlineStatus === false
          ? 'nobody'
          : 'everyone'
      );
      setSearchable(publicProfile.searchable !== false);
      setReadReceiptsEnabled(privateInfo.readReceiptsEnabled !== false);
      const cfg = getAppLockConfig(publicProfile.uid);
      setAppLockConfig(cfg);
      setAutoLockMinutes(cfg?.autoLockMinutes ?? 1);
      setShowPinEditor(false);
      setPinDraft('');
      setPinError('');
      setError('');
      setCacheNotice('');
      setPendingCropBlob(null);
      setWorldLangOpen(false);
      setLangSearch('');
      void refreshDevicePermissionsAndStorage();
    }
  }, [
    isOpen,
    initialTab,
    publicProfile.uid,
    publicProfile.displayName,
    publicProfile.bio,
    publicProfile.photoUrl,
    publicProfile.showGmail,
    publicProfile.onlineVisibility,
    publicProfile.showOnlineStatus,
    publicProfile.searchable,
    privateInfo.readReceiptsEnabled,
    lang,
    refreshDevicePermissionsAndStorage,
  ]);

  if (!isOpen) return null;

  const bioPresets = selectedLang === 'bn' ? BIO_PRESETS_BN : BIO_PRESETS_EN;
  const blockedUids = privateInfo.blockedUids || [];
  const showOnlineStatusBool = onlineVisibility !== 'nobody';

  const persistProfileSettings = async (overrides?: {
    photoUrl?: string;
    language?: AppLanguage;
  }) => {
    const targetPhoto = overrides?.photoUrl !== undefined ? overrides.photoUrl : photoUrl;
    const targetLang = overrides?.language !== undefined ? overrides.language : selectedLang;
    const cleanBio = bio.trim() || 'Available on LoopLy';
    const cleanName = displayName.trim() || publicProfile.displayName;
    await updateUserSettings({
      uid: publicProfile.uid,
      email: privateInfo.email,
      displayName: cleanName,
      bio: cleanBio,
      photoUrl: targetPhoto,
      language: targetLang,
      showGmail,
      onlineVisibility,
      showOnlineStatus: showOnlineStatusBool,
      searchable,
      readReceiptsEnabled,
    });
    onUpdated({
      displayName: cleanName,
      bio: cleanBio,
      photoUrl: targetPhoto,
      language: targetLang,
      showGmail,
      onlineVisibility,
      showOnlineStatus: showOnlineStatusBool,
      searchable,
      readReceiptsEnabled,
    });
  };

  const handleAvatarFileOrCamera = async (blob: Blob) => {
    setError('');
    setPhotoBusy(true);
    try {
      const nextPhoto = await prepareProfileAvatar(blob);
      setPhotoUrl(nextPhoto);
      await persistProfileSettings({ photoUrl: nextPhoto });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update profile photo.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleRemovePhoto = async () => {
    setError('');
    setPhotoBusy(true);
    try {
      setPhotoUrl('');
      await persistProfileSettings({ photoUrl: '' });
    } catch (err) {
      setError(formatFriendlyError(err));
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleOpenCropCurrentPhoto = async () => {
    if (!photoUrl || photoBusy) return;
    setError('');
    try {
      const resp = await fetch(photoUrl);
      if (!resp.ok) throw new Error('Unable to load image for cropping.');
      const blob = await resp.blob();
      setPendingCropBlob(blob);
    } catch {
      setError(
        lang === 'bn'
          ? 'এই ছবিটি সরাসরি ক্রপ করা যায়নি — অনুগ্রহ করে গ্যালারি বা ক্যামেরা থেকে নতুন করে বাছুন।'
          : 'Could not open this remote image for cropping — please upload a photo from your device or camera.'
      );
    }
  };

  const handleSelectLanguage = (code: AppLanguage) => {
    setSelectedLang(code);
    onChangeLanguage?.(code);
    void persistProfileSettings({ language: code }).catch(() => {});
  };

  const handleRequestDevicePermission = async (kind: 'camera' | 'microphone') => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError(t(lang, 'mediaPermDenied'));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        kind === 'camera' ? { video: true, audio: false } : { audio: true, video: false }
      );
      stream.getTracks().forEach((tr) => tr.stop());
      if (kind === 'camera') setCameraPerm('granted');
      else setMicPerm('granted');
    } catch {
      if (kind === 'camera') setCameraPerm('denied');
      else setMicPerm('denied');
      setError(t(lang, 'mediaPermDenied'));
    }
  };

  const handleRequestStoragePersist = async () => {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return;
    try {
      const granted = await navigator.storage.persist();
      setStorageInfo((prev) => ({ ...prev, persisted: granted }));
    } catch {
      // Ignore
    }
  };

  const handleClearAppCache = async () => {
    try {
      if (typeof window !== 'undefined') {
        Object.keys(localStorage).forEach((k) => {
          if (k.startsWith('kl_search_idx_')) {
            localStorage.removeItem(k);
          }
        });
      }
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      setCacheNotice(t(lang, 'cacheClearedMsg'));
      void refreshDevicePermissionsAndStorage();
      window.setTimeout(() => setCacheNotice(''), 2500);
    } catch {
      // Ignore
    }
  };

  const handleCopyInviteLink = async () => {
    const url = getPublicAppOrigin();
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInviteLink(true);
      window.setTimeout(() => setCopiedInviteLink(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleShareInviteLink = async () => {
    const url = getPublicAppOrigin();
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'LoopLy',
          text: t(lang, 'tagline'),
          url,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopyInviteLink();
  };

  const handleSavePin = async () => {
    if (!/^\d{4}$/.test(pinDraft)) {
      setPinError(lang === 'bn' ? 'অবশ্যই ৪টি সংখ্যা (0-9) দিন।' : 'Please enter exactly 4 digits (0-9).');
      return;
    }
    setPinError('');
    setPinSaving(true);
    try {
      const next = await enableAppLockPin(publicProfile.uid, pinDraft, autoLockMinutes);
      setAppLockConfig(next);
      setShowPinEditor(false);
      setPinDraft('');
      onAppLockChanged();
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'Failed to save PIN.');
    } finally {
      setPinSaving(false);
    }
  };

  const handleDisablePin = () => {
    disableAppLockPin(publicProfile.uid);
    setAppLockConfig(null);
    setShowPinEditor(false);
    setPinDraft('');
    setPinError('');
    onAppLockChanged();
  };

  const handleDelayChange = (delay: AutoLockDelayMinutes) => {
    setAutoLockMinutes(delay);
    if (appLockConfig?.enabled) {
      updateAppLockDelay(publicProfile.uid, delay);
      setAppLockConfig(getAppLockConfig(publicProfile.uid));
      onAppLockChanged();
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await persistProfileSettings();
      setSavedToast(true);
      window.setTimeout(() => {
        setSavedToast(false);
        onClose();
      }, 420);
    } catch (err) {
      setError(formatFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccountClick = async () => {
    if (!confirmDeleteAccount) {
      setConfirmDeleteAccount(true);
      return;
    }
    setError('');
    setDeletingAccount(true);
    try {
      await onDeleteAccount();
      onClose();
    } catch (err) {
      setError(formatFriendlyError(err));
      setDeletingAccount(false);
    }
  };

  const filteredWorldLanguages = WORLD_LANGUAGES.filter((item) => {
    const q = langSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      item.nativeName.toLowerCase().includes(q) ||
      item.englishName.toLowerCase().includes(q) ||
      item.code.toLowerCase().includes(q)
    );
  });

  const activeLangMeta = WORLD_LANGUAGES.find((l) => l.code === selectedLang) || WORLD_LANGUAGES[0];

  const tabs = [
    { id: 'profile' as const, label: t(lang, 'profileTab'), icon: User },
    { id: 'settings' as const, label: t(lang, 'settingsTab'), icon: SlidersHorizontal },
    { id: 'account' as const, label: t(lang, 'accountTab'), icon: Settings },
  ];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/65 backdrop-blur-xs transition-opacity duration-150"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 14 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md glass-panel rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl shadow-slate-900/20 dark:shadow-black/65 max-h-[90dvh] sm:max-h-[85dvh] flex flex-col mobile-sheet-safe"
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 shrink-0">
          <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
        </div>
        {/* Header with Top-Left Back Button */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label={t(lang, 'backBtn')}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-[#181e2c] border border-slate-200/70 dark:border-white/[0.08] hover:bg-slate-200/80 dark:hover:bg-[#1f2738] text-slate-700 dark:text-slate-100 shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
              {t(lang, 'profileSettings')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#181e2c] shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Animated 3-Tab Switcher */}
        <div className="px-4 sm:px-6 pt-3 sm:pt-4 shrink-0">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0b0e15] border border-slate-200/80 dark:border-white/[0.08]">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (tab.id === 'settings') {
                      setSettingsSection('menu');
                    }
                  }}
                  className={`relative min-h-[38px] px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap z-10 ${
                    active
                      ? 'text-[var(--looply-accent-text)]'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="profileModalTabIndicator"
                      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute inset-0 rounded-lg bg-white dark:bg-[#181e2c] border border-slate-200/70 dark:border-white/[0.08] shadow-sm -z-10"
                    />
                  )}
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <form onSubmit={handleSave} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4">
            <AnimatePresence mode="wait">
              {activeTab === 'profile' && (
                <motion.div
                  key="tab-profile"
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 8 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-4"
                >
                  {/* Editable Profile Avatar & Bio Card */}
                  <div className="p-4 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] space-y-3.5">
                    <div className="flex items-center gap-3.5">
                      <div className="relative shrink-0">
                        {photoUrl && onPreviewPhoto ? (
                          <button
                            type="button"
                            onClick={() =>
                              onPreviewPhoto(
                                photoUrl,
                                displayName.trim() || publicProfile.displayName
                              )
                            }
                            title={t(lang, 'tapToEnlargePhoto')}
                            aria-label={t(lang, 'tapToEnlargePhoto')}
                            className="group relative rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--looply-accent)] transition-transform hover:scale-[1.03] active:scale-95 cursor-zoom-in"
                          >
                            <UserAvatar
                              name={displayName.trim() || publicProfile.displayName}
                              photoUrl={photoUrl}
                              size="xl"
                              isOnline={showOnlineStatusBool}
                              ringColorClass="ring-white dark:ring-[#141924]"
                            />
                            <span className="absolute -bottom-0.5 -left-0.5 w-6 h-6 rounded-full bg-white/95 dark:bg-[#181e2c] border border-slate-200 dark:border-white/15 text-slate-700 dark:text-slate-100 shadow-md flex items-center justify-center group-hover:scale-110 transition-transform">
                              <Maximize2 className="w-3 h-3" />
                            </span>
                          </button>
                        ) : (
                          <UserAvatar
                            name={displayName.trim() || publicProfile.displayName}
                            photoUrl={photoUrl}
                            size="xl"
                            isOnline={showOnlineStatusBool}
                            ringColorClass="ring-white dark:ring-[#141924]"
                          />
                        )}
                        {photoBusy && (
                          <div className="absolute inset-0 rounded-full bg-black/50 flex items-center justify-center text-white">
                            <Loader2 className="w-5 h-5 animate-spin" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {displayName.trim() || publicProfile.displayName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {showGmail ? privateInfo.email : t(lang, 'gmailHiddenLabel')}
                        </div>
                        <div className="text-xs text-[var(--looply-accent-text)] truncate font-medium">
                          {bio.trim() || 'Available on LoopLy'}
                        </div>
                      </div>
                    </div>

                    <input
                      ref={avatarFileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) {
                          setError('');
                          setPendingCropBlob(file);
                        }
                      }}
                    />

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={photoBusy}
                        onClick={() => avatarFileInputRef.current?.click()}
                        className="min-h-[36px] px-3 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-50 text-[var(--looply-accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shadow-xs"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{t(lang, 'uploadPhotoFileBtn')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={photoBusy}
                        onClick={() => setAvatarCameraOpen(true)}
                        className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#181e2c] border border-slate-200/80 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-[#1f2738] text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Camera className="w-3.5 h-3.5 text-[var(--looply-accent-text)]" />
                        <span>{t(lang, 'takePhotoNow')}</span>
                      </button>
                      {photoUrl && (
                        <>
                          <button
                            type="button"
                            disabled={photoBusy}
                            onClick={() => void handleOpenCropCurrentPhoto()}
                            className="min-h-[36px] px-2.5 rounded-xl bg-white dark:bg-[#181e2c] border border-slate-200/80 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-[#1f2738] text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Crop className="w-3.5 h-3.5 text-[var(--looply-accent-text)]" />
                            <span>{t(lang, 'cropExistingPhotoBtn')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={photoBusy}
                            onClick={() => void handleRemovePhoto()}
                            className="min-h-[36px] px-2.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 text-rose-600 dark:text-rose-400 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{t(lang, 'resetPhotoBtn')}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Display Name */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                      {t(lang, 'displayNameLabel')}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]"
                    />
                  </div>

                  {/* Bio / About with Quick Presets */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                        {t(lang, 'bioLabel')}
                      </label>
                      <span className="text-[11px] text-slate-400 dark:text-slate-500 font-mono-tabular">
                        {bio.length}/160
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      maxLength={160}
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      placeholder={t(lang, 'bioPlaceholder')}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] text-sm text-slate-900 dark:text-slate-100 resize-none focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]"
                    />
                    <div className="space-y-1">
                      <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {t(lang, 'bioPresetsLabel')}:
                      </span>
                      <div className="p-1.5 rounded-xl bg-slate-100 dark:bg-[#0b0e15] border border-slate-200/80 dark:border-white/[0.08] flex flex-wrap gap-1.5">
                        {bioPresets.map((preset) => {
                          const isActive = bio === preset;
                          return (
                            <motion.button
                              key={preset}
                              type="button"
                              whileHover={{ scale: 1.03 }}
                              whileTap={{ scale: 0.93 }}
                              transition={{ type: 'spring', stiffness: 500, damping: 28 }}
                              onClick={() => setBio(preset)}
                              aria-pressed={isActive}
                              className={`relative z-10 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-colors ${
                                isActive
                                  ? 'text-[var(--looply-accent-fg)]'
                                  : 'bg-white/85 dark:bg-[#141924] text-slate-700 dark:text-slate-400 border border-slate-200/80 dark:border-white/[0.08] hover:border-[var(--looply-accent-border)]'
                              }`}
                            >
                              {isActive && (
                                <motion.span
                                  layoutId="profileBioPresetToggle"
                                  transition={{ type: 'spring', stiffness: 460, damping: 30, mass: 0.75 }}
                                  className="absolute inset-0 rounded-lg bg-[var(--looply-accent)] shadow-sm -z-10"
                                />
                              )}
                              <motion.span
                                animate={{
                                  scale: isActive ? 1 : 0.75,
                                  backgroundColor: isActive ? '#34d399' : '#94a3b8',
                                }}
                                transition={{ type: 'spring', stiffness: 500, damping: 24 }}
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                              />
                              <span>{preset}</span>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Invite Friends Card */}
                  <div className="p-3.5 rounded-2xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] space-y-2.5">
                    <div className="flex items-start gap-2.5">
                      <UserPlus className="w-4 h-4 text-[var(--looply-accent-text)] mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          {t(lang, 'inviteFriendsSection')}
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          {t(lang, 'inviteFriendsHint')}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyInviteLink()}
                        className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5"
                      >
                        {copiedInviteLink ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-[var(--looply-accent-text)]" />
                        )}
                        <span>{copiedInviteLink ? t(lang, 'copied') : t(lang, 'copyAppLinkBtn')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleShareInviteLink()}
                        className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5"
                      >
                        <Share2 className="w-3.5 h-3.5 text-[var(--looply-accent-text)]" />
                        <span>{t(lang, 'shareAppLink')}</span>
                      </button>
                      {onOpenInviteModal && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenInviteModal();
                          }}
                          className="min-h-[36px] px-3 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>{t(lang, 'openInviteModalBtn')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </motion.div>
              )}

              {activeTab === 'settings' && (
                <motion.div
                  key={`tab-settings-${settingsSection}`}
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -8 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-4"
                >
                  {settingsSection === 'menu' ? (
                    <div className="space-y-3">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {t(lang, 'settingsHubSubtitle')}
                      </p>

                      <div className="rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] divide-y divide-slate-200/75 dark:divide-white/[0.06] overflow-hidden">
                        {(
                          [
                            {
                              id: 'theme' as const,
                              title: t(lang, 'settingsCatThemeTitle'),
                              desc: t(lang, 'settingsCatThemeDesc'),
                              Icon: Palette,
                              iconClass:
                                'bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)] border-[var(--looply-accent-border)]',
                            },
                            {
                              id: 'privacy' as const,
                              title: t(lang, 'settingsCatPrivacyTitle'),
                              desc: t(lang, 'settingsCatPrivacyDesc'),
                              Icon: ShieldCheck,
                              iconClass:
                                'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
                            },
                            {
                              id: 'install' as const,
                              title: t(lang, 'settingsCatInstallTitle'),
                              desc: t(lang, 'settingsCatInstallDesc'),
                              Icon: Smartphone,
                              iconClass:
                                'bg-sky-500/12 text-sky-600 dark:text-sky-400 border-sky-500/25',
                            },
                            {
                              id: 'notifications' as const,
                              title: t(lang, 'settingsCatAlertsTitle'),
                              desc: t(lang, 'settingsCatAlertsDesc'),
                              Icon: Bell,
                              iconClass:
                                'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25',
                            },
                            {
                              id: 'calls' as const,
                              title: t(lang, 'callHistoryTitle'),
                              desc: t(lang, 'settingsCatCallsDesc'),
                              Icon: Phone,
                              iconClass:
                                'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 border-indigo-500/25',
                            },
                          ] as const
                        )
                          .filter((cat) => !isInstalledApp || cat.id !== 'install')
                          .map((cat) => {
                          const Icon = cat.Icon;
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => setSettingsSection(cat.id)}
                              className="w-full min-h-[66px] px-3.5 py-3 flex items-center gap-3 text-left hover:bg-white/80 dark:hover:bg-[#181e2c]/90 transition-colors"
                            >
                              <span
                                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${cat.iconClass}`}
                              >
                                <Icon className="w-4.5 h-4.5" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {cat.title}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {cat.desc}
                                </div>
                              </div>
                              <ChevronRight className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                            </button>
                          );
                        })}

                        <button
                          type="button"
                          onClick={() =>
                            void handleStartNewVersionSync(Boolean(pendingAppUpdate?.updateAvailable))
                          }
                          className="w-full min-h-[66px] px-3.5 py-3 flex items-center gap-3 text-left hover:bg-white/80 dark:hover:bg-[#181e2c]/90 transition-colors"
                        >
                          <span className="w-10 h-10 rounded-xl border bg-cyan-500/12 text-cyan-600 dark:text-cyan-400 border-cyan-500/25 flex items-center justify-center shrink-0">
                            <RefreshCw className="w-4.5 h-4.5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {t(lang, 'newVersionSyncTitle')}
                              </span>
                              {pendingAppUpdate?.updateAvailable && (
                                <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[10px] font-bold shrink-0">
                                  {t(lang, 'updateReadyBadge')}
                                </span>
                              )}
                              {savedAppVersion && (
                                <span className="px-1.5 py-0.5 rounded-md bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)] text-[10px] font-mono font-bold shrink-0">
                                  v{savedAppVersion.slice(0, 6)}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {pendingAppUpdate?.updateAvailable && pendingAppUpdate.releaseNote
                                ? pendingAppUpdate.releaseNote
                                : t(lang, 'newVersionSyncDesc')}
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                        </button>
                      </div>

                      {adminStatus?.isAdmin && (
                        <div className="rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/75 dark:bg-[#141924]/70 p-3.5 space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-8 h-8 rounded-lg bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] text-[var(--looply-accent-text)] flex items-center justify-center shrink-0">
                                <BellRing className="w-4 h-4" />
                              </span>
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                  {t(lang, 'sendUpdateReminderTitle')}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                                  {t(lang, 'sendUpdateReminderDesc')}
                                </div>
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#0e121a] border border-slate-200/80 dark:border-white/[0.08] text-[10px] font-semibold text-slate-600 dark:text-slate-300 shrink-0">
                              {t(lang, 'oldDevicesCountLabel')}: {adminStatus.oldDeviceCount ?? 0}
                            </span>
                          </div>

                          <input
                            type="text"
                            value={reminderNoteDraft}
                            onChange={(e) => setReminderNoteDraft(e.target.value)}
                            maxLength={140}
                            placeholder={t(lang, 'sendUpdateNotePlaceholder')}
                            className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-white dark:bg-[#0e121a] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]/40"
                          />

                          <button
                            type="button"
                            disabled={sendingReminder}
                            onClick={() => void handleSendOldVersionReminder()}
                            className="w-full min-h-[40px] px-3 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-60 text-[var(--looply-accent-fg)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                          >
                            {sendingReminder ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Send className="w-3.5 h-3.5" />
                            )}
                            <span>{t(lang, 'sendUpdateReminderBtn')}</span>
                          </button>

                          {reminderFeedback && (
                            <p
                              className={`text-[11px] font-medium ${
                                reminderFeedback.type === 'ok'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {reminderFeedback.text}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Category Sub-Header Back Bar */}
                      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80 dark:border-white/[0.08]">
                        <button
                          type="button"
                          onClick={() => setSettingsSection('menu')}
                          className="min-h-[38px] px-2.5 -ml-1 rounded-xl hover:bg-slate-100 dark:hover:bg-[#181e2c] text-xs font-semibold text-[var(--looply-accent-text)] inline-flex items-center gap-1.5 transition-colors"
                        >
                          <ArrowLeft className="w-4 h-4 shrink-0" />
                          <span>{t(lang, 'settingsBackBtn')}</span>
                        </button>
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                          {settingsSection === 'theme'
                            ? t(lang, 'settingsCatThemeTitle')
                            : settingsSection === 'privacy'
                            ? t(lang, 'settingsCatPrivacyTitle')
                            : settingsSection === 'install'
                            ? t(lang, 'settingsCatInstallTitle')
                            : settingsSection === 'notifications'
                            ? t(lang, 'settingsCatAlertsTitle')
                            : t(lang, 'callHistoryTitle')}
                        </span>
                      </div>

                      {settingsSection === 'install' && !isInstalledApp && (
                        <div className="space-y-4">
                          <PWAInstallButton lang={lang} variant="card" />

                          {/* Free Real App & Android APK Download ($0) */}
                          <div className="p-4 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                          <Smartphone className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {t(lang, 'freeApkTitle')}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                            {t(lang, 'freeApkSubtitle')}
                          </p>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[10px] font-bold whitespace-nowrap shrink-0">
                        {t(lang, 'freeApkZeroCostBadge')}
                      </span>
                    </div>

                    <a
                      href="/api/download/apk"
                      download="LoopLy.apk"
                      className="w-full p-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-between gap-3 shadow-sm shadow-emerald-600/20 transition-colors group"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className="w-9 h-9 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
                          <Download className="w-4 h-4" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-xs sm:text-sm font-bold truncate">
                            {t(lang, 'downloadRealApkBtn')}
                          </span>
                          <span className="block text-[10px] text-emerald-100 truncate">
                            {t(lang, 'downloadRealApkHint')}
                          </span>
                        </span>
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-white/20 text-[11px] font-bold shrink-0">
                        .APK
                      </span>
                    </a>

                    <div className="p-2.5 rounded-xl bg-white dark:bg-[#0f131c] border border-slate-200/80 dark:border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                        {t(lang, 'freeApkDirectInstallHint')}
                      </p>
                      <a
                        href={getPublicAppOrigin()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[34px] px-3 rounded-lg bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span>{t(lang, 'openStandaloneBrowserBtn')}</span>
                      </a>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <a
                        href="/api/download/web-bundle"
                        download="looply-web-app.zip"
                        className="p-3 rounded-xl bg-white dark:bg-[#0f131c] border border-slate-200/80 dark:border-white/[0.08] hover:border-[var(--looply-accent-border)] flex items-start gap-2.5 transition-colors group"
                      >
                        <span className="w-8 h-8 rounded-lg bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)] flex items-center justify-center shrink-0">
                          <Download className="w-4 h-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-bold text-slate-900 dark:text-slate-100 group-hover:text-[var(--looply-accent-text)] transition-colors">
                            {t(lang, 'downloadWebBundleBtn')}
                          </span>
                          <span className="block text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                            {t(lang, 'downloadWebBundleHint')}
                          </span>
                        </span>
                      </a>

                      <a
                        href="/api/download/android-apk-kit"
                        download="looply-android-apk-kit.zip"
                        className="p-3 rounded-xl bg-white dark:bg-[#0f131c] border border-slate-200/80 dark:border-white/[0.08] hover:border-[var(--looply-accent-border)] flex items-start gap-2.5 transition-colors group"
                      >
                        <span className="w-8 h-8 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                          <Package className="w-4 h-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-bold text-slate-900 dark:text-slate-100 group-hover:text-[var(--looply-accent-text)] transition-colors">
                            {t(lang, 'downloadApkKitBtn')}
                          </span>
                          <span className="block text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                            {t(lang, 'downloadApkKitHint')}
                          </span>
                        </span>
                      </a>
                    </div>

                    {/* Auto-Sync Edits in Real App (OTA) */}
                    <div className="p-3 rounded-xl bg-white dark:bg-[#0f131c] border border-slate-200/80 dark:border-white/[0.08] space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                            <RefreshCw className={`w-3.5 h-3.5 text-[var(--looply-accent-text)] ${otaSyncBusy ? 'animate-spin' : ''}`} />
                            <span>{t(lang, 'apkAutoSyncTitle')}</span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                            {t(lang, 'apkAutoSyncDesc')}
                          </p>
                        </div>
                        {otaVersion && (
                          <span className="px-2 py-0.5 rounded-md bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)] text-[10px] font-mono font-bold shrink-0">
                            v{otaVersion.slice(0, 8)}
                          </span>
                        )}
                      </div>

                      {isApkEnv && (
                        <>
                          <div className="space-y-1">
                            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                              {t(lang, 'apkSyncUrlLabel')}
                            </label>
                            <div className="flex gap-1.5">
                              <input
                                type="url"
                                value={otaUrl}
                                onChange={(e) => setOtaUrl(e.target.value)}
                                placeholder={getPublicAppOrigin()}
                                className="flex-1 min-w-0 min-h-[34px] px-2.5 rounded-lg bg-slate-50 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const bridge = getLoopLyBridge();
                                  const clean = otaUrl.trim().replace(/\/+$/, '') || getPublicAppOrigin();
                                  bridge?.setOtaSyncUrl?.(clean, otaLiveMode);
                                  setOtaSyncBusy(true);
                                  setOtaStatusMsg(lang === 'bn' ? 'সিঙ্ক চেক হচ্ছে...' : 'Checking for edits...');
                                  bridge?.checkOtaNow?.();
                                }}
                                disabled={otaSyncBusy}
                                className="min-h-[34px] px-3 rounded-lg bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                              >
                                <RefreshCw className={`w-3.5 h-3.5 ${otaSyncBusy ? 'animate-spin' : ''}`} />
                                <span>{t(lang, 'apkSyncNowBtn')}</span>
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                const next = !otaLiveMode;
                                setOtaLiveMode(next);
                                const bridge = getLoopLyBridge();
                                const clean = otaUrl.trim().replace(/\/+$/, '') || getPublicAppOrigin();
                                bridge?.setOtaSyncUrl?.(clean, next);
                              }}
                              className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                                otaLiveMode
                                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-50 dark:bg-[#141924] border-slate-200/80 dark:border-white/[0.08] text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {t(lang, 'apkLiveModeBtn')}: {otaLiveMode ? 'ON' : 'OFF'}
                            </button>
                            {otaStatusMsg && (
                              <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                {otaStatusMsg}
                              </span>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                        </div>
                      )}

                      {settingsSection === 'calls' && (() => {
                    const completedCalls = callHistory.filter(
                      (c) => c.status === 'ended' || c.status === 'missed' || c.status === 'declined'
                    );
                    const totalTalkSec = completedCalls.reduce((sum, c) => {
                      const info = extractSessionTiming(c);
                      return sum + (c.status === 'ended' ? info.durationSec : 0);
                    }, 0);
                    const filteredCalls = completedCalls.filter((c) => {
                      if (callHistoryFilter === 'connected') {
                        return c.status === 'ended' && extractSessionTiming(c).connected;
                      }
                      if (callHistoryFilter === 'missed') {
                        return (
                          c.status === 'missed' ||
                          c.status === 'declined' ||
                          (c.status === 'ended' && !extractSessionTiming(c).connected)
                        );
                      }
                      return true;
                    });

                    return (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            {t(lang, 'callHistoryTitle')}
                          </div>
                          {completedCalls.length > 0 && (
                            <div className="flex items-center gap-1.5 text-[11px] font-mono-tabular">
                              <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold">
                                {t(lang, 'callTotalCount')}: {completedCalls.length}
                              </span>
                              {totalTalkSec > 0 && (
                                <span className="px-2 py-0.5 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 font-semibold">
                                  {t(lang, 'callTotalTalkTime')}: {formatCallDurationClock(totalTalkSec)}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="p-3.5 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] space-y-3">
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {t(lang, 'callHistorySubtitle')}
                          </p>

                          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white dark:bg-[#0b0e15] border border-slate-200/80 dark:border-white/[0.08]">
                            {(
                              [
                                { id: 'all' as const, label: t(lang, 'callFilterAll') },
                                { id: 'connected' as const, label: t(lang, 'callFilterConnected') },
                                { id: 'missed' as const, label: t(lang, 'callFilterMissed') },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => setCallHistoryFilter(opt.id)}
                                className={`min-h-[34px] px-2 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                  callHistoryFilter === opt.id
                                    ? 'bg-[var(--looply-accent)] text-[var(--looply-accent-fg)] shadow-sm'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>

                          {filteredCalls.length === 0 ? (
                            <div className="py-5 px-3 rounded-xl bg-white dark:bg-[#0f131c] border border-dashed border-slate-200 dark:border-white/[0.08] text-center space-y-1.5">
                              <Phone className="w-5 h-5 text-slate-400 dark:text-slate-500 mx-auto" />
                              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                                {t(lang, 'callHistoryEmpty')}
                              </p>
                            </div>
                          ) : (
                            <div className="max-h-72 overflow-y-auto space-y-2 pr-0.5">
                              {filteredCalls.map((callItem) => {
                                const isOutgoing = callItem.callerUid === publicProfile.uid;
                                const rawOtherUid =
                                  callItem.callerUid !== publicProfile.uid
                                    ? callItem.callerUid
                                    : callItem.calleeUid !== publicProfile.uid
                                    ? callItem.calleeUid
                                    : callItem.participantIds?.find((id) => id !== publicProfile.uid) || '';
                                const peerUid = rawOtherUid;
                                const livePeer = peerUid ? peerProfiles[peerUid] : undefined;
                                const fallbackPeerName = isOutgoing
                                  ? callItem.calleeName
                                  : callItem.callerName;
                                const peerName =
                                  livePeer?.displayName ||
                                  (fallbackPeerName &&
                                  fallbackPeerName !== publicProfile.displayName
                                    ? fallbackPeerName
                                    : '') ||
                                  'Contact';
                                const fallbackPeerPhoto = isOutgoing
                                  ? callItem.calleePhoto
                                  : callItem.callerPhoto;
                                const peerPhoto =
                                  livePeer?.photoUrl ??
                                  (peerUid && peerUid !== publicProfile.uid
                                    ? fallbackPeerPhoto
                                    : '') ??
                                  '';
                                const peerGmailHint = livePeer
                                  ? livePeer.showGmail === false
                                    ? t(lang, 'gmailHiddenLabel')
                                    : livePeer.maskedEmail || ''
                                  : '';

                                const timing = extractSessionTiming(callItem);
                                const isMissedOrDeclined =
                                  callItem.status === 'missed' ||
                                  callItem.status === 'declined' ||
                                  !timing.connected;

                                const dateLabel = formatCallDateLabel(timing.startMs, lang);
                                const timeRange = formatCallTimeRange(timing.startMs, timing.endMs, lang);
                                const durClock =
                                  !isMissedOrDeclined && timing.durationSec > 0
                                    ? formatCallDurationClock(timing.durationSec)
                                    : callItem.status === 'ended' && timing.connected
                                    ? '00:00'
                                    : t(lang, 'callNotAnswered');

                                const outcomeLabel =
                                  callItem.status === 'missed'
                                    ? t(lang, 'callMissed')
                                    : callItem.status === 'declined'
                                    ? t(lang, 'callDeclined')
                                    : t(lang, callItem.mode === 'video' ? 'videoCall' : 'voiceCall');

                                const StatusIcon = isMissedOrDeclined
                                  ? PhoneMissed
                                  : isOutgoing
                                  ? PhoneOutgoing
                                  : PhoneIncoming;

                                return (
                                  <div
                                    key={callItem.id}
                                    className="p-2.5 rounded-xl bg-white dark:bg-[#0f131c] border border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-2.5"
                                  >
                                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                      <UserAvatar
                                        name={peerName}
                                        photoUrl={peerPhoto}
                                        size="sm"
                                        ringColorClass="ring-white dark:ring-[#0f131c]"
                                      />
                                      <div className="min-w-0 flex-1 space-y-1">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate max-w-[150px]">
                                            {peerName}
                                          </span>
                                          <span
                                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                                              isMissedOrDeclined
                                                ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400'
                                                : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                                            }`}
                                          >
                                            <StatusIcon className="w-2.5 h-2.5 shrink-0" />
                                            <span>
                                              {isOutgoing
                                                ? t(lang, 'callOutgoingLabel')
                                                : t(lang, 'callIncomingLabel')}
                                            </span>
                                          </span>
                                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                            {callItem.mode === 'video' ? (
                                              <Video className="w-3 h-3 text-[var(--looply-accent-text)] shrink-0" />
                                            ) : (
                                              <Phone className="w-3 h-3 text-emerald-500 shrink-0" />
                                            )}
                                            <span>{outcomeLabel}</span>
                                          </span>
                                        </div>

                                        {peerGmailHint && (
                                          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate font-mono-tabular">
                                            {peerGmailHint}
                                          </div>
                                        )}

                                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono-tabular text-slate-600 dark:text-slate-300">
                                          {dateLabel && (
                                            <span className="font-sans font-medium text-slate-500 dark:text-slate-400">
                                              {dateLabel}
                                            </span>
                                          )}
                                          <span className="inline-flex items-center gap-1">
                                            <Clock className="w-3 h-3 text-[var(--looply-accent-text)] shrink-0" />
                                            <span>{timeRange}</span>
                                          </span>
                                          <span
                                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                                              isMissedOrDeclined
                                                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400'
                                                : 'bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-400'
                                            }`}
                                          >
                                            {durClock}
                                          </span>
                                        </div>
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-1 shrink-0">
                                      {onOpenChatFromCall && callItem.chatId && (
                                        <button
                                          type="button"
                                          onClick={() => onOpenChatFromCall(callItem.chatId)}
                                          title={t(lang, 'callOpenChatBtn')}
                                          aria-label={t(lang, 'callOpenChatBtn')}
                                          className="min-h-[32px] min-w-[32px] px-2 rounded-lg border border-slate-200/80 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-[#181e2c] text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors"
                                        >
                                          <MessageSquare className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                      {onStartCallFromHistory && callItem.chatId && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onStartCallFromHistory(callItem.chatId, callItem.mode)
                                          }
                                          title={t(lang, 'callCallbackVoice')}
                                          aria-label={t(lang, 'callCallbackVoice')}
                                          className="min-h-[32px] min-w-[32px] px-2 rounded-lg bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] flex items-center justify-center transition-colors shadow-xs"
                                        >
                                          {callItem.mode === 'video' ? (
                                            <Video className="w-3.5 h-3.5" />
                                          ) : (
                                            <Phone className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {settingsSection === 'theme' && (
                  <div className="space-y-4">
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                          {t(lang, 'themeLabel')}
                        </label>
                        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-[#0b0e15] rounded-xl border border-slate-200/80 dark:border-white/[0.08]">
                          {(
                            [
                              { id: 'light' as const, label: t(lang, 'lightMode'), Icon: Sun },
                              { id: 'dark' as const, label: t(lang, 'darkMode'), Icon: Moon },
                            ] as const
                          ).map((opt) => {
                            const active = themeMode === opt.id;
                            const Icon = opt.Icon;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => onChangeTheme(opt.id)}
                                className={`relative z-10 min-h-[38px] py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                                  active
                                    ? 'text-[var(--looply-accent-text)]'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                                }`}
                              >
                                {active && (
                                  <motion.span
                                    layoutId="profileThemeIndicator"
                                    transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                                    className="absolute inset-0 rounded-lg -z-10 shadow-sm bg-white dark:bg-[#181e2c] border border-slate-200/70 dark:border-white/[0.08]"
                                  />
                                )}
                                <Icon className={`w-3.5 h-3.5 shrink-0 ${opt.id === 'light' && active ? 'text-amber-500' : ''}`} />
                                <span>{opt.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Customizable Chat Wallpaper & Message Bubble Theme */}
                      {(onChangeAccentTheme || onChangeChatWallpaper) && (
                        <div className="p-4 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] space-y-4">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <Palette className="w-4 h-4 text-[var(--looply-accent-text)] mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                {t(lang, 'chatColorLabel')}
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                                {t(lang, 'chatColorHint')}
                              </p>
                            </div>
                          </div>

                          {/* Live Combined Wallpaper + Bubble Preview */}
                          <div className="relative p-3 rounded-xl border border-slate-200/80 dark:border-white/[0.08] overflow-hidden chat-wallpaper-surface">
                            <div className="chat-wallpaper-layer" aria-hidden="true" />
                            <div className="relative z-[1] flex flex-col gap-2">
                              <div className="self-start max-w-[78%] px-3 py-1.5 rounded-2xl rounded-bl-sm bg-white/95 dark:bg-[#161c28]/95 text-[11px] text-slate-800 dark:text-slate-100 border border-slate-200/70 dark:border-white/[0.08] shadow-xs">
                                LoopLy 👋
                              </div>
                              <div className="self-end max-w-[82%] px-3 py-1.5 rounded-2xl rounded-br-sm bg-[var(--looply-bubble-bg)] text-[var(--looply-bubble-fg)] text-[11px] font-medium shadow-xs flex items-end gap-1.5">
                                <span>{t(lang, 'colorPreviewSample')}</span>
                                <CheckCheck className="w-3 h-3 opacity-80 shrink-0" />
                              </div>
                            </div>
                          </div>

                          {/* 1. Message Bubble Color Theme */}
                          {onChangeAccentTheme && (
                            <div className="space-y-2.5 pt-2 border-t border-slate-200/80 dark:border-white/[0.06]">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                  {t(lang, 'bubbleColorSubLabel')}
                                </span>
                                {accentTheme.presetId !== 'classic-blue' && (
                                  <button
                                    type="button"
                                    onClick={() => onChangeAccentTheme(DEFAULT_ACCENT_THEME)}
                                    className="text-[11px] font-semibold text-[var(--looply-accent-text)] hover:underline whitespace-nowrap shrink-0"
                                  >
                                    {t(lang, 'resetClassicBlueBtn')}
                                  </button>
                                )}
                              </div>

                              <div className="grid grid-cols-4 gap-2">
                                {ACCENT_PRESETS.map((preset) => {
                                  const isSelected = accentTheme.presetId === preset.id;
                                  return (
                                    <button
                                      key={preset.id}
                                      type="button"
                                      onClick={() =>
                                        onChangeAccentTheme({
                                          presetId: preset.id,
                                          customHex: preset.swatchHex,
                                        })
                                      }
                                      className={`min-h-[56px] p-2 rounded-xl border text-center flex flex-col items-center justify-center gap-1.5 transition-all ${
                                        isSelected
                                          ? 'bg-white dark:bg-[#181e2c] border-[var(--looply-accent)] ring-2 ring-[var(--looply-accent-border)]'
                                          : 'bg-white/75 dark:bg-[#0f131c] border-slate-200/80 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/[0.16]'
                                      }`}
                                    >
                                      <span
                                        className={`w-6 h-6 rounded-full flex items-center justify-center shadow-xs border border-black/10 dark:border-white/15 ${PRESET_SWATCH_CLASSES[preset.id]}`}
                                      >
                                        {isSelected && (
                                          <Check
                                            className={`w-3.5 h-3.5 ${
                                              preset.id === 'afterglow-lime' ? 'text-[#1d2814]' : 'text-white'
                                            }`}
                                          />
                                        )}
                                      </span>
                                      <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-300 truncate w-full">
                                        {lang === 'bn' ? preset.labelBn : preset.labelEn}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="inline-flex items-center gap-2 cursor-pointer min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#0f131c] border border-slate-200/80 dark:border-white/[0.08] hover:border-[var(--looply-accent)] transition-colors">
                                  <input
                                    type="color"
                                    value={accentTheme.customHex || '#2563eb'}
                                    onChange={(e) =>
                                      onChangeAccentTheme({
                                        presetId: 'custom',
                                        customHex: e.target.value,
                                      })
                                    }
                                    aria-label={t(lang, 'customColorLabel')}
                                    className="w-6 h-6 rounded-md cursor-pointer border-0 bg-transparent p-0"
                                  />
                                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                    {t(lang, 'customColorLabel')}
                                  </span>
                                  <span className="text-[10px] font-mono-tabular text-slate-400 dark:text-slate-500 uppercase">
                                    {accentTheme.presetId === 'custom'
                                      ? accentTheme.customHex
                                      : '#HEX'}
                                  </span>
                                </label>
                              </div>
                            </div>
                          )}

                          {/* 2. Chat Wallpaper Selection */}
                          {onChangeChatWallpaper && (
                            <div className="space-y-2.5 pt-3 border-t border-slate-200/80 dark:border-white/[0.06]">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                  {t(lang, 'wallpaperSubLabel')}
                                </span>
                                {chatWallpaper.presetId !== 'default' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setWallpaperError('');
                                      onChangeChatWallpaper({
                                        ...chatWallpaper,
                                        presetId: 'default',
                                      });
                                    }}
                                    className="text-[11px] font-semibold text-[var(--looply-accent-text)] hover:underline whitespace-nowrap shrink-0"
                                  >
                                    {t(lang, 'resetWallpaperBtn')}
                                  </button>
                                )}
                              </div>

                              <div className="grid grid-cols-4 gap-2">
                                {CHAT_WALLPAPER_PRESETS.map((wp) => {
                                  const isSelected = chatWallpaper.presetId === wp.id;
                                  return (
                                    <button
                                      key={wp.id}
                                      type="button"
                                      onClick={() => {
                                        setWallpaperError('');
                                        onChangeChatWallpaper({
                                          ...chatWallpaper,
                                          presetId: wp.id,
                                        });
                                      }}
                                      className={`min-h-[62px] p-1.5 rounded-xl border text-center flex flex-col items-center gap-1.5 transition-all ${
                                        isSelected
                                          ? 'bg-white dark:bg-[#181e2c] border-[var(--looply-accent)] ring-2 ring-[var(--looply-accent-border)]'
                                          : 'bg-white/75 dark:bg-[#0f131c] border-slate-200/80 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/[0.16]'
                                      }`}
                                    >
                                      <span
                                        className={`w-full h-8 rounded-lg border border-black/10 dark:border-white/10 flex items-center justify-center ${wp.thumbClass}`}
                                      >
                                        {isSelected && (
                                          <span className="w-4 h-4 rounded-full bg-[var(--looply-accent)] text-[var(--looply-accent-fg)] flex items-center justify-center shadow-xs">
                                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                                          </span>
                                        )}
                                      </span>
                                      <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-300 truncate w-full">
                                        {lang === 'bn' ? wp.labelBn : wp.labelEn}
                                      </span>
                                    </button>
                                  );
                                })}

                                {/* Custom Tint Wallpaper */}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setWallpaperError('');
                                    onChangeChatWallpaper({
                                      ...chatWallpaper,
                                      presetId: 'solid-custom',
                                    });
                                  }}
                                  className={`min-h-[62px] p-1.5 rounded-xl border text-center flex flex-col items-center gap-1.5 transition-all ${
                                    chatWallpaper.presetId === 'solid-custom'
                                      ? 'bg-white dark:bg-[#181e2c] border-[var(--looply-accent)] ring-2 ring-[var(--looply-accent-border)]'
                                      : 'bg-white/75 dark:bg-[#0f131c] border-slate-200/80 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/[0.16]'
                                  }`}
                                >
                                  <span className="w-full h-8 rounded-lg border border-black/10 dark:border-white/10 flex items-center justify-center wp-thumb-solid-custom">
                                    {chatWallpaper.presetId === 'solid-custom' && (
                                      <span className="w-4 h-4 rounded-full bg-[var(--looply-accent)] text-[var(--looply-accent-fg)] flex items-center justify-center shadow-xs">
                                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                                      </span>
                                    )}
                                  </span>
                                  <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-300 truncate w-full">
                                    {t(lang, 'customTintWallpaperLabel')}
                                  </span>
                                </button>

                                {/* Custom Photo Wallpaper */}
                                <button
                                  type="button"
                                  disabled={wallpaperBusy}
                                  onClick={() => {
                                    if (chatWallpaper.hasCustomImage && chatWallpaper.presetId !== 'custom-image') {
                                      setWallpaperError('');
                                      onChangeChatWallpaper({
                                        ...chatWallpaper,
                                        presetId: 'custom-image',
                                      });
                                    } else {
                                      wallpaperFileInputRef.current?.click();
                                    }
                                  }}
                                  className={`min-h-[62px] p-1.5 rounded-xl border text-center flex flex-col items-center gap-1.5 transition-all ${
                                    chatWallpaper.presetId === 'custom-image'
                                      ? 'bg-white dark:bg-[#181e2c] border-[var(--looply-accent)] ring-2 ring-[var(--looply-accent-border)]'
                                      : 'bg-white/75 dark:bg-[#0f131c] border-slate-200/80 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/[0.16]'
                                  }`}
                                >
                                  <span
                                    className={`w-full h-8 rounded-lg border border-black/10 dark:border-white/10 flex items-center justify-center ${
                                      chatWallpaper.hasCustomImage
                                        ? 'wp-thumb-custom-photo'
                                        : 'bg-slate-100 dark:bg-[#0b0e15] text-slate-500 dark:text-slate-400'
                                    }`}
                                  >
                                    {wallpaperBusy ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--looply-accent-text)]" />
                                    ) : chatWallpaper.presetId === 'custom-image' ? (
                                      <span className="w-4 h-4 rounded-full bg-[var(--looply-accent)] text-[var(--looply-accent-fg)] flex items-center justify-center shadow-xs">
                                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                                      </span>
                                    ) : (
                                      <ImagePlus className="w-3.5 h-3.5" />
                                    )}
                                  </span>
                                  <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-300 truncate w-full">
                                    {t(lang, 'customPhotoWallpaperBtn')}
                                  </span>
                                </button>
                              </div>

                              <input
                                ref={wallpaperFileInputRef}
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={async (e) => {
                                  const file = e.target.files?.[0];
                                  e.target.value = '';
                                  if (!file) return;
                                  setWallpaperBusy(true);
                                  setWallpaperError('');
                                  try {
                                    const dataUrl = await prepareWallpaperImage(file);
                                    const saved = saveWallpaperImageDataUrl(dataUrl);
                                    if (!saved) {
                                      throw new Error(
                                        lang === 'bn'
                                          ? 'ছবিটি ব্রাউজারে সেভ করা যায়নি।'
                                          : 'Could not store wallpaper image locally.'
                                      );
                                    }
                                    onChangeChatWallpaper({
                                      ...chatWallpaper,
                                      presetId: 'custom-image',
                                      hasCustomImage: true,
                                    });
                                  } catch (err) {
                                    setWallpaperError(
                                      err instanceof Error ? err.message : 'Wallpaper upload failed.'
                                    );
                                  } finally {
                                    setWallpaperBusy(false);
                                  }
                                }}
                              />

                              {/* Custom Tint Color Wheel & Photo Actions */}
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="inline-flex items-center gap-2 cursor-pointer min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#0f131c] border border-slate-200/80 dark:border-white/[0.08] hover:border-[var(--looply-accent)] transition-colors">
                                  <input
                                    type="color"
                                    value={chatWallpaper.customTintHex || '#2563eb'}
                                    onChange={(e) => {
                                      setWallpaperError('');
                                      onChangeChatWallpaper({
                                        ...chatWallpaper,
                                        presetId: 'solid-custom',
                                        customTintHex: e.target.value,
                                      });
                                    }}
                                    aria-label={t(lang, 'customTintWallpaperLabel')}
                                    className="w-6 h-6 rounded-md cursor-pointer border-0 bg-transparent p-0"
                                  />
                                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                    {t(lang, 'customTintWallpaperLabel')}
                                  </span>
                                </label>

                                {chatWallpaper.hasCustomImage && (
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => wallpaperFileInputRef.current?.click()}
                                      className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#0f131c] border border-slate-200/80 dark:border-white/[0.08] hover:border-[var(--looply-accent)] text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                                    >
                                      {t(lang, 'changePhotoWallpaperBtn')}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        saveWallpaperImageDataUrl('');
                                        onChangeChatWallpaper({
                                          ...chatWallpaper,
                                          presetId:
                                            chatWallpaper.presetId === 'custom-image'
                                              ? 'default'
                                              : chatWallpaper.presetId,
                                          hasCustomImage: false,
                                        });
                                      }}
                                      className="min-h-[38px] px-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-semibold whitespace-nowrap"
                                    >
                                      {t(lang, 'removePhotoWallpaperBtn')}
                                    </button>
                                  </div>
                                )}
                              </div>

                              {/* Contrast Dimming Controls for Solid Tint / Custom Photo */}
                              {(chatWallpaper.presetId === 'custom-image' ||
                                chatWallpaper.presetId === 'solid-custom') && (
                                <div className="flex items-center justify-between gap-3 pt-1">
                                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                    {t(lang, 'wallpaperDimLabel')}
                                  </span>
                                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white dark:bg-[#0f131c] border border-slate-200/80 dark:border-white/[0.08]">
                                    {(
                                      [
                                        { id: 'light' as WallpaperDimStrength, label: t(lang, 'wallpaperDimLight') },
                                        { id: 'medium' as WallpaperDimStrength, label: t(lang, 'wallpaperDimMedium') },
                                        { id: 'deep' as WallpaperDimStrength, label: t(lang, 'wallpaperDimDeep') },
                                      ] as const
                                    ).map((opt) => (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() =>
                                          onChangeChatWallpaper({
                                            ...chatWallpaper,
                                            dimStrength: opt.id,
                                          })
                                        }
                                        className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                          chatWallpaper.dimStrength === opt.id
                                            ? 'bg-[var(--looply-accent)] text-[var(--looply-accent-fg)]'
                                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {wallpaperError && (
                                <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                                  {wallpaperError}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                            {t(lang, 'languageLabel')}
                          </label>
                          <span className="text-[11px] font-semibold text-[var(--looply-accent-text)]">
                            {activeLangMeta.nativeName} ({activeLangMeta.englishName})
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-[#0b0e15] rounded-xl border border-slate-200/80 dark:border-white/[0.08]">
                          <button
                            type="button"
                            onClick={() => handleSelectLanguage('en')}
                            className={`py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                              selectedLang === 'en'
                                ? 'bg-white dark:bg-[#181e2c] text-[var(--looply-accent-text)] shadow-sm'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            English
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSelectLanguage('bn')}
                            className={`py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                              selectedLang === 'bn'
                                ? 'bg-white dark:bg-[#181e2c] text-[var(--looply-accent-text)] shadow-sm'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            বাংলা
                          </button>
                          <button
                            type="button"
                            onClick={() => setWorldLangOpen((v) => !v)}
                            className={`py-1.5 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors ${
                              worldLangOpen || (selectedLang !== 'en' && selectedLang !== 'bn')
                                ? 'bg-white dark:bg-[#181e2c] text-[var(--looply-accent-text)] shadow-sm'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            <Globe className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{t(lang, 'allLanguagesLabel')}</span>
                          </button>
                        </div>

                        {worldLangOpen && (
                          <div className="p-3 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] space-y-2.5">
                            <input
                              type="text"
                              value={langSearch}
                              onChange={(e) => setLangSearch(e.target.value)}
                              placeholder={t(lang, 'searchLanguagesPlaceholder')}
                              className="w-full min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#0b0e15] border border-slate-200/80 dark:border-white/[0.08] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]"
                            />
                            <div className="grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-0.5">
                              {filteredWorldLanguages.map((item) => {
                                const isSel = selectedLang === item.code;
                                return (
                                  <button
                                    key={item.code}
                                    type="button"
                                    onClick={() => handleSelectLanguage(item.code)}
                                    className={`px-2.5 py-2 rounded-xl border text-left transition-colors flex items-center justify-between gap-1.5 ${
                                      isSel
                                        ? 'bg-[var(--looply-accent)] border-[var(--looply-accent)] text-[var(--looply-accent-fg)]'
                                        : 'bg-white dark:bg-[#0f131c] border-slate-200/80 dark:border-white/[0.08] text-slate-800 dark:text-slate-100 hover:border-[var(--looply-accent-border)]'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="text-xs font-semibold truncate">
                                        {item.nativeName}
                                      </div>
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
                          </div>
                        )}
                      </div>

                      <div className="p-3.5 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <CornerDownLeft className="w-4 h-4 text-[var(--looply-accent-text)] mt-0.5 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {t(lang, 'enterToSendLabel')}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {t(lang, 'enterToSendHint')}
                            </div>
                          </div>
                        </div>
                        <AnimatedSwitch
                          checked={enterToSend}
                          onToggle={() => onToggleEnterToSend(!enterToSend)}
                          label={t(lang, 'enterToSendLabel')}
                        />
                      </div>
                    </div>
                  </div>
                  )}

                  {settingsSection === 'notifications' && (
                  <div className="space-y-4">
                  {/* Sound & Alerts */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {t(lang, 'notificationsSection')}
                    </div>

                    <div className="p-3.5 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] space-y-3.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          {soundOn ? (
                            <Volume2 className="w-4 h-4 text-[var(--looply-accent-text)] mt-0.5 shrink-0" />
                          ) : (
                            <VolumeX className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {t(lang, 'soundSettingLabel')}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {t(lang, 'soundSettingHint')}
                            </div>
                          </div>
                        </div>
                        <AnimatedSwitch
                          checked={soundOn}
                          onToggle={onToggleSound}
                          label={t(lang, 'soundSettingLabel')}
                        />
                      </div>

                      {notifPermission !== 'unsupported' && (
                        <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08] space-y-2">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-start gap-2.5 min-w-0">
                              {notifPermission === 'granted' ? (
                                <BellRing className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                              ) : (
                                <Bell className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
                              )}
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                  {t(lang, 'alertsSettingLabel')}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {notifPermission === 'granted'
                                    ? pushRegistered
                                      ? t(lang, 'instantPushActiveLabel')
                                      : t(lang, 'bgAlertsActive')
                                    : notifPermission === 'denied'
                                    ? t(lang, 'bgAlertsBlocked')
                                    : t(lang, 'enableBgAlerts')}
                                </div>
                              </div>
                            </div>
                            {notifPermission === 'granted' && !pushRegistered && onRepairPushSync ? (
                              <button
                                type="button"
                                onClick={() => void onRepairPushSync()}
                                className="min-h-[34px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] transition-colors"
                              >
                                {t(lang, 'syncPushBtn')}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={notifPermission === 'granted' || notifPermission === 'denied'}
                                onClick={onRequestBgNotifications}
                                className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                                  notifPermission === 'granted'
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                    : notifPermission === 'denied'
                                    ? 'bg-slate-200 dark:bg-[#181e2c] text-slate-500'
                                    : 'bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)]'
                                }`}
                              >
                                {notifPermission === 'granted'
                                  ? t(lang, 'alertsActiveBtn')
                                  : notifPermission === 'denied'
                                  ? t(lang, 'alertsBlockedBtn')
                                  : t(lang, 'enableAlertsBtn')}
                              </button>
                            )}
                          </div>
                          {notifPermission === 'denied' && (
                            <p className="text-[11px] text-amber-600 dark:text-amber-400 pl-6">
                              {t(lang, 'deniedPushHint')}
                            </p>
                          )}
                          {isApkEnv ? (
                            <p className="text-[11px] text-amber-600 dark:text-amber-400 pl-6 leading-snug">
                              {t(lang, 'apkClosedPushHint')}
                            </p>
                          ) : (
                            notifPermission === 'granted' &&
                            onTestClosedAppPush && (
                              <div className="pl-6 pt-1">
                                <button
                                  type="button"
                                  onClick={() => void onTestClosedAppPush()}
                                  className="min-h-[32px] px-3 rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-white dark:bg-[#0f131c] hover:bg-slate-100 dark:hover:bg-[#181e2c] text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors"
                                >
                                  <BellRing className="w-3.5 h-3.5 text-[var(--looply-accent-text)]" />
                                  <span>{t(lang, 'testRealPushBtn')}</span>
                                </button>
                              </div>
                            )
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Permissions & Device Storage */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {t(lang, 'permissionsStorageSection')}
                    </div>

                    <div className="p-3.5 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Camera className="w-4 h-4 text-[var(--looply-accent-text)] shrink-0" />
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {t(lang, 'permCamera')}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {cameraPerm === 'granted'
                                ? t(lang, 'permAllowed')
                                : cameraPerm === 'denied'
                                ? t(lang, 'permBlocked')
                                : t(lang, 'permAsk')}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={cameraPerm === 'granted'}
                          onClick={() => void handleRequestDevicePermission('camera')}
                          className={`min-h-[32px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                            cameraPerm === 'granted'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                              : cameraPerm === 'denied'
                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                              : 'bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)]'
                          }`}
                        >
                          {cameraPerm === 'granted'
                            ? t(lang, 'permAllowed')
                            : cameraPerm === 'denied'
                            ? t(lang, 'permBlocked')
                            : t(lang, 'allowBtn')}
                        </button>
                      </div>

                      <div className="pt-2.5 border-t border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Mic className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {t(lang, 'permMic')}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {micPerm === 'granted'
                                ? t(lang, 'permAllowed')
                                : micPerm === 'denied'
                                ? t(lang, 'permBlocked')
                                : t(lang, 'permAsk')}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={micPerm === 'granted'}
                          onClick={() => void handleRequestDevicePermission('microphone')}
                          className={`min-h-[32px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                            micPerm === 'granted'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                              : micPerm === 'denied'
                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                              : 'bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)]'
                          }`}
                        >
                          {micPerm === 'granted'
                            ? t(lang, 'permAllowed')
                            : micPerm === 'denied'
                            ? t(lang, 'permBlocked')
                            : t(lang, 'allowBtn')}
                        </button>
                      </div>

                      <div className="pt-2.5 border-t border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <HardDrive className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {t(lang, 'permStorage')}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular">
                              {storageInfo.usedMb} MB / {storageInfo.quotaMb}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {storageInfo.persisted !== true && (
                            <button
                              type="button"
                              onClick={() => void handleRequestStoragePersist()}
                              className="min-h-[32px] px-2.5 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-[11px] font-semibold whitespace-nowrap"
                            >
                              {t(lang, 'enablePersistenceBtn')}
                            </button>
                          )}
                          {storageInfo.persisted === true && (
                            <span className="min-h-[32px] px-2.5 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[11px] font-semibold inline-flex items-center">
                              {t(lang, 'persistentActiveBtn')}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleClearAppCache()}
                            className="min-h-[32px] px-2.5 rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#0f131c] hover:bg-slate-100 dark:hover:bg-[#181e2c] text-[11px] font-semibold text-slate-700 dark:text-slate-100 whitespace-nowrap"
                          >
                            {t(lang, 'clearCacheBtn')}
                          </button>
                        </div>
                      </div>
                      {cacheNotice && (
                        <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                          ✓ {cacheNotice}
                        </p>
                      )}
                    </div>
                  </div>
                  </div>
                  )}

                  {settingsSection === 'privacy' && (
                  <div className="space-y-4">
                  {/* Privacy & Chat Behavior */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {t(lang, 'privacySection')}
                    </div>

                    <div className="p-3.5 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] space-y-3.5">
                      {/* Show / Hide Gmail */}
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <Mail
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              showGmail ? 'text-[var(--looply-accent-text)]' : 'text-slate-400'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {t(lang, 'showGmailLabel')}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {t(lang, 'showGmailHint')}
                            </div>
                          </div>
                        </div>
                        <AnimatedSwitch
                          checked={showGmail}
                          onToggle={() => setShowGmail((v) => !v)}
                          label={t(lang, 'showGmailLabel')}
                        />
                      </div>

                      {/* Online & Last Seen Audience Control */}
                      <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08] space-y-2">
                        <div className="flex items-start gap-2.5">
                          {onlineVisibility !== 'nobody' ? (
                            <Eye className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                          ) : (
                            <EyeOff className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {t(lang, 'onlineVisibilityLabel')}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {t(lang, 'onlineVisibilityHint')}
                            </div>
                          </div>
                        </div>
                        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white dark:bg-[#0b0e15] border border-slate-200/80 dark:border-white/[0.08]">
                          {(
                            [
                              { id: 'everyone' as const, label: t(lang, 'visEveryone') },
                              { id: 'contacts' as const, label: t(lang, 'visContacts') },
                              { id: 'nobody' as const, label: t(lang, 'visNobody') },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setOnlineVisibility(opt.id)}
                              className={`min-h-[34px] px-2 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                onlineVisibility === opt.id
                                  ? 'bg-[var(--looply-accent)] text-[var(--looply-accent-fg)] shadow-sm'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <CheckCheck
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              readReceiptsEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {t(lang, 'readReceiptsLabel')}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {t(lang, 'readReceiptsHint')}
                            </div>
                          </div>
                        </div>
                        <AnimatedSwitch
                          checked={readReceiptsEnabled}
                          onToggle={() => setReadReceiptsEnabled((v) => !v)}
                          label={t(lang, 'readReceiptsLabel')}
                        />
                      </div>

                      <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <Search
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              searchable ? 'text-[var(--looply-accent-text)]' : 'text-slate-400'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {t(lang, 'searchableLabel')}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {t(lang, 'searchableHint')}
                            </div>
                          </div>
                        </div>
                        <AnimatedSwitch
                          checked={searchable}
                          onToggle={() => setSearchable((v) => !v)}
                          label={t(lang, 'searchableLabel')}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Security & App Lock (4-Digit PIN) */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {t(lang, 'securitySectionTitle')}
                    </div>

                    <div className="p-3.5 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <KeyRound
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              appLockConfig?.enabled
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-400'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {t(lang, 'appLockLabel')}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {t(lang, 'appLockHint')}
                            </div>
                          </div>
                        </div>
                        {!showPinEditor && !appLockConfig?.enabled && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowPinEditor(true);
                              setPinError('');
                            }}
                            className="min-h-[34px] px-3 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                          >
                            {t(lang, 'appLockSetBtn')}
                          </button>
                        )}
                      </div>

                      {appLockConfig?.enabled && !showPinEditor && (
                        <div className="space-y-2.5 pt-2.5 border-t border-slate-200/80 dark:border-white/[0.08]">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onLockAppNow();
                              }}
                              className="min-h-[36px] px-3 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <Lock className="w-3.5 h-3.5" />
                              <span>{t(lang, 'appLockNowBtn')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setShowPinEditor(true);
                                setPinDraft('');
                                setPinError('');
                              }}
                              className="min-h-[36px] px-3 rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#0f131c] text-slate-700 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#181e2c] text-xs font-semibold whitespace-nowrap"
                            >
                              {t(lang, 'appLockChangeBtn')}
                            </button>
                            <button
                              type="button"
                              onClick={handleDisablePin}
                              className="min-h-[36px] px-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 hover:bg-rose-100 text-xs font-semibold whitespace-nowrap"
                            >
                              {t(lang, 'appLockDisableBtn')}
                            </button>
                          </div>

                          <div className="space-y-1.5">
                            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              {t(lang, 'appLockAutoDelayLabel')}
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
                              {(
                                [
                                  { val: 0 as const, key: 'autoLockImmediate' },
                                  { val: 1 as const, key: 'autoLock1m' },
                                  { val: 5 as const, key: 'autoLock5m' },
                                  { val: 15 as const, key: 'autoLock15m' },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.val}
                                  type="button"
                                  onClick={() => handleDelayChange(opt.val)}
                                  className={`min-h-[34px] px-2 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                                    autoLockMinutes === opt.val
                                      ? 'bg-[var(--looply-accent)] text-[var(--looply-accent-fg)] border-[var(--looply-accent)]'
                                      : 'bg-white dark:bg-[#0f131c] border-slate-200/80 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {t(lang, opt.key)}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}

                      {showPinEditor && (
                        <div className="space-y-2.5 pt-2.5 border-t border-slate-200/80 dark:border-white/[0.08]">
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                            {t(lang, 'enterNewPinTitle')}
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="password"
                              inputMode="numeric"
                              maxLength={4}
                              value={pinDraft}
                              onChange={(e) => {
                                setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4));
                                setPinError('');
                              }}
                              placeholder={t(lang, 'confirmNewPinPlaceholder')}
                              className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#0b0e15] border border-slate-200/80 dark:border-white/[0.08] text-sm font-mono-tabular tracking-widest text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]"
                            />
                            <button
                              type="button"
                              disabled={pinSaving || pinDraft.length !== 4}
                              onClick={() => void handleSavePin()}
                              className="min-h-[40px] px-3.5 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-45 text-[var(--looply-accent-fg)] text-xs font-semibold whitespace-nowrap shrink-0"
                            >
                              {pinSaving ? t(lang, 'saving') : t(lang, 'savePinBtn')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setShowPinEditor(false);
                                setPinDraft('');
                                setPinError('');
                              }}
                              className="min-h-[40px] px-2.5 rounded-xl text-xs font-medium text-slate-500 hover:text-slate-700 dark:text-slate-400"
                            >
                              {t(lang, 'cancel')}
                            </button>
                          </div>
                          {pinError && (
                            <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                              {pinError}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Blocked Contacts */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {t(lang, 'blockedUsersTitle')}
                    </div>

                    <div className="p-3.5 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] space-y-2">
                      {blockedUids.length === 0 ? (
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <Ban className="w-4 h-4 shrink-0 text-slate-400" />
                          <span>{t(lang, 'noBlockedUsers')}</span>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {blockedUids.map((bUid) => {
                            const prof = peerProfiles[bUid];
                            return (
                              <div
                                key={bUid}
                                className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-white dark:bg-[#0f131c] border border-slate-200/80 dark:border-white/[0.08]"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <UserAvatar
                                    name={prof?.displayName || 'User'}
                                    photoUrl={prof?.photoUrl}
                                    size="sm"
                                    ringColorClass="ring-white dark:ring-[#0f131c]"
                                  />
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                      {prof?.displayName || `${bUid.slice(0, 10)}...`}
                                    </div>
                                    {prof?.maskedEmail && (
                                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate font-mono-tabular">
                                        {prof.maskedEmail}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  disabled={unblockingUid === bUid}
                                  onClick={async () => {
                                    setUnblockingUid(bUid);
                                    try {
                                      await onUnblockUser(bUid);
                                    } finally {
                                      setUnblockingUid(null);
                                    }
                                  }}
                                  className="min-h-[34px] px-3 rounded-lg bg-slate-100 dark:bg-[#181e2c] hover:bg-slate-200/80 dark:hover:bg-[#1f2738] text-xs font-semibold text-slate-700 dark:text-slate-100 whitespace-nowrap shrink-0"
                                >
                                  {unblockingUid === bUid ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    t(lang, 'unblockUserBtn')
                                  )}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Legal & Privacy Policy Link */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {t(lang, 'legalSectionTitle')}
                    </div>

                    {(() => {
                      const privacyUrl = `${getPublicAppOrigin()}/?policy=privacy`;
                      return (
                        <div className="p-3.5 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] space-y-2.5">
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <span className="w-8 h-8 rounded-xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] text-[var(--looply-accent-text)] flex items-center justify-center shrink-0">
                                <ShieldCheck className="w-4 h-4" />
                              </span>
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                  {t(lang, 'privacyPolicyLinkTitle')}
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {t(lang, 'privacyPolicyLinkDesc')}
                                </p>
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 text-[10px] font-semibold whitespace-nowrap shrink-0">
                              {t(lang, 'encryptionActiveBadge')}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 p-2 rounded-xl bg-white dark:bg-[#0b0e15] border border-slate-200/80 dark:border-white/[0.08]">
                            <a
                              href={privacyUrl}
                              onClick={(e) => {
                                e.preventDefault();
                                onOpenLegalModal('privacy');
                              }}
                              className="flex-1 min-w-0 text-[11px] font-mono-tabular text-[var(--looply-accent-text)] hover:underline truncate"
                            >
                              {privacyUrl}
                            </a>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(privacyUrl).catch(() => {});
                                setCopiedPrivacyUrl(true);
                                window.setTimeout(() => setCopiedPrivacyUrl(false), 1800);
                              }}
                              className="min-h-[30px] px-2.5 rounded-lg border border-slate-200/80 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-[#181e2c] text-[11px] font-semibold text-slate-700 dark:text-slate-100 flex items-center gap-1 whitespace-nowrap shrink-0"
                            >
                              {copiedPrivacyUrl ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-500" />
                                  <span>{t(lang, 'copied')}</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>{t(lang, 'copyPolicyLinkBtn')}</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenLegalModal('privacy')}
                              className="min-h-[30px] px-2.5 rounded-lg bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>{t(lang, 'openPrivacyPolicyBtn')}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { id: 'privacy' as const, label: t(lang, 'privacyPolicyTitle'), Icon: ShieldCheck },
                          { id: 'terms' as const, label: t(lang, 'termsOfServiceTitle'), Icon: Scale },
                          { id: 'safety' as const, label: t(lang, 'safetyPolicyTitle'), Icon: ShieldAlert },
                          { id: 'security' as const, label: t(lang, 'securityInfoTitle'), Icon: Lock },
                        ] as const
                      ).map((item) => {
                        const Icon = item.Icon;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => onOpenLegalModal(item.id)}
                            className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] hover:border-[var(--looply-accent-border)] text-left flex items-center gap-2 transition-colors"
                          >
                            <Icon className="w-4 h-4 text-[var(--looply-accent-text)] shrink-0" />
                            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 leading-tight line-clamp-2">
                              {item.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  </div>
                  )}
                    </>
                  )}
                </motion.div>
              )}

              {activeTab === 'account' && (
                <motion.div
                  key="tab-account"
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -8 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-4"
                >
                  <div className="p-4 rounded-2xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] flex items-start gap-3">
                    <ShieldCheck className="w-5 h-5 text-[var(--looply-accent-text)] shrink-0 mt-0.5" />
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          {t(lang, 'signedInAsLabel')}:
                        </span>
                        {isTabIsolated && (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                            {t(lang, 'tabIsolatedActiveBadge')}
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {privateInfo.email}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {t(lang, 'unifiedChatNote')}
                      </p>
                      <div className="pt-1.5 flex flex-wrap items-center gap-2">
                        <a
                          href={buildIsolatedTabUrl()}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[34px] px-3 rounded-xl bg-white dark:bg-[#0f131c] border border-slate-200/80 dark:border-white/[0.1] hover:border-[var(--looply-accent-border)] text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-[var(--looply-accent-text)]" />
                          <span>{t(lang, 'openSecondAccountTabBtn')}</span>
                        </a>
                      </div>
                    </div>
                  </div>

                  {/* Account Security Status & Policy Compliance */}
                  <div className="p-4 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {t(lang, 'securityStatusCardTitle')}
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenLegalModal('security')}
                        className="text-[11px] font-semibold text-[var(--looply-accent-text)] hover:underline flex items-center gap-1"
                      >
                        <FileCheck2 className="w-3.5 h-3.5" />
                        <span>v{CURRENT_POLICY_VERSION}</span>
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-400">
                        <Check className="w-3.5 h-3.5" />
                        {t(lang, 'verifiedGoogleBadge')}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)]">
                        <Lock className="w-3.5 h-3.5" />
                        {t(lang, 'encryptionActiveBadge')}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-200/80 dark:bg-[#181e2c] text-slate-700 dark:text-slate-200">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {t(lang, 'strictIsolationBadge')}
                      </span>
                      {privateInfo.ageVerified18Plus && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-400">
                          <Check className="w-3.5 h-3.5" />
                          {t(lang, 'ageVerifiedBadge')}
                        </span>
                      )}
                      {privateInfo.acceptedPolicyVersion === CURRENT_POLICY_VERSION && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-[#181e2c] text-slate-700 dark:text-slate-300">
                          <FileCheck2 className="w-3.5 h-3.5" />
                          {t(lang, 'policyAcceptedBadge')}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Export My Data (JSON) */}
                  <div className="p-3.5 rounded-2xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {t(lang, 'exportDataBtn')}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {t(lang, 'exportDataHint')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onExportData}
                      className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#0f131c] border border-slate-200/80 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-[#181e2c] text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5 text-[var(--looply-accent-text)]" />
                      <span>JSON</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {onSwitchAccount && (
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.98 }}
                        onClick={onSwitchAccount}
                        className="w-full min-h-[44px] px-4 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors shadow-xs"
                      >
                        <UserPlus className="w-4 h-4 shrink-0" />
                        <span>{t(lang, 'switchAccountBtn')}</span>
                      </motion.button>
                    )}

                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.98 }}
                      onClick={onSignOut}
                      className={`${
                        onSwitchAccount ? '' : 'sm:col-span-2'
                      } w-full min-h-[44px] px-4 rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50 dark:bg-[#141924] hover:bg-slate-100 dark:hover:bg-[#181e2c] text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 flex items-center justify-center gap-2 transition-colors`}
                    >
                      <LogOut className="w-4 h-4 shrink-0" />
                      <span>{t(lang, 'signOut')}</span>
                    </motion.button>
                  </div>

                  {/* Delete Account Danger Zone */}
                  <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08] space-y-2">
                    {confirmDeleteAccount ? (
                      <motion.div
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 space-y-3"
                      >
                        <p className="text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
                          {t(lang, 'deleteAccountWarn')}
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={deletingAccount}
                            onClick={() => setConfirmDeleteAccount(false)}
                            className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#0f131c] text-xs font-medium text-slate-700 dark:text-slate-300"
                          >
                            {t(lang, 'cancel')}
                          </button>
                          <button
                            type="button"
                            disabled={deletingAccount}
                            onClick={handleDeleteAccountClick}
                            className="flex-1 min-h-[38px] px-3 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                          >
                            {deletingAccount ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                            {deletingAccount ? t(lang, 'deletingAccount') : t(lang, 'confirmDeleteAccount')}
                          </button>
                        </div>
                      </motion.div>
                    ) : (
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.98 }}
                        onClick={handleDeleteAccountClick}
                        className="w-full min-h-[44px] px-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-xs font-semibold text-rose-600 dark:text-rose-400 flex items-center justify-center gap-2 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                        {t(lang, 'deleteAccount')}
                      </motion.button>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}
          </div>

          {/* Sticky Footer Save Action */}
          {(activeTab === 'profile' ||
            (activeTab === 'settings' &&
              (settingsSection === 'theme' || settingsSection === 'privacy'))) && (
            <div className="px-6 py-4 border-t border-slate-200/80 dark:border-white/[0.08] bg-white/95 dark:bg-[#0f131c]/95 flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200/80 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#181e2c]"
              >
                {t(lang, 'cancel')}
              </button>
              <motion.button
                type="submit"
                whileTap={{ scale: 0.97 }}
                disabled={saving || photoBusy || deletingAccount}
                className="min-h-[42px] px-5 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-50 text-[var(--looply-accent-fg)] text-sm font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap shadow-sm"
              >
                {savedToast ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>{t(lang, 'copied').replace('!', '')}</span>
                  </>
                ) : saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t(lang, 'saving')}</span>
                  </>
                ) : (
                  <span>{t(lang, 'saveProfile')}</span>
                )}
              </motion.button>
            </div>
          )}
        </form>
      </motion.div>

      <CameraCaptureModal
        isOpen={avatarCameraOpen}
        mode="avatar"
        lang={lang}
        onCaptureFile={(file) => {
          setAvatarCameraOpen(false);
          setError('');
          setPendingCropBlob(file);
        }}
        onClose={() => setAvatarCameraOpen(false)}
      />

      <AvatarCropModal
        isOpen={Boolean(pendingCropBlob)}
        sourceBlob={pendingCropBlob}
        lang={lang}
        onConfirmCropped={async (croppedBlob) => {
          setPendingCropBlob(null);
          await handleAvatarFileOrCamera(croppedBlob);
        }}
        onCancel={() => setPendingCropBlob(null)}
      />

      <VersionSyncOverlay
        open={versionSyncOpen}
        lang={lang}
        progress={versionSyncProgress}
        onRetry={() => void handleStartNewVersionSync(false)}
        onForceRefresh={() => void handleStartNewVersionSync(true)}
        onClose={() => setVersionSyncOpen(false)}
      />
    </div>
  );
};
