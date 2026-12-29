import { getPlatformBySeq } from './course';
import { CourseDef, PlayerState, RedeemKind } from './types';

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

/**
 * Computes a world-space TNT drop position slightly in front of the player
 * along their upcoming auto-run path so it lands visibly ahead of them.
 */
export function computeTntDropTarget(
  player: Pick<PlayerState, 'x' | 'y' | 'z' | 'yaw' | 'currentPlatformIndex' | 'jumpArc'>,
  course: CourseDef,
  fallbackDistance = 4.8,
): { x: number; y: number; z: number } {
  const aheadSeq = player.jumpArc
    ? player.jumpArc.targetPlatformIndex + 1
    : player.currentPlatformIndex + 1;
  const aheadPlat =
    getPlatformBySeq(course, aheadSeq) ??
    getPlatformBySeq(course, player.currentPlatformIndex + 1);

  if (aheadPlat) {
    return {
      x: aheadPlat.position.x,
      y: aheadPlat.position.y + aheadPlat.size.y * 0.5,
      z: aheadPlat.position.z,
    };
  }

  return {
    x: player.x - Math.sin(player.yaw) * fallbackDistance,
    y: player.y,
    z: player.z - Math.cos(player.yaw) * fallbackDistance,
  };
}

