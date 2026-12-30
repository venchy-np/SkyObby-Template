import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Eye,
  EyeOff,
  FolderArchive,
  KeyRound,
  MessageSquare,
  Music,
  Play,
  Radio,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Square,
  Terminal,
  Upload,
  UserCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { StreamAspectRatio, StreamConfig, StreamResolution } from '../types/desktop';
import {
  DESKTOP_OAUTH_REDIRECT_URI,
  YouTubeChatPoller,
  extractChannelId,
  extractVideoId,
  getCachedAccessToken,
  initFirebaseAuth,
  signInWithGoogle,
  signOutGoogle,
} from '../services/youtube';
import { HudSnapshot, RedeemKind } from '../game/types';
import { BGM_URL, resolveAssetUrl } from '../game/audio';
import { ALL_REDEEM_KINDS, REDEEM_META } from '../game/redeems';

const LOCAL_STORAGE_CONFIG_KEY = 'sky_obby_stream_config_local_v2';

export const DEFAULT_STREAM_STUDIO_CONFIG: StreamConfig = {
  ffmpegPath: '',
  youtubeRtmpUrl: 'rtmp://a.rtmp.youtube.com/live2',
  youtubeStreamKey: '',
  channelId: '',
  videoId: '',
  liveChatId: '',
  youtubeApiKey: '',
  oauthClientId: '',
  oauthClientSecret: '',
  oauthRefreshToken: '',
  resolution: '1280x720',
  aspectRatio: '9:16',
  fps: 30,
  videoBitrateKbps: 3500,
  audioBitrateKbps: 128,
  cpuPreset: 'ultrafast',
  captureSource: 'gamewindow',
  gameVolume: 80,
  audioEnabled: true,
  customBgmPath: '',
  customBgmName: '',
  eventCooldownSeconds: 3,
  tntEnabled: true,
  meteorEnabled: true,
  speedBoostEnabled: true,
  droneAttackEnabled: true,
  hoverBoardEnabled: true,
  jumpBoostEnabled: true,
  shieldEnabled: true,
  flyEnabled: true,
  jumpBoostMultiplier: 1.75,
};

interface StreamStudioDashboardProps {
  hud: HudSnapshot;
  isOverlay?: boolean;
  onClose?: () => void;
  onConfigChange?: (config: StreamConfig) => void;
  onStreamStateChange?: (active: boolean, config: StreamConfig) => void;
  onTriggerRedeem: (kind: RedeemKind, username: string, avatarUrl?: string) => void;
}

interface ChatLogEntry {
  id: string;
  timestamp: string;
  username: string;
  command: RedeemKind | null;
  message: string;
}

const EVENT_TOGGLE_META: Array<{
  kind: RedeemKind;
  key: keyof StreamConfig;
  desc: string;
  tag?: string;
}> = [
  { kind: 'tnt', key: 'tntEnabled', desc: 'Drops a TNT block ahead with knockback blast.' },
  { kind: 'meteor', key: 'meteorEnabled', desc: 'Streaks a meteor from the sky onto the path ahead.' },
  { kind: 'speedboost', key: 'speedBoostEnabled', desc: 'Faster movement and jump arcs for 8 seconds.' },
  { kind: 'hoverboard', key: 'hoverBoardEnabled', desc: 'Smooth neon hoverboard glide for 10 seconds.' },
  { kind: 'drone', key: 'droneAttackEnabled', desc: 'Drone swoops in, locks on, and fires a shockwave.' },
  { kind: 'jumpboost', key: 'jumpBoostEnabled', desc: 'Higher arcs that skip 1-2 platforms ahead.' },
  {
    kind: 'shield',
    key: 'shieldEnabled',
    desc: 'Blocks and deflects explosions. Can be triggered during any event.',
    tag: 'Anytime',
  },
  {
    kind: 'fly',
    key: 'flyEnabled',
    desc: 'Iron Man flight for 5 seconds, then lands smoothly on a platform.',
  },
];

function computeDims(res: StreamResolution, ratio: StreamAspectRatio = '9:16') {
  const [a, b] = res.split('x').map(Number);
  const longSide = Math.max(a || 1280, b || 720);
  const shortSide = Math.min(a || 1280, b || 720);
  if (ratio === '9:16') return { w: shortSide, h: longSide, label: `${shortSide}×${longSide}`, mode: 'Shorts' };
  if (ratio === '1:1') return { w: shortSide, h: shortSide, label: `${shortSide}×${shortSide}`, mode: 'Square' };
  return { w: longSide, h: shortSide, label: `${longSide}×${shortSide}`, mode: 'Landscape' };
}

export function StreamStudioDashboard({
  hud,
  isOverlay = false,
  onClose,
  onConfigChange,
  onStreamStateChange,
  onTriggerRedeem,
}: StreamStudioDashboardProps) {
  const [activeTab, setActiveTab] = useState<'ffmpeg' | 'chat' | 'game' | 'backup'>('ffmpeg');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [config, setConfig] = useState<StreamConfig>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_CONFIG_KEY);
      if (saved) return { ...DEFAULT_STREAM_STUDIO_CONFIG, ...JSON.parse(saved) };
    } catch {}
    return { ...DEFAULT_STREAM_STUDIO_CONFIG };
  });

  const [streamActive, setStreamActive] = useState(false);
  const [streamElapsed, setStreamElapsed] = useState(0);
  const [streamStats, setStreamStats] = useState<{ frames: number; kbps: number }>({ frames: 0, kbps: 0 });
  const [showStreamKey, setShowStreamKey] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [showClientSecret, setShowClientSecret] = useState(false);
  const [showRefreshToken, setShowRefreshToken] = useState(false);
  const [redirectCopied, setRedirectCopied] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusKind, setStatusKind] = useState<'info' | 'success' | 'error'>('info');

  const [ffmpegStatus, setFfmpegStatus] = useState<{
    available: boolean;
    source: string;
    binaryPath: string | null;
    version: string | null;
  }>({
    available: false,
    source: 'missing',
    binaryPath: null,
    version: null,
  });

  const [authUser, setAuthUser] = useState<any>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [chatState, setChatState] = useState<'idle' | 'resolving' | 'polling' | 'error'>('idle');
  const [chatStatusText, setChatStatusText] = useState('Not connected');
  const [chatLogs, setChatLogs] = useState<ChatLogEntry[]>([]);
  const [testUsername, setTestUsername] = useState('SkyRunnerYT');
  const [bgmPreviewing, setBgmPreviewing] = useState(false);
  const [webPreviewBgmUrl, setWebPreviewBgmUrl] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const webPreviewUrlRef = useRef<string | null>(null);

  const [consoleLogs, setConsoleLogs] = useState<string[]>([
    '[Ready] Config saves locally on your device. Headless mode runs the game offscreen while live.',
  ]);

  const pollerRef = useRef<YouTubeChatPoller | null>(null);
  const configRef = useRef<StreamConfig>(config);
  configRef.current = config;
  const isDesktop = typeof window !== 'undefined' && Boolean(window.desktopAPI);

  const dims = computeDims(config.resolution, config.aspectRatio || '9:16');
  const hasStreamKey = config.youtubeStreamKey.trim().length > 0;
  const hasChatTarget = Boolean(
    config.videoId?.trim() ||
      config.channelId?.trim() ||
      config.liveChatId?.trim() ||
      getCachedAccessToken(),
  );
  const hasChatAuth = Boolean(
    config.youtubeApiKey?.trim() ||
      config.oauthRefreshToken?.trim() ||
      getCachedAccessToken(),
  );
  const extractedVideo = config.videoId ? extractVideoId(config.videoId) : '';
  const extractedChannel = config.channelId ? extractChannelId(config.channelId) : '';
  const enabledCount = EVENT_TOGGLE_META.filter((item) => {
    const val = config[item.key];
    return val === undefined ? true : Boolean(val);
  }).length;

  const isEventEnabled = (kind: RedeemKind, cfg: StreamConfig): boolean => {
    const entry = EVENT_TOGGLE_META.find((e) => e.kind === kind);
    if (!entry) return true;
    const val = cfg[entry.key];
    return val === undefined ? true : Boolean(val);
  };

  const persistLocal = (updated: StreamConfig) => {
    setConfig(updated);
    onConfigChange?.(updated);
    try {
      localStorage.setItem(LOCAL_STORAGE_CONFIG_KEY, JSON.stringify(updated));
    } catch {}
    if (window.desktopAPI) {
      void window.desktopAPI.saveStreamConfig(updated);
    }
  };

  const addLog = (msg: string) => {
    setConsoleLogs((prev) => [...prev.slice(-120), `[${new Date().toLocaleTimeString()}] ${msg}`]);
  };

  useEffect(() => {
    const auth = initFirebaseAuth();
    if (auth) setAuthUser(auth.currentUser);

    let unsubscribeStatus: (() => void) | undefined;

    if (window.desktopAPI) {
      window.desktopAPI.loadStreamConfig().then((loaded) => {
        if (loaded && Object.keys(loaded).length > 0) {
          const merged = { ...DEFAULT_STREAM_STUDIO_CONFIG, ...loaded };
          setConfig(merged);
          onConfigChange?.(merged);
        }
      });
      window.desktopAPI.getFfmpegStatus().then((status) => {
        setFfmpegStatus(status);
        if (status.available) {
          addLog(`FFmpeg detected (${status.source}): ${status.version || status.binaryPath}`);
        }
      });
      if (window.desktopAPI.onStreamStatus) {
        unsubscribeStatus = window.desktopAPI.onStreamStatus((event) => {
          if (typeof event.framesSent === 'number') {
            setStreamStats({ frames: event.framesSent, kbps: event.kbps ?? 0 });
          }
          addLog(event.message);
          if (!event.active) {
            setStreamActive(false);
            setStreamStats({ frames: 0, kbps: 0 });
            setStatusKind(event.level === 'error' ? 'error' : 'info');
            setStatusMessage(event.message);
            onStreamStateChange?.(false, configRef.current);
          } else if (event.level === 'info') {
            setStatusKind('success');
            setStatusMessage(event.message);
          }
        });
      }
    }
    return () => {
      unsubscribeStatus?.();
      pollerRef.current?.stop();
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
      if (webPreviewUrlRef.current) {
        URL.revokeObjectURL(webPreviewUrlRef.current);
        webPreviewUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const audio = previewAudioRef.current;
    if (!audio) return;
    const enabled = config.audioEnabled !== false;
    const vol = Math.max(0, Math.min(1, Number(config.gameVolume ?? 80) / 100));
    audio.muted = !enabled;
    audio.volume = enabled ? vol : 0;
  }, [config.audioEnabled, config.gameVolume]);

  useEffect(() => {
    if (!streamActive) {
      setStreamElapsed(0);
      return;
    }
    const timer = setInterval(() => setStreamElapsed((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [streamActive]);

  const formatTime = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const handleCopyRedirectUri = async () => {
    try {
      await navigator.clipboard.writeText(DESKTOP_OAUTH_REDIRECT_URI);
      setRedirectCopied(true);
      window.setTimeout(() => setRedirectCopied(false), 1800);
    } catch {}
  };

  const stopBgmPreview = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
    }
    setBgmPreviewing(false);
  };

  const handleToggleBgmPreview = () => {
    if (bgmPreviewing) {
      stopBgmPreview();
      return;
    }
    const desktopFileSrc =
      isDesktop && config.customBgmPath?.trim()
        ? `file://${encodeURI(config.customBgmPath.trim())}`
        : null;
    const src = webPreviewBgmUrl || desktopFileSrc || resolveAssetUrl(BGM_URL);
    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio();
      previewAudioRef.current.loop = true;
    }
    const audio = previewAudioRef.current;
    if (audio.src !== src) {
      audio.src = src;
    }
    const enabled = config.audioEnabled !== false;
    const vol = Math.max(0, Math.min(1, Number(config.gameVolume ?? 80) / 100));
    audio.muted = !enabled;
    audio.volume = enabled ? vol : 0;
    audio
      .play()
      .then(() => setBgmPreviewing(true))
      .catch(() => {
        setStatusKind('info');
        setStatusMessage('Audio preview blocked by browser or unsupported local file codec.');
      });
  };

  const handleSelectBgmNative = async () => {
    if (!window.desktopAPI?.selectBgmFile) return;
    const res = await window.desktopAPI.selectBgmFile();
    if (res.ok && res.path) {
      stopBgmPreview();
      persistLocal({
        ...config,
        customBgmPath: res.path,
        customBgmName: res.name || res.path.split(/[\\/]/).pop() || 'custom.mp3',
        audioEnabled: true,
      });
      setStatusKind('success');
      setStatusMessage(
        streamActive
          ? `BGM changed to ${res.name}. Restart stream to send the new track.`
          : `BGM changed to ${res.name}.`,
      );
      addLog(`BGM set to: ${res.name}`);
    }
  };

  const handleSelectBgmWeb = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopBgmPreview();
    if (webPreviewUrlRef.current) {
      URL.revokeObjectURL(webPreviewUrlRef.current);
    }
    const objectUrl = URL.createObjectURL(file);
    webPreviewUrlRef.current = objectUrl;
    setWebPreviewBgmUrl(objectUrl);
    persistLocal({
      ...config,
      customBgmName: file.name,
      audioEnabled: true,
    });
    setStatusKind('success');
    setStatusMessage(`Selected ${file.name} for preview. On the desktop .AppImage, pick your .mp3 file to stream it to YouTube.`);
    addLog(`Preview BGM selected: ${file.name}`);
    e.target.value = '';
  };

  const handleResetBgmDefault = () => {
    stopBgmPreview();
    if (webPreviewUrlRef.current) {
      URL.revokeObjectURL(webPreviewUrlRef.current);
      webPreviewUrlRef.current = null;
    }
    setWebPreviewBgmUrl(null);
    persistLocal({
      ...config,
      customBgmPath: '',
      customBgmName: '',
    });
    setStatusKind('info');
    setStatusMessage(
      streamActive
        ? 'Reset to default BGM. Restart stream to apply live.'
        : 'Reset to default background music.',
    );
    addLog('BGM reset to default track.');
  };

  const handleDesktopOAuthAuthorize = async () => {
    if (!window.desktopAPI?.startDesktopOAuth) {
      await handleGoogleSignIn();
      return;
    }
    const clientId = config.oauthClientId?.trim() || '';
    const clientSecret = config.oauthClientSecret?.trim() || '';
    if (!clientId || !clientSecret) {
      setStatusKind('error');
      setStatusMessage('Enter both OAuth Client ID and OAuth Client Secret before authorizing.');
      return;
    }
    setAuthLoading(true);
    setStatusKind('info');
    setStatusMessage('Opening system browser for Google OAuth authorization...');
    addLog('Starting desktop OAuth loopback server on http://127.0.0.1:3000/auth/callback');
    try {
      const res = await window.desktopAPI.startDesktopOAuth({ clientId, clientSecret });
      if (res.ok && res.accessToken) {
        try {
          sessionStorage.setItem('sky_obby_yt_token', res.accessToken);
        } catch {}
        if (res.refreshToken) {
          persistLocal({ ...config, oauthRefreshToken: res.refreshToken });
        }
        setAuthUser({ displayName: 'YouTube OAuth Authorized' });
        setStatusKind('success');
        setStatusMessage(
          res.refreshToken
            ? 'YouTube OAuth authorized! Refresh token saved locally for headless restarts.'
            : 'YouTube OAuth authorized!',
        );
        addLog('Desktop OAuth authorized successfully.');
      } else {
        setStatusKind('error');
        setStatusMessage(res.error || 'OAuth authorization failed.');
        addLog(`OAuth error: ${res.error || 'failed'}`);
      }
    } catch (err: any) {
      setStatusKind('error');
      setStatusMessage(err?.message || 'OAuth error');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    setStatusKind('info');
    setStatusMessage('Opening Google OAuth...');
    try {
      const res = await signInWithGoogle();
      if (res.ok && res.user) {
        setAuthUser(res.user);
        setStatusKind('success');
        setStatusMessage(`Signed in as ${res.user.displayName || res.user.email}`);
        addLog(`OAuth connected: ${res.user.displayName || res.user.email}`);
      } else {
        setStatusKind('error');
        setStatusMessage(res.error || 'Google Sign-In failed or canceled.');
      }
    } catch (err: any) {
      setStatusKind('error');
      setStatusMessage(err?.message || 'OAuth error');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await signOutGoogle();
    setAuthUser(null);
    persistLocal({ ...config, oauthRefreshToken: '' });
    setStatusKind('info');
    setStatusMessage('Cleared OAuth session and refresh token.');
    addLog('OAuth session cleared.');
  };

  const startChatPoller = async (cfg: StreamConfig) => {
    pollerRef.current?.stop();
    let token = getCachedAccessToken();

    // Auto-refresh desktop OAuth token silently when refresh token is saved
    if (
      !token &&
      window.desktopAPI?.refreshDesktopOAuth &&
      cfg.oauthClientId?.trim() &&
      cfg.oauthClientSecret?.trim() &&
      cfg.oauthRefreshToken?.trim()
    ) {
      addLog('Refreshing Google OAuth access token...');
      const refreshed = await window.desktopAPI.refreshDesktopOAuth({
        clientId: cfg.oauthClientId.trim(),
        clientSecret: cfg.oauthClientSecret.trim(),
        refreshToken: cfg.oauthRefreshToken.trim(),
      });
      if (refreshed.ok && refreshed.accessToken) {
        token = refreshed.accessToken;
        try {
          sessionStorage.setItem('sky_obby_yt_token', token);
        } catch {}
        addLog('OAuth access token refreshed.');
      } else {
        addLog(`OAuth refresh skipped: ${refreshed.error || 'unknown error'}`);
      }
    }

    const poller = new YouTubeChatPoller({
      apiKey: cfg.youtubeApiKey || undefined,
      channelId: cfg.channelId || undefined,
      videoId: cfg.videoId || undefined,
      liveChatId: cfg.liveChatId || undefined,
      accessToken: token || undefined,
      onCommand: (kind, username, messageText, avatarUrl) => {
        if (!isEventEnabled(kind, configRef.current)) {
          addLog(`[Ignored] @${username} sent ${REDEEM_META[kind].command} (disabled)`);
          return;
        }
        addLog(`[Chat] @${username} -> ${REDEEM_META[kind].label}`);
        setChatLogs((prev) => [
          {
            id: String(Date.now() + Math.random()),
            timestamp: new Date().toLocaleTimeString(),
            username,
            command: kind,
            message: messageText,
          },
          ...prev.slice(0, 50),
        ]);
        onTriggerRedeem(kind, username, avatarUrl);
      },
      onStatusChange: (s) => {
        setChatState(s.state);
        setChatStatusText(s.message);
        addLog(`[Chat] ${s.message}`);
      },
    });
    pollerRef.current = poller;
    await poller.start();
  };

  const handleToggleChatPoller = async () => {
    if (chatState === 'polling' || chatState === 'resolving') {
      pollerRef.current?.stop();
      setChatState('idle');
      setChatStatusText('Disconnected');
      addLog('Live chat listener stopped.');
      return;
    }
    await startChatPoller(config);
  };

  const handleStartStream = async () => {
    if (!config.youtubeStreamKey.trim()) {
      setActiveTab('ffmpeg');
      setStatusKind('error');
      setStatusMessage('Paste your YouTube Stream Key before starting the stream.');
      return;
    }
    persistLocal(config);
    setStatusKind('info');
    setStatusMessage(`Starting FFmpeg (${dims.label} @ ${config.fps}fps)...`);
    addLog(`Starting FFmpeg -> ${config.youtubeRtmpUrl} (${dims.label}, ${config.fps}fps, ${config.cpuPreset || 'ultrafast'})`);

    if (window.desktopAPI) {
      const res = await window.desktopAPI.startLivestream(config);
      if (res.ok) {
        setStreamActive(true);
        setStatusKind('success');
        setStatusMessage(res.message);
        addLog(res.message);
        onStreamStateChange?.(true, config);
      } else {
        setStreamActive(false);
        setStatusKind('error');
        setStatusMessage(res.message);
        addLog(`Encoder error: ${res.message}`);
      }
    } else {
      setStreamActive(true);
      setStatusKind('info');
      setStatusMessage('Preview simulation running. Launch the desktop .AppImage to stream via real FFmpeg.');
      addLog('Stream preview simulation started.');
      onStreamStateChange?.(true, config);
    }
  };

  const handleStopStream = async () => {
    if (window.desktopAPI) {
      const res = await window.desktopAPI.stopLivestream();
      setStatusKind('info');
      setStatusMessage(res.message);
      addLog(res.message);
    } else {
      setStatusKind('info');
      setStatusMessage('Stream simulation stopped.');
      addLog('Stream simulation stopped.');
    }
    setStreamActive(false);
    onStreamStateChange?.(false, config);
  };

  const handleSaveAndRun = async () => {
    persistLocal(config);
    if (hasChatTarget && hasChatAuth && chatState !== 'polling') {
      void startChatPoller(config);
    }
    await handleStartStream();
  };

  const handleBackup = async () => {
    if (window.desktopAPI) {
      const res = await window.desktopAPI.backupConfig();
      setStatusKind(res.ok ? 'success' : 'error');
      setStatusMessage(res.message);
      addLog(`Backup: ${res.message}`);
      return;
    }
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(config, null, 2));
    const anchor = document.createElement('a');
    anchor.setAttribute('href', dataStr);
    anchor.setAttribute('download', 'sky_obby_stream_config.json');
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setStatusKind('success');
    setStatusMessage('Backup downloaded as sky_obby_stream_config.json.');
    addLog('Exported JSON config backup.');
  };

  const handleRestoreNative = async () => {
    if (!window.desktopAPI) return;
    const res = await window.desktopAPI.restoreConfig();
    if (res.ok && res.config) {
      const merged = { ...DEFAULT_STREAM_STUDIO_CONFIG, ...res.config };
      persistLocal(merged);
    }
    setStatusKind(res.ok ? 'success' : 'error');
    setStatusMessage(res.message);
    addLog(`Restore: ${res.message}`);
  };

  const handleRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target?.result || '{}'));
        const merged = { ...DEFAULT_STREAM_STUDIO_CONFIG, ...parsed };
        persistLocal(merged);
        setStatusKind('success');
        setStatusMessage('Settings restored from JSON backup.');
        addLog('Restored config from JSON file.');
      } catch {
        setStatusKind('error');
        setStatusMessage('Invalid JSON backup file.');
      }
    };
    reader.readAsText(file);
  };

  const handleSimulate = (kind: RedeemKind) => {
    const user = testUsername.trim() || 'Viewer';
    if (!isEventEnabled(kind, config)) {
      setStatusKind('error');
      setStatusMessage(`${REDEEM_META[kind].label} is disabled in Events & Rules.`);
      return;
    }
    addLog(`[Test] @${user}: ${REDEEM_META[kind].command}`);
    setChatLogs((prev) => [
      {
        id: String(Date.now() + Math.random()),
        timestamp: new Date().toLocaleTimeString(),
        username: user,
        command: kind,
        message: REDEEM_META[kind].command,
      },
      ...prev.slice(0, 50),
    ]);
    onTriggerRedeem(kind, user);
  };

  const chatReady = chatState === 'polling' || (hasChatTarget && hasChatAuth);

  return (
    <div
      className={`flex flex-col bg-[#0b1120] text-slate-100 select-none overflow-hidden ${
        isOverlay
          ? 'fixed inset-0 z-40 bg-[#0b1120]/96 backdrop-blur-md'
          : 'h-full w-full'
      }`}
    >
      {/* Top Broadcast Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-slate-900/95 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
            <Radio className="h-4.5 w-4.5" />
          </div>
          <div>
            <h1 className="font-display text-base font-bold text-white leading-tight">
              Sky Obby Stream Studio
            </h1>
            <p className="text-[11px] text-slate-400">
              {dims.label} {dims.mode} · {config.fps} fps · Auto-saved locally
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold tracking-wide ${
              streamActive
                ? 'border-emerald-500/40 bg-emerald-950/60 text-emerald-300'
                : 'border-slate-800 bg-slate-950/80 text-slate-400'
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${streamActive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'}`} />
            <span className="font-mono">
              {streamActive
                ? `LIVE ${formatTime(streamElapsed)}${streamStats.frames > 0 ? ` · ${streamStats.kbps} kbps` : ''}`
                : 'OFFLINE'}
            </span>
          </div>

          {streamActive ? (
            <button
              type="button"
              onClick={handleStopStream}
              className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-rose-500"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Stop Stream
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSaveAndRun}
              className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-emerald-500"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Save &amp; Run
            </button>
          )}

          {isOverlay && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to game preview"
              title="Back to Preview"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-slate-700/70 bg-slate-800 text-slate-300 transition-colors hover:bg-slate-700 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* Compact Readiness Checklist + Navigation Tabs */}
      <div className="border-b border-slate-800/80 bg-slate-900/60 px-4 sm:px-6">
        <div className="mx-auto flex max-w-4xl flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between">
          <nav className="flex items-center gap-1 overflow-x-auto text-xs font-semibold">
            {[
              { id: 'ffmpeg', label: 'Stream', icon: Radio },
              { id: 'chat', label: 'Chat', icon: MessageSquare },
              { id: 'game', label: `Events (${enabledCount})`, icon: Sparkles },
              { id: 'backup', label: 'Backup', icon: FolderArchive },
            ].map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as typeof activeTab)}
                  className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 transition-colors ${
                    selected
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-400 hover:bg-slate-800/90 hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {/* 3-Step Readiness Strip */}
          <div className="flex items-center gap-1.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setActiveTab('ffmpeg')}
              className={`flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 transition-colors ${
                !isDesktop || ffmpegStatus.available || config.ffmpegPath.trim()
                  ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
                  : 'border-amber-700/60 bg-amber-950/40 text-amber-300'
              }`}
              title="FFmpeg encoder status"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  !isDesktop || ffmpegStatus.available || config.ffmpegPath.trim()
                    ? 'bg-emerald-400'
                    : 'bg-amber-400'
                }`}
              />
              <span>{isDesktop ? (ffmpegStatus.available ? 'FFmpeg Ready' : 'FFmpeg Missing') : 'FFmpeg Bundled'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('ffmpeg')}
              className={`flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 transition-colors ${
                hasStreamKey
                  ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
                  : 'border-amber-700/60 bg-amber-950/40 text-amber-300'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${hasStreamKey ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              <span>{hasStreamKey ? 'Key Set' : 'Need Key'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 transition-colors ${
                chatState === 'polling'
                  ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
                  : chatReady
                    ? 'border-sky-700/60 bg-sky-950/40 text-sky-300'
                    : 'border-slate-700/80 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${chatState === 'polling' ? 'bg-emerald-400' : chatReady ? 'bg-sky-400' : 'bg-slate-500'}`} />
              <span>{chatState === 'polling' ? 'Chat Live' : chatReady ? 'Chat Ready' : 'Chat Optional'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto max-w-4xl space-y-4">
          {statusMessage && (
            <div
              role="status"
              className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                statusKind === 'success'
                  ? 'border-emerald-800/70 bg-emerald-950/50 text-emerald-200'
                  : statusKind === 'error'
                    ? 'border-rose-800/70 bg-rose-950/50 text-rose-200'
                    : 'border-sky-800/70 bg-sky-950/50 text-sky-200'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {statusKind === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <AlertCircle className={`h-4 w-4 shrink-0 ${statusKind === 'error' ? 'text-rose-400' : 'text-sky-400'}`} />
                )}
                <span className="truncate">{statusMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusMessage(null)}
                aria-label="Dismiss notification"
                className="cursor-pointer rounded p-0.5 text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* TAB 1: Stream & FFmpeg */}
          {activeTab === 'ffmpeg' && (
            <>
              {!isDesktop && (
                <div className="rounded-xl border border-sky-800/50 bg-sky-950/30 px-4 py-2.5 text-xs text-sky-200">
                  Web preview mode lets you configure and test settings. Run the built <strong>.AppImage</strong> on Linux to send real FFmpeg RTMP video to YouTube with low RAM usage.
                </div>
              )}

              {/* Card 1: Stream Destination */}
              <section className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-sm font-bold text-white">YouTube Stream Destination</h2>
                    <p className="text-[11px] text-slate-400">Copy the Stream Key from YouTube Studio → Go Live.</p>
                  </div>
                  <div className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[10px] font-semibold text-slate-300 sm:flex">
                    <Shield className="h-3 w-3 shrink-0 text-emerald-400" />
                    <span>Stored locally only</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="cfg-rtmp-url" className="text-xs font-semibold text-slate-200">
                      RTMP Server URL
                    </label>
                    <input
                      id="cfg-rtmp-url"
                      type="text"
                      value={config.youtubeRtmpUrl}
                      onChange={(e) => persistLocal({ ...config, youtubeRtmpUrl: e.target.value })}
                      className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                      placeholder="rtmp://a.rtmp.youtube.com/live2"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label htmlFor="cfg-stream-key" className="text-xs font-semibold text-slate-200">
                        Stream Key
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowStreamKey((v) => !v)}
                        className="flex cursor-pointer items-center gap-1 text-[11px] font-medium text-sky-400 hover:underline"
                      >
                        {showStreamKey ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                        {showStreamKey ? 'Hide' : 'Show'}
                      </button>
                    </div>
                    <input
                      id="cfg-stream-key"
                      type={showStreamKey ? 'text' : 'password'}
                      value={config.youtubeStreamKey}
                      onChange={(e) => persistLocal({ ...config, youtubeStreamKey: e.target.value })}
                      className={`w-full rounded-xl border bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none ${
                        hasStreamKey ? 'border-slate-700/80' : 'border-amber-600/70'
                      }`}
                      placeholder="xxxx-xxxx-xxxx-xxxx-xxxx"
                    />
                  </div>
                </div>
              </section>

              {/* Card 2: Video Quality */}
              <section className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-sm font-bold text-white">Video &amp; Performance</h2>
                    <p className="text-[11px] text-slate-400">720p · 30fps · ultrafast keeps CPU and RAM low on laptops.</p>
                  </div>
                  <span className="rounded-lg border border-slate-700/80 bg-slate-950 px-2.5 py-1 font-mono text-[11px] font-bold text-sky-300">
                    {dims.label}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
                  <div className="space-y-1.5">
                    <label htmlFor="cfg-aspect" className="text-xs font-semibold text-slate-200">
                      Orientation
                    </label>
                    <select
                      id="cfg-aspect"
                      value={config.aspectRatio || '9:16'}
                      onChange={(e) => persistLocal({ ...config, aspectRatio: e.target.value as StreamAspectRatio })}
                      className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
                    >
                      <option value="9:16">9:16 Vertical (Shorts)</option>
                      <option value="16:9">16:9 Landscape</option>
                      <option value="1:1">1:1 Square</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="cfg-resolution" className="text-xs font-semibold text-slate-200">
                      Resolution
                    </label>
                    <select
                      id="cfg-resolution"
                      value={config.resolution}
                      onChange={(e) => persistLocal({ ...config, resolution: e.target.value as StreamResolution })}
                      className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
                    >
                      <option value="854x480">480p (Lowest CPU)</option>
                      <option value="1280x720">720p HD (Recommended)</option>
                      <option value="1920x1080">1080p Full HD</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="cfg-fps" className="text-xs font-semibold text-slate-200">
                      Frame Rate
                    </label>
                    <select
                      id="cfg-fps"
                      value={config.fps}
                      onChange={(e) => persistLocal({ ...config, fps: Number(e.target.value) })}
                      className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
                    >
                      <option value={30}>30 FPS (Smooth &amp; light)</option>
                      <option value={60}>60 FPS (Higher CPU)</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="cfg-bitrate" className="text-xs font-semibold text-slate-200">
                      Video Bitrate (kbps)
                    </label>
                    <input
                      id="cfg-bitrate"
                      type="number"
                      step={250}
                      min={1000}
                      max={15000}
                      value={config.videoBitrateKbps}
                      onChange={(e) => persistLocal({ ...config, videoBitrateKbps: Number(e.target.value) })}
                      className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="cfg-preset" className="text-xs font-semibold text-slate-200">
                      CPU Preset
                    </label>
                    <select
                      id="cfg-preset"
                      value={config.cpuPreset || 'ultrafast'}
                      onChange={(e) => persistLocal({ ...config, cpuPreset: e.target.value as any })}
                      className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
                    >
                      <option value="ultrafast">Ultrafast (Lowest CPU)</option>
                      <option value="superfast">Superfast (Balanced)</option>
                      <option value="veryfast">Veryfast (Sharper)</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="cfg-audio-bitrate" className="text-xs font-semibold text-slate-200">
                      Audio Bitrate
                    </label>
                    <select
                      id="cfg-audio-bitrate"
                      value={config.audioBitrateKbps}
                      onChange={(e) => persistLocal({ ...config, audioBitrateKbps: Number(e.target.value) })}
                      className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
                    >
                      <option value={96}>96 kbps</option>
                      <option value={128}>128 kbps (Recommended)</option>
                      <option value={160}>160 kbps</option>
                      <option value={192}>192 kbps</option>
                    </select>
                  </div>
                </div>
              </section>

              {/* Card 3: Sound & Background Music */}
              <section className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
                      {config.audioEnabled !== false && (config.gameVolume ?? 80) > 0 ? (
                        <Volume2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <VolumeX className="h-4 w-4 text-slate-400" />
                      )}
                      Sound &amp; Background Music
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Looped MP3 audio encoded directly into your YouTube stream.
                      {streamActive ? ' Restart stream to apply changes live.' : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    aria-pressed={config.audioEnabled !== false}
                    onClick={() =>
                      persistLocal({
                        ...config,
                        audioEnabled: config.audioEnabled === false,
                      })
                    }
                    className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                      config.audioEnabled !== false
                        ? 'border-emerald-700/70 bg-emerald-950/60 text-emerald-300 hover:bg-emerald-900/60'
                        : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {config.audioEnabled !== false ? (
                      <>
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>Sound On</span>
                      </>
                    ) : (
                      <>
                        <VolumeX className="h-3.5 w-3.5" />
                        <span>Muted</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Volume Slider */}
                <div className={`space-y-1.5 transition-opacity ${config.audioEnabled === false ? 'opacity-50' : ''}`}>
                  <div className="flex items-center justify-between">
                    <label htmlFor="cfg-volume-slider" className="text-xs font-semibold text-slate-200">
                      Stream Volume
                    </label>
                    <span className="rounded-md border border-slate-800 bg-slate-950 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-300 tabular-nums">
                      {config.audioEnabled === false ? '0%' : `${config.gameVolume ?? 80}%`}
                    </span>
                  </div>
                  <input
                    id="cfg-volume-slider"
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={config.gameVolume ?? 80}
                    disabled={config.audioEnabled === false}
                    onChange={(e) => persistLocal({ ...config, gameVolume: Number(e.target.value) })}
                    className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-blue-500 disabled:cursor-not-allowed"
                  />
                </div>

                {/* BGM (.mp3) Changer */}
                <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600/20 text-sky-400">
                      <Music className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-slate-400">Background Music (.mp3)</p>
                      <p className="truncate font-mono text-xs text-white">
                        {config.customBgmName?.trim()
                          ? config.customBgmName
                          : 'Default: Mood_Boosting_Music.mp3'}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleToggleBgmPreview}
                      className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                        bgmPreviewing
                          ? 'border-rose-700/70 bg-rose-950/60 text-rose-300 hover:bg-rose-900/60'
                          : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      {bgmPreviewing ? <Square className="h-3 w-3 fill-current" /> : <Play className="h-3 w-3 fill-current" />}
                      {bgmPreviewing ? 'Stop' : 'Preview'}
                    </button>

                    {isDesktop ? (
                      <button
                        type="button"
                        onClick={handleSelectBgmNative}
                        className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-blue-500"
                      >
                        <Upload className="h-3 w-3" />
                        Choose .mp3
                      </button>
                    ) : (
                      <label className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-blue-500">
                        <Upload className="h-3 w-3" />
                        <span>Choose .mp3</span>
                        <input
                          type="file"
                          accept=".mp3,audio/mpeg,audio/*"
                          onChange={handleSelectBgmWeb}
                          className="hidden"
                        />
                      </label>
                    )}

                    {(config.customBgmName?.trim() || config.customBgmPath?.trim()) && (
                      <button
                        type="button"
                        onClick={handleResetBgmDefault}
                        className="flex cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 hover:bg-slate-800 hover:text-white"
                        title="Restore default background music"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Default
                      </button>
                    )}
                  </div>
                </div>
              </section>

              {/* Card 4: Collapsible Advanced Settings */}
              <section className="overflow-hidden rounded-2xl border border-slate-800/90 bg-slate-900/60">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="flex w-full cursor-pointer items-center justify-between px-5 py-3.5 text-left transition-colors hover:bg-slate-800/40"
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
                    <span>Advanced FFmpeg Options</span>
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 text-slate-400 transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
                  />
                </button>

                {showAdvanced && (
                  <div className="space-y-4 border-t border-slate-800/80 p-5">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="space-y-1.5">
                        <label htmlFor="cfg-capture" className="text-xs font-semibold text-slate-200">
                          Capture Source
                        </label>
                        <select
                          id="cfg-capture"
                          value={config.captureSource || 'gamewindow'}
                          onChange={(e) => persistLocal({ ...config, captureSource: e.target.value as any })}
                          className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
                        >
                          <option value="gamewindow">Direct Offscreen Pipe (Wayland-safe)</option>
                          <option value="testsrc">Color Bars Test Pattern (Test RTMP)</option>
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <label htmlFor="cfg-ffmpeg-path" className="text-xs font-semibold text-slate-200">
                          Custom FFmpeg Binary (Optional)
                        </label>
                        <input
                          id="cfg-ffmpeg-path"
                          type="text"
                          value={config.ffmpegPath}
                          onChange={(e) => persistLocal({ ...config, ffmpegPath: e.target.value })}
                          className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                          placeholder="Leave empty to use bundled FFmpeg"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </section>

              {/* Compact Encoder Log */}
              <section className="rounded-2xl border border-slate-800/90 bg-slate-950/90 p-4 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <Terminal className="h-3.5 w-3.5 text-emerald-400" />
                    Activity Log
                  </span>
                  <button
                    type="button"
                    onClick={() => setConsoleLogs([])}
                    className="cursor-pointer text-[10px] hover:text-white"
                  >
                    Clear
                  </button>
                </div>
                <div className="max-h-28 overflow-y-auto space-y-1 font-mono text-[11px] text-slate-300">
                  {consoleLogs.length === 0 ? (
                    <p className="text-slate-600">No log entries yet.</p>
                  ) : (
                    consoleLogs.map((l, i) => (
                      <p key={i} className="break-all leading-snug">{l}</p>
                    ))
                  )}
                </div>
              </section>
            </>
          )}

          {/* TAB 2: YouTube Chat & OAuth 2.0 */}
          {activeTab === 'chat' && (
            <>
              {/* Section A: Live Chat Target */}
              <section className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 space-y-4">
                <div>
                  <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-sky-400" />
                    YouTube Live Chat Target
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    Provide your <strong>@handle</strong>, <strong>Channel ID (UC...)</strong>, <strong>Video URL/ID</strong>, or direct <strong>Live Chat ID</strong>.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="cfg-channel-id" className="text-xs font-semibold text-slate-200">
                      YouTube @Handle or Channel ID
                    </label>
                    <input
                      id="cfg-channel-id"
                      type="text"
                      value={config.channelId || ''}
                      onChange={(e) => persistLocal({ ...config, channelId: e.target.value })}
                      className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                      placeholder="@yourhandle or UCxxxxxxxxxxxxxxxx"
                    />
                    {config.channelId && extractedChannel && extractedChannel !== config.channelId.trim() && (
                      <p className="text-[10px] text-emerald-400">Detected: {extractedChannel}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="cfg-video-id" className="text-xs font-semibold text-slate-200">
                      Broadcast / Video ID or URL <span className="font-normal text-slate-500">(optional)</span>
                    </label>
                    <input
                      id="cfg-video-id"
                      type="text"
                      value={config.videoId || ''}
                      onChange={(e) => persistLocal({ ...config, videoId: e.target.value })}
                      className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                      placeholder="https://youtube.com/live/..."
                    />
                    {config.videoId && extractedVideo && extractedVideo !== config.videoId.trim() && (
                      <p className="text-[10px] text-emerald-400">Detected Video ID: {extractedVideo}</p>
                    )}
                  </div>

                  <div className="md:col-span-2 space-y-1.5">
                    <label htmlFor="cfg-chat-id" className="text-xs font-semibold text-slate-200">
                      Direct Live Chat ID <span className="font-normal text-slate-500">(optional override)</span>
                    </label>
                    <input
                      id="cfg-chat-id"
                      type="text"
                      value={config.liveChatId || ''}
                      onChange={(e) => persistLocal({ ...config, liveChatId: e.target.value })}
                      className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                      placeholder="Cg0KC..."
                    />
                  </div>
                </div>
              </section>

              {/* Section B: YouTube API Access (API Key and/or OAuth 2.0) */}
              <section className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
                      <KeyRound className="h-4 w-4 text-emerald-400" />
                      YouTube API Access (API Key &amp; OAuth 2.0)
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Fill in a <strong>YouTube Data API v3 Key</strong>, <strong>Google OAuth 2.0</strong> credentials, or both. All keys save strictly locally.
                    </p>
                  </div>

                  {authUser || config.oauthRefreshToken?.trim() ? (
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="rounded-lg border border-emerald-700/60 bg-emerald-950/50 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                        {authUser?.displayName || 'Refresh Token Saved'}
                      </span>
                      <button
                        type="button"
                        onClick={handleGoogleSignOut}
                        className="cursor-pointer rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                      >
                        Clear
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleDesktopOAuthAuthorize}
                      disabled={authLoading}
                      className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-bold text-slate-900 hover:bg-slate-100 disabled:opacity-60"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      {authLoading ? 'Waiting in browser...' : 'Authorize YouTube'}
                    </button>
                  )}
                </div>

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="cfg-api-key" className="text-xs font-semibold text-slate-200">
                      YouTube Data API v3 Key
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="cfg-api-key"
                        type={showApiKey ? 'text' : 'password'}
                        value={config.youtubeApiKey || ''}
                        onChange={(e) => persistLocal({ ...config, youtubeApiKey: e.target.value })}
                        className="flex-1 rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                        placeholder="AIzaSy..."
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey((v) => !v)}
                        className="w-16 shrink-0 cursor-pointer rounded-xl border border-slate-700/80 bg-slate-800 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                      >
                        {showApiKey ? 'Hide' : 'Show'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-1.5">
                      <label htmlFor="cfg-oauth-client-id" className="text-xs font-semibold text-slate-200">
                        OAuth Client ID
                      </label>
                      <input
                        id="cfg-oauth-client-id"
                        type="text"
                        value={config.oauthClientId || ''}
                        onChange={(e) => persistLocal({ ...config, oauthClientId: e.target.value })}
                        className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                        placeholder="xxxx.apps.googleusercontent.com"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="cfg-oauth-client-secret" className="text-xs font-semibold text-slate-200">
                        OAuth Client Secret
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="cfg-oauth-client-secret"
                          type={showClientSecret ? 'text' : 'password'}
                          value={config.oauthClientSecret || ''}
                          onChange={(e) => persistLocal({ ...config, oauthClientSecret: e.target.value })}
                          className="flex-1 min-w-0 rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                          placeholder="GOCSPX-..."
                        />
                        <button
                          type="button"
                          onClick={() => setShowClientSecret((v) => !v)}
                          className="w-16 shrink-0 cursor-pointer rounded-xl border border-slate-700/80 bg-slate-800 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                        >
                          {showClientSecret ? 'Hide' : 'Show'}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="cfg-oauth-refresh" className="text-xs font-semibold text-slate-200">
                      OAuth Refresh Token <span className="font-normal text-slate-500">(optional headless login — auto-filled when authorized)</span>
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="cfg-oauth-refresh"
                        type={showRefreshToken ? 'text' : 'password'}
                        value={config.oauthRefreshToken || ''}
                        onChange={(e) => persistLocal({ ...config, oauthRefreshToken: e.target.value })}
                        className="flex-1 min-w-0 rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                        placeholder="Leave blank to authorize via Authorize YouTube button"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRefreshToken((v) => !v)}
                        className="w-16 shrink-0 cursor-pointer rounded-xl border border-slate-700/80 bg-slate-800 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                      >
                        {showRefreshToken ? 'Hide' : 'Show'}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/80 px-3.5 py-2.5 text-[11px]">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="text-slate-400">OAuth Redirect URI:</span>
                      <code className="rounded bg-slate-900 px-2 py-0.5 font-mono text-slate-200 break-all">
                        {DESKTOP_OAUTH_REDIRECT_URI}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyRedirectUri}
                      className="flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                    >
                      <Copy className="h-3 w-3" />
                      {redirectCopied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-3 border-t border-slate-800/80 pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2 text-xs text-slate-300 min-w-0">
                    <Activity
                      className={`h-4 w-4 shrink-0 ${
                        chatState === 'polling'
                          ? 'text-emerald-400'
                          : chatState === 'error'
                            ? 'text-rose-400'
                            : 'text-slate-500'
                      }`}
                    />
                    <span className="truncate">{chatStatusText}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleChatPoller}
                    className={`shrink-0 cursor-pointer rounded-xl px-4 py-2 text-xs font-bold text-white transition-colors ${
                      chatState === 'polling' || chatState === 'resolving'
                        ? 'bg-rose-600 hover:bg-rose-500'
                        : 'bg-blue-600 hover:bg-blue-500'
                    }`}
                  >
                    {chatState === 'polling' || chatState === 'resolving' ? 'Disconnect Chat' : 'Connect Chat'}
                  </button>
                </div>
              </section>

              {/* Test Commands */}
              <section className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-white">Test Chat Commands</h3>
                    <p className="text-[11px] text-slate-400">
                      One exclusive event runs at a time; <span className="text-violet-300 font-semibold">!shield</span> works anytime.
                    </p>
                  </div>
                  <span className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 font-mono text-[11px]">
                    <strong className={hud.exclusiveEventLocked ? 'text-amber-400' : 'text-emerald-400'}>
                      {hud.exclusiveEventLocked
                        ? `LOCKED ${Math.max(0.1, Math.max(hud.eventCooldownRemaining, hud.activeEventRemaining)).toFixed(1)}s`
                        : 'READY'}
                    </strong>
                  </span>
                </div>

                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <input
                    type="text"
                    value={testUsername}
                    onChange={(e) => setTestUsername(e.target.value)}
                    placeholder="Viewer username"
                    aria-label="Test viewer username"
                    className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs font-semibold text-white focus:border-blue-500 focus:outline-none sm:w-44"
                  />
                  <div className="flex flex-1 flex-wrap gap-1.5">
                    {ALL_REDEEM_KINDS.map((kind) => {
                      const meta = REDEEM_META[kind];
                      const isLocked = kind !== 'shield' && hud.exclusiveEventLocked;
                      return (
                        <button
                          key={kind}
                          type="button"
                          disabled={isLocked}
                          onClick={() => handleSimulate(kind)}
                          className="cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                          style={{
                            borderColor: `${meta.accentColor}66`,
                            backgroundColor: `${meta.accentColor}20`,
                            color: meta.accentColor,
                          }}
                        >
                          {meta.command}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {chatLogs.length > 0 && (
                  <div className="max-h-36 space-y-1.5 overflow-y-auto border-t border-slate-800/80 pt-3">
                    {chatLogs.map((log) => (
                      <div
                        key={log.id}
                        className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-1.5 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-[10px] text-slate-500 shrink-0">{log.timestamp}</span>
                          <span className="font-bold text-white shrink-0">@{log.username}</span>
                          <span className="truncate text-slate-300">{log.message}</span>
                        </div>
                        {log.command && (
                          <span
                            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold"
                            style={{ color: REDEEM_META[log.command].accentColor }}
                          >
                            {REDEEM_META[log.command].label}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {/* TAB 3: Events & Rules */}
          {activeTab === 'game' && (
            <section className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="cfg-cooldown" className="text-xs font-semibold text-slate-200">
                    Cooldown Between Events (seconds)
                  </label>
                  <input
                    id="cfg-cooldown"
                    type="number"
                    min={0.5}
                    max={30}
                    step={0.5}
                    value={config.eventCooldownSeconds ?? 3}
                    onChange={(e) => persistLocal({ ...config, eventCooldownSeconds: Number(e.target.value) })}
                    className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="cfg-jump-mult" className="text-xs font-semibold text-slate-200">
                    Jump Boost Multiplier
                  </label>
                  <input
                    id="cfg-jump-mult"
                    type="number"
                    min={1.1}
                    max={2.6}
                    step={0.05}
                    value={config.jumpBoostMultiplier}
                    onChange={(e) => persistLocal({ ...config, jumpBoostMultiplier: Number(e.target.value) })}
                    className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {EVENT_TOGGLE_META.map((item) => {
                  const meta = REDEEM_META[item.kind];
                  const enabled = isEventEnabled(item.kind, config);
                  return (
                    <label
                      key={item.kind}
                      className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                        enabled
                          ? 'border-slate-700/90 bg-slate-950/90'
                          : 'border-slate-800/70 bg-slate-950/40 opacity-65'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 text-xs font-bold text-white">
                          <span className="font-mono" style={{ color: meta.accentColor }}>
                            {meta.command}
                          </span>
                          <span>{meta.label}</span>
                          {item.tag && (
                            <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-violet-300">
                              {item.tag}
                            </span>
                          )}
                        </p>
                        <p className="mt-1 text-[11px] leading-snug text-slate-400">{item.desc}</p>
                      </div>
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={(e) => persistLocal({ ...config, [item.key]: e.target.checked })}
                        className="h-4 w-4 shrink-0 cursor-pointer accent-blue-600"
                      />
                    </label>
                  );
                })}
              </div>
            </section>
          )}

          {/* TAB 4: Backup & Restore */}
          {activeTab === 'backup' && (
            <section className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 space-y-5">
              <div>
                <h2 className="font-display text-sm font-bold text-white">Backup &amp; Restore</h2>
                <p className="text-[11px] text-slate-400">
                  All changes auto-save locally to <code className="text-sky-400">sky_obby_stream_config.json</code>. Export a copy anytime before updating the AppImage.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-3">
                  <div>
                    <p className="text-xs font-bold text-white">Export Backup</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">Save your stream, chat, and event rules as a JSON file.</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleBackup}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-blue-600 py-2.5 text-xs font-bold text-white hover:bg-blue-500"
                  >
                    <Download className="h-4 w-4" />
                    Export JSON
                  </button>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-3">
                  <div>
                    <p className="text-xs font-bold text-white">Restore Backup</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">Load settings back from a saved JSON file.</p>
                  </div>
                  {isDesktop ? (
                    <button
                      type="button"
                      onClick={handleRestoreNative}
                      className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-slate-800 py-2.5 text-xs font-bold text-white hover:bg-slate-700"
                    >
                      <Upload className="h-4 w-4" />
                      Import JSON
                    </button>
                  ) : (
                    <label className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-slate-800 py-2.5 text-xs font-bold text-white hover:bg-slate-700">
                      <Upload className="h-4 w-4" />
                      <span>Import JSON</span>
                      <input type="file" accept=".json" onChange={handleRestoreFile} className="hidden" />
                    </label>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-4">
                <span className="text-xs text-slate-400">Reset all configuration fields back to defaults:</span>
                <button
                  type="button"
                  onClick={() => {
                    persistLocal({ ...DEFAULT_STREAM_STUDIO_CONFIG });
                    setStatusKind('info');
                    setStatusMessage('Settings reset to defaults.');
                  }}
                  className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-900/60 bg-rose-950/40 px-3 py-1.5 text-xs font-bold text-rose-300 hover:bg-rose-900/60"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Defaults
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
