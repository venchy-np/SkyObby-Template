import test from 'node:test';
import assert from 'node:assert/strict';
import { YouTubeChatPoller, extractChannelId, extractVideoId, getFirebaseConfig } from './youtube';
import { parseLiveChatCommand } from '../game/redeems';
import { RedeemKind } from '../game/types';

test('getFirebaseConfig loads credentials without throwing', () => {
  const cfg = getFirebaseConfig();
  assert.equal(typeof cfg.projectId, 'string');
  assert.equal(cfg.projectId, 'gen-lang-client-0251684339');
  assert.ok(cfg.apiKey.length > 10);
});

test('extractVideoId and extractChannelId handle raw IDs and full YouTube URLs', () => {
  assert.equal(extractVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s'), 'dQw4w9WgXcQ');
  assert.equal(extractVideoId('https://www.youtube.com/live/dQw4w9WgXcQ?feature=share'), 'dQw4w9WgXcQ');
  assert.equal(extractVideoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractChannelId('UC_x5XG1OV2P6uZZ5FSM9Ttw'), 'UC_x5XG1OV2P6uZZ5FSM9Ttw');
  assert.equal(extractChannelId('https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw'), 'UC_x5XG1OV2P6uZZ5FSM9Ttw');
  assert.equal(extractChannelId('@SkyObbyLive'), '@SkyObbyLive');
  assert.equal(extractChannelId('https://www.youtube.com/@SkyObbyLive/live'), '@SkyObbyLive');
});

test('parseLiveChatCommand extracts all supported redeem events', () => {
  assert.equal(parseLiveChatCommand('!tnt'), 'tnt');
  assert.equal(parseLiveChatCommand('!meteor'), 'meteor');
  assert.equal(parseLiveChatCommand('!speed'), 'speedboost');
  assert.equal(parseLiveChatCommand('!hoverboard'), 'hoverboard');
  assert.equal(parseLiveChatCommand('!drone'), 'drone');
  assert.equal(parseLiveChatCommand('!jumpboost'), 'jumpboost');
  assert.equal(parseLiveChatCommand('!shield'), 'shield');
  assert.equal(parseLiveChatCommand('!fly'), 'fly');

  // Case insensitive and surrounded by chat excitement
  assert.equal(parseLiveChatCommand('LETS GO !DRONE ATTACK'), 'drone');
  assert.equal(parseLiveChatCommand('omg !hoverboard please'), 'hoverboard');
  assert.equal(parseLiveChatCommand('spamming !SPEED BOOST'), 'speedboost');
  assert.equal(parseLiveChatCommand('regular chat message'), null);
});

test('YouTubeChatPoller simulateMessage delivers real usernames and correct RedeemKind', () => {
  const received: Array<{ kind: RedeemKind; username: string }> = [];

  const poller = new YouTubeChatPoller({
    onCommand: (kind, username) => {
      received.push({ kind, username });
    },
  });

  const ok1 = poller.simulateMessage('!drone', 'SajanTheGamer');
  assert.equal(ok1, true);

  const ok2 = poller.simulateMessage('!hoverboard', 'ParkourMaster99');
  assert.equal(ok2, true);

  const ok3 = poller.simulateMessage('!tnt', 'ZorinViewer');
  assert.equal(ok3, true);

  const ok4 = poller.simulateMessage('just chatting', 'Lurker');
  assert.equal(ok4, false);

  assert.equal(received.length, 3);
  assert.deepEqual(received[0], { kind: 'drone', username: 'SajanTheGamer' });
  assert.deepEqual(received[1], { kind: 'hoverboard', username: 'ParkourMaster99' });
  assert.deepEqual(received[2], { kind: 'tnt', username: 'ZorinViewer' });
});
