import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCourse, getPlatformBySeq } from './course';
import { createInitialPlayerState } from './physics';
import { REDEEM_META, computeTntDropTarget, parseLiveChatCommand } from './redeems';

test('parseLiveChatCommand recognizes supported live chat redeem commands and ignores regular chat', () => {
  assert.equal(parseLiveChatCommand('!tnt'), 'tnt');
  assert.equal(parseLiveChatCommand('  !TNT drop now  '), 'tnt');
  assert.equal(parseLiveChatCommand('!meteor'), 'meteor');
  assert.equal(parseLiveChatCommand('!speed'), 'speedboost');
  assert.equal(parseLiveChatCommand('!speedboost'), 'speedboost');
  assert.equal(parseLiveChatCommand('!boost'), 'speedboost');
  assert.equal(parseLiveChatCommand('hello chat!'), null);
  assert.equal(parseLiveChatCommand('tnt'), null);
  assert.equal(parseLiveChatCommand(''), null);
});

test('REDEEM_META provides crisp labels and accent colors for every command kind', () => {
  assert.equal(REDEEM_META.tnt.label, 'TNT');
  assert.equal(REDEEM_META.meteor.label, 'METEOR');
  assert.equal(REDEEM_META.speedboost.label, 'SPEED BOOST');
});

test('computeTntDropTarget places TNT ahead on the upcoming platform', () => {
  const course = buildCourse(4242);
  const player = createInitialPlayerState(course);
  const nextPlat = getPlatformBySeq(course, 1)!;

  const groundedDrop = computeTntDropTarget(player, course);
  assert.equal(groundedDrop.x, nextPlat.position.x);
  assert.equal(groundedDrop.z, nextPlat.position.z);
  assert.ok(Math.hypot(groundedDrop.x - player.x, groundedDrop.z - player.z) > 2);

  const afterNext = getPlatformBySeq(course, 2)!;
  player.jumpArc = {
    startX: player.x,
    startY: player.y,
    startZ: player.z,
    targetX: nextPlat.position.x,
    targetY: nextPlat.position.y + nextPlat.size.y * 0.5,
    targetZ: nextPlat.position.z,
    targetPlatformIndex: 1,
    elapsed: 0.1,
    duration: 0.5,
    peakHeight: 2,
    trick: 'stride',
    isBounce: false,
  };

  const airDrop = computeTntDropTarget(player, course);
  assert.equal(airDrop.x, afterNext.position.x);
  assert.equal(airDrop.z, afterNext.position.z);
});

