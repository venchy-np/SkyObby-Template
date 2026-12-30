import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as fbSignOut,
  User,
} from 'firebase/auth';
import { ALL_REDEEM_KINDS, REDEEM_META, parseLiveChatCommand } from '../game/redeems';
import { RedeemKind } from '../game/types';

// Safely load provisioned Firebase credentials from firebase-applet-config.json
const firebaseConfig: Record<string, string> = {
  projectId: 'gen-lang-client-0251684339',
  appId: '1:135919745341:web:958f1e62eab9aa137fad54',
  apiKey: 'AIzaSyCZ8RuX_iNbAPV-PknmPT9pG6HjcfDK-Zk',
  authDomain: 'gen-lang-client-0251684339.firebaseapp.com',
  storageBucket: 'gen-lang-client-0251684339.firebasestorage.app',
  messagingSenderId: '135919745341',
  oAuthClientId: '135919745341-r4u41gg9k35mitqifq48jhcjn35404cs.apps.googleusercontent.com',
};

const ALL_COMMANDS_LABEL = ALL_REDEEM_KINDS.map((k) => REDEEM_META[k].command).join(', ');
export const DESKTOP_OAUTH_REDIRECT_URI = 'http://127.0.0.1:3000/auth/callback';

export function getFirebaseConfig() {
  return firebaseConfig;
}

/**
 * Extracts a YouTube Video ID from either a raw ID or a full watch/live/youtu.be/shorts URL.
 */
export function extractVideoId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0] || '';
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : trimmed;
    }
    const vParam = url.searchParams.get('v');
    if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
    const parts = url.pathname.split('/').filter(Boolean);
    const liveIdx = parts.findIndex((p) => p === 'live' || p === 'shorts' || p === 'embed');
    if (liveIdx >= 0 && parts[liveIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[liveIdx + 1])) {
      return parts[liveIdx + 1];
    }
  } catch {
    // Not a URL — return raw input
  }
  return trimmed;
}

/**
 * Extracts a YouTube Channel ID (UC...) or @handle from raw input or a YouTube URL.
 */
export function extractChannelId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (/^UC[a-zA-Z0-9_-]{20,}$/.test(trimmed)) return trimmed;
  if (/^@[a-zA-Z0-9._-]+$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const parts = url.pathname.split('/').filter(Boolean);
    const idx = parts.findIndex((p) => p === 'channel');
    if (idx >= 0 && parts[idx + 1]) return parts[idx + 1];
    const handlePart = parts.find((p) => p.startsWith('@'));
    if (handlePart) return handlePart;
  } catch {
    // Not a URL — return raw input
  }
  return trimmed;
}

export function initFirebaseAuth() {
  if (typeof window === 'undefined') return null;
  try {
    const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    return getAuth(app);
  } catch (err) {
    console.warn('Firebase initialization notice:', err);
    return null;
  }
}

export interface GoogleAuthResult {
  ok: boolean;
  user: User | null;
  accessToken: string | null;
  error?: string;
}

export async function signInWithGoogle(): Promise<GoogleAuthResult> {
  if (typeof window !== 'undefined' && (window as any).desktopAPI) {
    return {
      ok: false,
      user: null,
      accessToken: null,
      error:
        'Desktop sandbox blocks OAuth popups. Enter your YouTube Data API v3 Key + Video/Channel URL below — it works directly for Public and Unlisted streams.',
    };
  }

  const auth = initFirebaseAuth();
  if (!auth) {
    return { ok: false, user: null, accessToken: null, error: 'Firebase Auth is not available.' };
  }

  const provider = new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/youtube.readonly');
  provider.setCustomParameters({
    prompt: 'select_account',
  });

  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken || null;

    if (accessToken) {
      sessionStorage.setItem('sky_obby_yt_token', accessToken);
    }

    return {
      ok: true,
      user: result.user,
      accessToken,
    };
  } catch (err: any) {
    console.error('Google OAuth sign-in error:', err);
    return {
      ok: false,
      user: null,
      accessToken: null,
      error: err?.message || 'Google sign-in canceled or failed.',
    };
  }
}

export async function signOutGoogle(): Promise<void> {
  if (typeof window !== 'undefined') {
    sessionStorage.removeItem('sky_obby_yt_token');
  }
  const auth = initFirebaseAuth();
  if (auth) {
    await fbSignOut(auth);
  }
}

export function getCachedAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  return sessionStorage.getItem('sky_obby_yt_token');
}

export interface YouTubeChatPollerOptions {
  apiKey?: string;
  channelId?: string;
  videoId?: string;
  liveChatId?: string;
  accessToken?: string;
  onCommand: (command: RedeemKind, username: string, message: string, avatarUrl?: string) => void;
  onStatusChange?: (status: {
    state: 'idle' | 'resolving' | 'polling' | 'error';
    message: string;
    activeChatId?: string;
  }) => void;
}

export class YouTubeChatPoller {
  private options: YouTubeChatPollerOptions;
  private isRunning = false;
  private pollTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private activeChatId: string | null = null;
  private nextPageToken: string | null = null;
  private processedMessageIds = new Set<string>();
  private startTimeMs = Date.now();

  constructor(options: YouTubeChatPollerOptions) {
    this.options = { ...options };
  }

  public updateConfig(newOptions: Partial<YouTubeChatPollerOptions>) {
    this.options = { ...this.options, ...newOptions };
  }

  public getStatus() {
    return {
      isRunning: this.isRunning,
      activeChatId: this.activeChatId,
    };
  }

  public async start(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    this.startTimeMs = Date.now() - 5000;

    this.options.onStatusChange?.({
      state: 'resolving',
      message: 'Resolving YouTube Live Chat ID...',
    });

    try {
      this.activeChatId = await this.resolveLiveChatId();
      if (!this.isRunning) return;

      if (!this.activeChatId) {
        throw new Error(
          'Could not find active live chat. Ensure your stream is Public or Unlisted and has live chat enabled.',
        );
      }

      this.options.onStatusChange?.({
        state: 'polling',
        message: `Connected! Listening for ${ALL_COMMANDS_LABEL}`,
        activeChatId: this.activeChatId,
      });

      this.scheduleNextPoll(100);
    } catch (err: any) {
      if (!this.isRunning) return;
      this.isRunning = false;
      this.options.onStatusChange?.({
        state: 'error',
        message: err?.message || 'Failed to connect to YouTube Live Chat.',
      });
    }
  }

  public stop(): void {
    this.isRunning = false;
    if (this.pollTimeoutId) {
      clearTimeout(this.pollTimeoutId);
      this.pollTimeoutId = null;
    }
    this.activeChatId = null;
    this.nextPageToken = null;
    this.options.onStatusChange?.({
      state: 'idle',
      message: 'Live chat listener stopped.',
    });
  }

  public simulateMessage(message: string, username = 'Viewer'): boolean {
    const kind = parseLiveChatCommand(message);
    if (!kind) return false;
    this.options.onCommand(kind, username, message);
    return true;
  }

  private async fetchYouTubeJson(url: URL): Promise<any> {
    const { apiKey, accessToken } = this.options;
    const trimmedKey = apiKey?.trim();
    const attempt = async (useBearer: boolean) => {
      const reqUrl = new URL(url.toString());
      const headers: Record<string, string> = {};
      if (useBearer && accessToken) {
        headers['Authorization'] = `Bearer ${accessToken}`;
      } else if (trimmedKey) {
        reqUrl.searchParams.set('key', trimmedKey);
      }
      return fetch(reqUrl.toString(), { headers });
    };

    let res = await attempt(Boolean(accessToken));
    // If cached OAuth token expired, retry transparently with API key if configured
    if (res.status === 401 && accessToken && trimmedKey) {
      res = await attempt(false);
    }

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      const msg = errJson?.error?.message || `YouTube API error (${res.status}).`;
      const error = new Error(msg) as Error & { status?: number };
      error.status = res.status;
      throw error;
    }
    return res.json();
  }

  private async resolveLiveChatId(): Promise<string | null> {
    const { liveChatId, videoId, channelId, apiKey, accessToken } = this.options;

    // 1. Direct Live Chat ID override
    if (liveChatId && liveChatId.trim()) {
      return liveChatId.trim();
    }

    if (!apiKey?.trim() && !accessToken) {
      throw new Error('Add a YouTube Data API v3 Key or sign in with Google OAuth first.');
    }

    // 2. Video ID or pasted YouTube URL
    if (videoId && videoId.trim()) {
      const vId = extractVideoId(videoId);
      const url = new URL('https://www.googleapis.com/youtube/v3/videos');
      url.searchParams.set('part', 'liveStreamingDetails');
      url.searchParams.set('id', vId);

      const data = await this.fetchYouTubeJson(url);
      const chat = data.items?.[0]?.liveStreamingDetails?.activeLiveChatId;
      if (chat) return chat;
      throw new Error(`Video "${vId}" does not have an active live chat. Check that the stream is Public or Unlisted and chat is enabled.`);
    }

    // 3. Channel ID (UC...) or @handle
    if (channelId && channelId.trim()) {
      let cId = extractChannelId(channelId);
      if (cId.startsWith('@')) {
        const handleUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
        handleUrl.searchParams.set('part', 'id');
        handleUrl.searchParams.set('forHandle', cId.replace(/^@/, ''));
        const handleData = await this.fetchYouTubeJson(handleUrl);
        const resolvedId = handleData.items?.[0]?.id;
        if (!resolvedId) {
          throw new Error(`Could not find YouTube channel for handle "${cId}".`);
        }
        cId = resolvedId;
      }

      const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
      searchUrl.searchParams.set('part', 'snippet');
      searchUrl.searchParams.set('channelId', cId);
      searchUrl.searchParams.set('eventType', 'live');
      searchUrl.searchParams.set('type', 'video');

      const searchData = await this.fetchYouTubeJson(searchUrl);
      const activeVideoId = searchData.items?.[0]?.id?.videoId;
      if (!activeVideoId) {
        throw new Error(`No live broadcast found for channel "${cId}". Start the broadcast or paste the Video URL directly.`);
      }

      return this.fetchChatIdForVideo(activeVideoId);
    }

    // 4. OAuth fallback: query broadcastStatus WITHOUT 'mine=true'
    // (YouTube API rejects requests specifying both broadcastStatus and mine!)
    if (accessToken) {
      for (const status of ['active', 'upcoming'] as const) {
        const broadcastUrl = new URL('https://www.googleapis.com/youtube/v3/liveBroadcasts');
        broadcastUrl.searchParams.set('part', 'snippet,status');
        broadcastUrl.searchParams.set('broadcastStatus', status);
        const res = await fetch(broadcastUrl.toString(), {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(
            errJson?.error?.message ||
              `YouTube OAuth error (${res.status}) reading broadcasts. Try pasting your Video URL + API Key.`,
          );
        }
        const bData = await res.json();
        const chat = bData.items?.[0]?.snippet?.liveChatId;
        if (chat) return chat;
      }
      throw new Error('No active or upcoming YouTube broadcast found on this account.');
    }

    throw new Error('Enter a Video URL/ID, Channel ID, or Live Chat ID to connect.');
  }

  private async fetchChatIdForVideo(videoId: string): Promise<string | null> {
    const url = new URL('https://www.googleapis.com/youtube/v3/videos');
    url.searchParams.set('part', 'liveStreamingDetails');
    url.searchParams.set('id', videoId);
    const data = await this.fetchYouTubeJson(url);
    return data.items?.[0]?.liveStreamingDetails?.activeLiveChatId || null;
  }

  private scheduleNextPoll(delayMs: number): void {
    if (!this.isRunning) return;
    this.pollTimeoutId = setTimeout(() => {
      void this.pollMessages();
    }, delayMs);
  }

  private async pollMessages(): Promise<void> {
    if (!this.isRunning || !this.activeChatId) return;

    const url = new URL('https://www.googleapis.com/youtube/v3/liveChat/messages');
    url.searchParams.set('liveChatId', this.activeChatId);
    url.searchParams.set('part', 'snippet,authorDetails');
    if (this.nextPageToken) {
      url.searchParams.set('pageToken', this.nextPageToken);
    }

    try {
      const data = await this.fetchYouTubeJson(url);
      this.nextPageToken = data.nextPageToken || this.nextPageToken;
      const pollingInterval = Math.max(2500, Number(data.pollingIntervalMillis) || 3500);

      const items = Array.isArray(data.items) ? data.items : [];
      for (const item of items) {
        const id = item.id;
        if (!id || this.processedMessageIds.has(id)) continue;
        this.processedMessageIds.add(id);

        if (this.processedMessageIds.size > 1000) {
          const first = this.processedMessageIds.values().next().value;
          if (first) this.processedMessageIds.delete(first);
        }

        const publishedAt = item.snippet?.publishedAt ? new Date(item.snippet.publishedAt).getTime() : Date.now();
        if (publishedAt < this.startTimeMs) continue;

        const text =
          item.snippet?.displayMessage ||
          item.snippet?.textMessageDetails?.messageText ||
          '';
        const author =
          item.authorDetails?.displayName ||
          item.authorDetails?.channelId ||
          'viewer';
        const avatarUrl =
          typeof item.authorDetails?.profileImageUrl === 'string'
            ? item.authorDetails.profileImageUrl
            : undefined;

        const kind = parseLiveChatCommand(text);
        if (kind) {
          this.options.onCommand(kind, author, text, avatarUrl);
        }
      }

      this.scheduleNextPoll(pollingInterval);
    } catch (err: any) {
      const status = err?.status;
      if (status === 401 || status === 403 || status === 404) {
        this.isRunning = false;
        this.options.onStatusChange?.({
          state: 'error',
          message:
            status === 404
              ? 'Live chat ended or ID is invalid. Update Video/Chat ID and reconnect.'
              : `${err.message} Check your API key or OAuth session and reconnect.`,
          activeChatId: this.activeChatId,
        });
        return;
      }
      console.warn('Live chat polling error:', err);
      this.scheduleNextPoll(4500);
    }
  }
}
