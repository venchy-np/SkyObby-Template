import { RedeemKind } from './types';

export interface RedeemMetadata {
  kind: RedeemKind;
  command: string;
  label: string;
  accentColor: string;
}

export const REDEEM_META: Record<RedeemKind, RedeemMetadata> = {
  tnt: {
    kind: 'tnt',
    command: '!tnt',
    label: 'TNT',
    accentColor: '#ff3b30',
  },
  meteor: {
    kind: 'meteor',
    command: '!meteor',
    label: 'METEOR',
    accentColor: '#ff8a1f',
  },
  speedboost: {
    kind: 'speedboost',
    command: '!speed',
    label: 'SPEED BOOST',
    accentColor: '#22d3ee',
  },
};

/**
 * Parses a YouTube Live Chat message into a supported redeem action.
 * Accepts leading/trailing whitespace and common aliases like !speed / !speedboost / !boost.
 */
export function parseLiveChatCommand(message: string): RedeemKind | null {
  const token = message.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (token === '!tnt') return 'tnt';
  if (token === '!meteor') return 'meteor';
  if (token === '!speed' || token === '!speedboost' || token === '!boost') {
    return 'speedboost';
  }
  return null;
}
