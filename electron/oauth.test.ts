import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OAUTH_REDIRECT_URI,
  YOUTUBE_READONLY_SCOPE,
  buildGoogleAuthUrl,
  generatePkcePair,
} from './oauth';

test('generatePkcePair produces distinct url-safe verifier and challenge', () => {
  const pair1 = generatePkcePair();
  const pair2 = generatePkcePair();
  assert.ok(pair1.verifier.length >= 43);
  assert.ok(pair1.challenge.length >= 43);
  assert.notEqual(pair1.verifier, pair2.verifier);
  assert.notEqual(pair1.verifier, pair1.challenge);
});

test('buildGoogleAuthUrl uses loopback redirect, offline refresh access, PKCE, and youtube.readonly', () => {
  const pkce = generatePkcePair();
  const urlStr = buildGoogleAuthUrl({
    clientId: 'test-client-id.apps.googleusercontent.com',
    state: 'abc123',
    codeChallenge: pkce.challenge,
  });
  const parsed = new URL(urlStr);
  assert.equal(parsed.origin + parsed.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(parsed.searchParams.get('client_id'), 'test-client-id.apps.googleusercontent.com');
  assert.equal(parsed.searchParams.get('redirect_uri'), OAUTH_REDIRECT_URI);
  assert.equal(parsed.searchParams.get('scope'), YOUTUBE_READONLY_SCOPE);
  assert.equal(parsed.searchParams.get('access_type'), 'offline');
  assert.equal(parsed.searchParams.get('prompt'), 'consent');
  assert.equal(parsed.searchParams.get('state'), 'abc123');
  assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(parsed.searchParams.get('code_challenge'), pkce.challenge);
});
