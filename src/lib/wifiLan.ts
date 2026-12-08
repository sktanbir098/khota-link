import { LocalDirectMessage, PreparedAttachment } from '../types/chat';
import { getPublicAppOrigin } from './shareLink';

export interface WifiLanPeer {
  uid: string;
  displayName: string;
  source: 'native-lan' | 'online-wifi';
  ip?: string;
  port?: number;
  lastSeen?: number;
}

export interface LoopLyNativeBridge {
  showNotification?: (title: string, body: string, chatId: string, senderName: string) => void;
  getLanSelfInfo?: () => string;
  setLanIdentity?: (uid: string, displayName: string) => void;
  discoverLanNow?: () => void;
  getLanPeers?: () => string;
  probeLanPeer?: (hostPort: string) => string;
  sendLanPacket?: (ip: string, port: number, payloadJson: string) => string;
  getOtaInfo?: () => string;
  setOtaSyncUrl?: (url: string, liveMode: boolean) => void;
  checkOtaNow?: () => void;
  getFcmToken?: () => string;
}

export interface NativeOtaInfo {
  isNativeApk: boolean;
  version: string;
  syncUrl: string;
  liveMode: boolean;
  lastCheckedAt?: number;
  status?: string;
}

export function getLoopLyBridge(): LoopLyNativeBridge | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { LoopLyAndroid?: LoopLyNativeBridge };
  return w.LoopLyAndroid || null;
}

export function isNativeApkRuntime(): boolean {
  return Boolean(getLoopLyBridge());
}

export function getNativeOtaInfo(): NativeOtaInfo {
  const bridge = getLoopLyBridge();
  if (!bridge?.getOtaInfo) {
    return {
      isNativeApk: Boolean(bridge),
      version: 'web',
      syncUrl: '',
      liveMode: false,
    };
  }
  try {
    const parsed = JSON.parse(bridge.getOtaInfo()) as Partial<NativeOtaInfo>;
    return {
      isNativeApk: true,
      version: parsed.version || '1.0.0',
      syncUrl: parsed.syncUrl || '',
      liveMode: Boolean(parsed.liveMode),
      lastCheckedAt: parsed.lastCheckedAt,
      status: parsed.status || '',
    };
  } catch {
    return {
      isNativeApk: true,
      version: '1.0.0',
      syncUrl: '',
      liveMode: false,
    };
  }
}

export function getLanSelfInfo(): { supported: boolean; ip: string; port: number; uid: string; displayName: string } {
  const bridge = getLoopLyBridge();
  if (!bridge?.getLanSelfInfo) {
    return { supported: false, ip: '', port: 43823, uid: '', displayName: '' };
  }
  try {
    const parsed = JSON.parse(bridge.getLanSelfInfo()) as {
      supported?: boolean;
      ip?: string;
      port?: number;
      uid?: string;
      displayName?: string;
    };
    return {
      supported: Boolean(parsed.supported),
      ip: parsed.ip || '',
      port: parsed.port || 43823,
      uid: parsed.uid || '',
      displayName: parsed.displayName || '',
    };
  } catch {
    return { supported: false, ip: '', port: 43823, uid: '', displayName: '' };
  }
}

export function getOrCreateLocalWifiUid(): string {
  if (typeof window === 'undefined') return `wifi_${Date.now()}`;
  const existing = localStorage.getItem('kl_wifi_uid');
  if (existing && /^[a-zA-Z0-9_-]{4,48}$/.test(existing)) return existing;
  const fresh = `wl_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
  localStorage.setItem('kl_wifi_uid', fresh);
  return fresh;
}

export interface WifiLanSession {
  myUid: string;
  myIp: string;
  myPort: number;
  nativeSupported: boolean;
  updateIdentity: (displayName: string) => void;
  refreshDiscovery: () => void;
  connectManualIp: (hostPort: string) => Promise<WifiLanPeer>;
  sendText: (text: string, targetPeer?: WifiLanPeer | null) => Promise<void>;
  sendAttachment: (
    att: PreparedAttachment,
    caption?: string,
    targetPeer?: WifiLanPeer | null
  ) => Promise<void>;
  close: () => void;
}

function buildLanWebSocketUrl(uid: string, displayName: string, roomCode: string): string {
  const rawOrigin =
    typeof window !== 'undefined' && window.location.hostname !== 'localhost'
      ? window.location.origin
      : getPublicAppOrigin();
  const base = rawOrigin.replace(/^http/i, 'ws').replace(/\/+$/, '');
  const params = new URLSearchParams({
    uid,
    name: displayName.slice(0, 48) || 'Wi-Fi User',
    ...(roomCode ? { room: roomCode } : {}),
  });
  return `${base}/ws/lan?${params.toString()}`;
}

export function startWifiLanSession(params: {
  uid: string;
  displayName: string;
  roomCode?: string;
  isOnline: boolean;
  onPeersChange: (peers: WifiLanPeer[]) => void;
  onWsStatusChange: (connected: boolean) => void;
  onIncomingMessage: (msg: LocalDirectMessage) => void;
}): WifiLanSession {
  const bridge = getLoopLyBridge();
  const myUid = params.uid || getOrCreateLocalWifiUid();
  let currentName = params.displayName.trim() || 'Wi-Fi User';
  const roomCode = (params.roomCode || '').trim();
  const seenIds = new Set<string>();

  const nativePeersMap = new Map<string, WifiLanPeer>();
  const wsPeersMap = new Map<string, WifiLanPeer>();

  const emitPeers = () => {
    const merged: WifiLanPeer[] = [];
    for (const p of nativePeersMap.values()) {
      if (p.uid !== myUid) merged.push(p);
    }
    for (const p of wsPeersMap.values()) {
      if (p.uid !== myUid && !nativePeersMap.has(p.uid)) {
        merged.push(p);
      }
    }
    params.onPeersChange(merged);
  };

  if (bridge?.setLanIdentity) {
    bridge.setLanIdentity(myUid, currentName);
  }
  const selfInfo = getLanSelfInfo();

  const syncNativePeers = (rawList?: unknown) => {
    let list: Array<{ uid?: string; displayName?: string; ip?: string; port?: number; lastSeen?: number }> = [];
    if (Array.isArray(rawList)) {
      list = rawList;
    } else if (bridge?.getLanPeers) {
      try {
        list = JSON.parse(bridge.getLanPeers()) as typeof list;
      } catch {
        list = [];
      }
    }
    nativePeersMap.clear();
    for (const item of list) {
      if (!item?.ip) continue;
      const peerUid = item.uid || `ip_${item.ip}`;
      nativePeersMap.set(peerUid, {
        uid: peerUid,
        displayName: item.displayName || `Device (${item.ip})`,
        source: 'native-lan',
        ip: item.ip,
        port: item.port || 43823,
        lastSeen: item.lastSeen || Date.now(),
      });
    }
    emitPeers();
  };

  const handleNativePeersEvent = (ev: Event) => {
    const detail = (ev as CustomEvent<unknown>).detail;
    syncNativePeers(detail);
  };

  const handleNativeLanMessage = (ev: Event) => {
    const pkt = (ev as CustomEvent<{
      id?: string;
      senderId?: string;
      senderName?: string;
      text?: string;
      timestamp?: number;
      attachmentType?: 'none' | 'image' | 'file';
      attachmentName?: string;
      attachmentMime?: string;
      attachmentSize?: number;
      attachmentData?: string;
    }>).detail;
    if (!pkt || !pkt.id) return;
    if (pkt.senderId === myUid || seenIds.has(pkt.id)) return;
    seenIds.add(pkt.id);
    if (seenIds.size > 400) {
      const first = seenIds.values().next().value;
      if (first) seenIds.delete(first);
    }
    params.onIncomingMessage({
      id: pkt.id,
      sender: 'peer',
      senderName: pkt.senderName || 'Wi-Fi Peer',
      text: pkt.text || '',
      transport: 'wifi',
      timestamp: pkt.timestamp || Date.now(),
      attachmentType: pkt.attachmentType || 'none',
      attachmentName: pkt.attachmentName || '',
      attachmentMime: pkt.attachmentMime || '',
      attachmentSize: pkt.attachmentSize || 0,
      attachmentData: pkt.attachmentData || '',
    });
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('looply:lan-peers', handleNativePeersEvent);
    window.addEventListener('looply:lan-message', handleNativeLanMessage);
  }

  syncNativePeers();
  bridge?.discoverLanNow?.();

  // Online Same-Wi-Fi WebSocket connection (works across Android, iOS, Desktop browsers)
  let ws: WebSocket | null = null;
  let closed = false;
  let reconnectTimer: number | null = null;

  const connectWs = () => {
    if (closed || !params.isOnline || typeof WebSocket === 'undefined') {
      params.onWsStatusChange(false);
      return;
    }
    try {
      const url = buildLanWebSocketUrl(myUid, currentName, roomCode);
      const sock = new WebSocket(url);
      ws = sock;

      sock.onopen = () => {
        if (closed) {
          sock.close();
          return;
        }
        params.onWsStatusChange(true);
      };

      sock.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string;
            peers?: Array<{ uid: string; displayName: string }>;
            id?: string;
            senderId?: string;
            senderName?: string;
            text?: string;
            timestamp?: number;
            attachmentType?: 'none' | 'image' | 'file';
            attachmentName?: string;
            attachmentMime?: string;
            attachmentSize?: number;
            attachmentData?: string;
          };
          if (msg.type === 'lan-peers' && Array.isArray(msg.peers)) {
            wsPeersMap.clear();
            for (const p of msg.peers) {
              if (p.uid && p.uid !== myUid) {
                wsPeersMap.set(p.uid, {
                  uid: p.uid,
                  displayName: p.displayName || 'Wi-Fi Peer',
                  source: 'online-wifi',
                });
              }
            }
            emitPeers();
            return;
          }
          if (msg.type === 'lan-msg' && msg.id && msg.senderId !== myUid && !seenIds.has(msg.id)) {
            seenIds.add(msg.id);
            params.onIncomingMessage({
              id: msg.id,
              sender: 'peer',
              senderName: msg.senderName || 'Wi-Fi Peer',
              text: msg.text || '',
              transport: 'wifi',
              timestamp: msg.timestamp || Date.now(),
              attachmentType: msg.attachmentType || 'none',
              attachmentName: msg.attachmentName || '',
              attachmentMime: msg.attachmentMime || '',
              attachmentSize: msg.attachmentSize || 0,
              attachmentData: msg.attachmentData || '',
            });
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      sock.onclose = () => {
        params.onWsStatusChange(false);
        wsPeersMap.clear();
        emitPeers();
        if (!closed && params.isOnline) {
          reconnectTimer = window.setTimeout(connectWs, 3500);
        }
      };

      sock.onerror = () => {
        params.onWsStatusChange(false);
      };
    } catch {
      params.onWsStatusChange(false);
    }
  };

  if (params.isOnline) {
    connectWs();
  }

  const dispatchPacket = async (
    packet: {
      type: 'lan-msg';
      id: string;
      senderId: string;
      senderName: string;
      text: string;
      timestamp: number;
      attachmentType: 'none' | 'image' | 'file';
      attachmentName: string;
      attachmentMime: string;
      attachmentSize: number;
      attachmentData: string;
      targetUid?: string;
    },
    targetPeer?: WifiLanPeer | null
  ): Promise<void> => {
    const payloadStr = JSON.stringify(packet);
    let delivered = false;
    let lastError = '';

    // 1. Native Android LAN direct HTTP over Wi-Fi/Hotspot (works 100% offline & online)
    if (bridge?.sendLanPacket) {
      const nativeTargets = targetPeer?.source === 'native-lan' && targetPeer.ip
        ? [targetPeer]
        : Array.from(nativePeersMap.values()).filter((p) => Boolean(p.ip));

      for (const peer of nativeTargets) {
        if (!peer.ip) continue;
        try {
          const resRaw = bridge.sendLanPacket(peer.ip, peer.port || 43823, payloadStr);
          const res = JSON.parse(resRaw || '{}') as { ok?: boolean; error?: string };
          if (res.ok) {
            delivered = true;
          } else if (res.error) {
            lastError = res.error;
          }
        } catch (err) {
          lastError = err instanceof Error ? err.message : 'LAN send failed';
        }
      }
    }

    // 2. Online Same-Wi-Fi WebSocket relay (cross-platform browsers & online peers)
    if (ws && ws.readyState === WebSocket.OPEN) {
      const hasOnlinePeers =
        wsPeersMap.size > 0 || (targetPeer && targetPeer.source === 'online-wifi');
      if (hasOnlinePeers || !delivered) {
        ws.send(
          JSON.stringify({
            ...packet,
            ...(targetPeer?.uid ? { targetUid: targetPeer.uid } : {}),
          })
        );
        if (hasOnlinePeers) {
          delivered = true;
        }
      }
    }

    if (!delivered) {
      if (lastError) {
        throw new Error(lastError);
      }
      throw new Error(
        'No Wi-Fi/Hotspot peer connected yet. Connect both devices to the same Wi-Fi/Hotspot or pair using Offline Code / QR below.'
      );
    }
  };

  return {
    myUid,
    myIp: selfInfo.ip,
    myPort: selfInfo.port,
    nativeSupported: Boolean(bridge?.getLanSelfInfo),
    updateIdentity: (nextName: string) => {
      currentName = nextName.trim() || 'Wi-Fi User';
      bridge?.setLanIdentity?.(myUid, currentName);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'rename', displayName: currentName }));
      }
    },
    refreshDiscovery: () => {
      bridge?.discoverLanNow?.();
      syncNativePeers();
    },
    connectManualIp: async (hostPortRaw: string) => {
      const cleaned = hostPortRaw.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
      if (!cleaned) {
        throw new Error('Enter your friend’s Wi-Fi/Hotspot IP (e.g. 192.168.43.1).');
      }
      if (bridge?.probeLanPeer) {
        const resRaw = bridge.probeLanPeer(cleaned);
        const res = JSON.parse(resRaw || '{}') as {
          ok?: boolean;
          error?: string;
          peer?: { uid?: string; displayName?: string; ip?: string; port?: number };
        };
        if (!res.ok || !res.peer?.ip) {
          throw new Error(res.error || 'Could not reach LoopLy on that Wi-Fi IP.');
        }
        const peerObj: WifiLanPeer = {
          uid: res.peer.uid || `ip_${res.peer.ip}`,
          displayName: res.peer.displayName || `Device (${res.peer.ip})`,
          source: 'native-lan',
          ip: res.peer.ip,
          port: res.peer.port || 43823,
          lastSeen: Date.now(),
        };
        nativePeersMap.set(peerObj.uid, peerObj);
        emitPeers();
        return peerObj;
      }
      throw new Error(
        'Direct IP probing requires the LoopLy Android app. In browsers, both users connect automatically when online on the same Wi-Fi, or use Offline QR/Code.'
      );
    },
    sendText: async (text: string, targetPeer?: WifiLanPeer | null) => {
      const clean = text.trim();
      if (!clean) return;
      const id = `wf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      seenIds.add(id);
      await dispatchPacket(
        {
          type: 'lan-msg',
          id,
          senderId: myUid,
          senderName: currentName,
          text: clean,
          timestamp: Date.now(),
          attachmentType: 'none',
          attachmentName: '',
          attachmentMime: '',
          attachmentSize: 0,
          attachmentData: '',
        },
        targetPeer
      );
    },
    sendAttachment: async (
      att: PreparedAttachment,
      caption = '',
      targetPeer?: WifiLanPeer | null
    ) => {
      const id = `wfa_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      seenIds.add(id);
      await dispatchPacket(
        {
          type: 'lan-msg',
          id,
          senderId: myUid,
          senderName: currentName,
          text: caption.trim(),
          timestamp: Date.now(),
          attachmentType: att.attachmentType,
          attachmentName: att.attachmentName,
          attachmentMime: att.attachmentMime,
          attachmentSize: att.attachmentSize,
          attachmentData: att.attachmentData,
        },
        targetPeer
      );
    },
    close: () => {
      closed = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('looply:lan-peers', handleNativePeersEvent);
        window.removeEventListener('looply:lan-message', handleNativeLanMessage);
      }
      try {
        ws?.close();
      } catch {
        // Ignore
      }
      ws = null;
    },
  };
}
