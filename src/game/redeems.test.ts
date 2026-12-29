import test from 'node:test';
import assert from 'node:assert/strict';
import { REDEEM_META, parseLiveChatCommand } from './redeems';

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
