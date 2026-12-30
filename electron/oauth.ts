import crypto from 'node:crypto';
import http from 'node:http';
import { URL } from 'node:url';

export const OAUTH_REDIRECT_URI = 'http://127.0.0.1:3000/auth/callback';
export const YOUTUBE_READONLY_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';

export interface DesktopOAuthRequest {
  clientId: string;
  clientSecret: string;
}

export interface DesktopOAuthTokens {
  ok: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  error?: string;
}

export function generatePkcePair(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export function buildGoogleAuthUrl(params: {
  clientId: string;
  redirectUri?: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', params.clientId.trim());
  url.searchParams.set('redirect_uri', params.redirectUri || OAUTH_REDIRECT_URI);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', YOUTUBE_READONLY_SCOPE);
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderCallbackPage(title: string, message: string, ok: boolean): string {
  const accent = ok ? '#10b981' : '#f43f5e';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0b1120; color: #f8fafc; display: flex; align-items: center; justify-content: center; height: 100vh; }
  .card { background: #111827; border: 1px solid #1f2937; border-radius: 16px; padding: 28px 32px; max-width: 420px; text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,0.45); }
  .dot { width: 12px; height: 12px; border-radius: 999px; background: ${accent}; display: inline-block; margin-bottom: 12px; }
  h1 { margin: 0 0 8px; font-size: 20px; }
  p { margin: 0; color: #94a3b8; font-size: 14px; line-height: 1.5; }
</style>
</head>
<body>
  <div class="card">
    <span class="dot"></span>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(message)}</p>
  </div>
</body>
</html>`;
}

let activeOAuthServer: http.Server | null = null;

export function cancelPendingOAuth(): void {
  if (activeOAuthServer) {
    try {
      activeOAuthServer.close();
    } catch {}
    activeOAuthServer = null;
  }
}

export async function refreshGoogleAccessToken(params: {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}): Promise<DesktopOAuthTokens> {
  const clientId = params.clientId.trim();
  const clientSecret = params.clientSecret.trim();
  const refreshToken = params.refreshToken.trim();
  if (!clientId || !clientSecret || !refreshToken) {
    return { ok: false, error: 'OAuth Client ID, Client Secret, and Refresh Token are required.' };
  }

  try {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || !json.access_token) {
      return {
        ok: false,
        error: json.error_description || json.error || `Token refresh failed (${res.status}).`,
      };
    }
    return {
      ok: true,
      accessToken: String(json.access_token),
      refreshToken,
      expiresIn: Number(json.expires_in) || 3600,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to refresh OAuth token.' };
  }
}

export async function startDesktopOAuthFlow(
  req: DesktopOAuthRequest,
  openExternalUrl: (url: string) => Promise<void>,
): Promise<DesktopOAuthTokens> {
  const clientId = req.clientId.trim();
  const clientSecret = req.clientSecret.trim();
  if (!clientId || !clientSecret) {
    return { ok: false, error: 'Enter both OAuth Client ID and OAuth Client Secret first.' };
  }

  cancelPendingOAuth();

  const state = crypto.randomBytes(16).toString('hex');
  const pkce = generatePkcePair();
  const authUrl = buildGoogleAuthUrl({
    clientId,
    redirectUri: OAUTH_REDIRECT_URI,
    state,
    codeChallenge: pkce.challenge,
  });

  return new Promise<DesktopOAuthTokens>((resolve) => {
    let settled = false;
    const finish = (result: DesktopOAuthTokens) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      cancelPendingOAuth();
      resolve(result);
    };

    const server = http.createServer(async (incoming, response) => {
      try {
        const reqUrl = new URL(incoming.url || '/', 'http://127.0.0.1:3000');
        if (reqUrl.pathname !== '/auth/callback') {
          response.writeHead(404, { 'Content-Type': 'text/plain' });
          response.end('Not found');
          return;
        }

        const errorParam = reqUrl.searchParams.get('error');
        if (errorParam) {
          response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          response.end(renderCallbackPage('Authorization Canceled', `Google returned: ${errorParam}`, false));
          finish({ ok: false, error: `Google authorization canceled: ${errorParam}` });
          return;
        }

        const returnedState = reqUrl.searchParams.get('state') || '';
        const code = reqUrl.searchParams.get('code') || '';
        if (!returnedState || returnedState !== state) {
          response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          response.end(renderCallbackPage('Security Check Failed', 'State mismatch. Please retry from the app.', false));
          finish({ ok: false, error: 'OAuth state mismatch. Please try authorizing again.' });
          return;
        }

        if (!code) {
          response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          response.end(renderCallbackPage('Missing Code', 'No authorization code received from Google.', false));
          finish({ ok: false, error: 'No authorization code received from Google.' });
          return;
        }

        const tokenBody = new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: OAUTH_REDIRECT_URI,
          grant_type: 'authorization_code',
          code_verifier: pkce.verifier,
        });

        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: tokenBody.toString(),
        });
        const tokenJson: any = await tokenRes.json().catch(() => ({}));

        if (!tokenRes.ok || !tokenJson.access_token) {
          const msg = tokenJson.error_description || tokenJson.error || `Token exchange failed (${tokenRes.status}).`;
          response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          response.end(renderCallbackPage('Token Exchange Failed', msg, false));
          finish({ ok: false, error: msg });
          return;
        }

        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end(
          renderCallbackPage(
            'YouTube Authorized!',
            'You can close this browser tab and return to Sky Obby Stream Studio.',
            true,
          ),
        );

        finish({
          ok: true,
          accessToken: String(tokenJson.access_token),
          refreshToken: tokenJson.refresh_token ? String(tokenJson.refresh_token) : undefined,
          expiresIn: Number(tokenJson.expires_in) || 3600,
        });
      } catch (err: any) {
        response.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end(renderCallbackPage('OAuth Error', err?.message || 'Unexpected error.', false));
        finish({ ok: false, error: err?.message || 'Unexpected OAuth callback error.' });
      }
    });

    activeOAuthServer = server;

    const timeoutId = setTimeout(() => {
      finish({ ok: false, error: 'OAuth authorization timed out (3 minutes). Please try again.' });
    }, 180000);

    server.on('error', (err: any) => {
      const msg =
        err?.code === 'EADDRINUSE'
          ? 'Port 3000 is already in use. Close any app using port 3000 and retry OAuth.'
          : err?.message || 'Could not start local OAuth callback server.';
      finish({ ok: false, error: msg });
    });

    server.listen(3000, '127.0.0.1', () => {
      void openExternalUrl(authUrl).catch((err) => {
        finish({ ok: false, error: `Could not open system browser: ${err?.message || err}` });
      });
    });
  });
}
