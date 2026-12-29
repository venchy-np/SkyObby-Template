import {
  CourseDef,
  PlatformDef,
  PropDef,
  StreamGeneratorState,
} from './types';

// Palette calibrated to vibrant, glossy ASMR sky-obby colors
export const OB_COLORS = {
  red: 0xea1c2c,
  coral: 0xff4d6d,
  blue: 0x0e5eff,
  blueBright: 0x1d75ff,
  sky: 0x38bdf8,
  purple: 0x8024ff,
  lavender: 0xa78bfa,
  magenta: 0xc926b8,
  pink: 0xf472b6,
  cyan: 0x06a6c9,
  green: 0x19b54f,
  mint: 0x10b981,
  yellow: 0xf5bd0e,
  lemon: 0xfacc15,
  orange: 0xf2670c,
  peach: 0xfb923c,
  grayDeck: 0x737f92,
  grayTower: 0x7d899d,
  grayDark: 0x5c6678,
  white: 0xf3f6fc,
  gold: 0xf5ab14,
  bounceLime: 0x1ed85d,
} as const;

interface StageTheme {
  name: string;
  colors: number[];
}

const STAGE_THEMES: StageTheme[] = [
  {
    name: 'Azure Curve',
    colors: [OB_COLORS.blue, OB_COLORS.blueBright, OB_COLORS.sky],
  },
  {
    name: 'Rainbow Ribbon',
    colors: [
      OB_COLORS.red,
      OB_COLORS.orange,
      OB_COLORS.yellow,
      OB_COLORS.green,
      OB_COLORS.cyan,
      OB_COLORS.blue,
      OB_COLORS.purple,
    ],
  },
  {
    name: 'Mint Breeze',
    colors: [OB_COLORS.mint, OB_COLORS.cyan, OB_COLORS.sky, OB_COLORS.green],
  },
  {
    name: 'Pastel Pulse',
    colors: [OB_COLORS.pink, OB_COLORS.lavender, OB_COLORS.peach, OB_COLORS.lemon],
  },
  {
    name: 'Sunset Bounce',
    colors: [OB_COLORS.coral, OB_COLORS.orange, OB_COLORS.gold, OB_COLORS.magenta],
  },
  {
    name: 'Berry Cascade',
    colors: [OB_COLORS.purple, OB_COLORS.magenta, OB_COLORS.cyan, OB_COLORS.blueBright],
  },
  {
    name: 'Cloud Meadow',
    colors: [OB_COLORS.green, OB_COLORS.mint, OB_COLORS.lemon, OB_COLORS.sky],
  },
  {
    name: 'Candy Steps',
    colors: [OB_COLORS.coral, OB_COLORS.peach, OB_COLORS.lavender, OB_COLORS.sky],
  },
];

function nextRand(gen: StreamGeneratorState): number {
  gen.rngSeed = (gen.rngSeed * 16807) % 2147483647;
  if (gen.rngSeed <= 0) gen.rngSeed += 2147483646;
  return (gen.rngSeed - 1) / 2147483646;
}

function randRange(gen: StreamGeneratorState, min: number, max: number): number {
  return min + nextRand(gen) * (max - min);
}

function randInt(gen: StreamGeneratorState, min: number, maxInclusive: number): number {
  return Math.floor(randRange(gen, min, maxInclusive + 0.999));
}

export function getPlatformBySeq(
  course: CourseDef,
  seqIndex: number,
): PlatformDef | undefined {
  const idx = seqIndex - course.startSeqIndex;
  if (idx < 0 || idx >= course.platforms.length) return undefined;
  return course.platforms[idx];
}

function advanceCursor(
  gen: StreamGeneratorState,
  dist: number,
  dy: number,
  turnDelta = 0,
): void {
  gen.headingYaw += turnDelta;
  // Clamp heading gently to [-1.35, +1.35] so course weaves playfully forward in sky space
  if (gen.headingYaw > 1.35) gen.headingYaw = 1.35;
  if (gen.headingYaw < -1.35) gen.headingYaw = -1.35;

  const fx = -Math.sin(gen.headingYaw);
  const fz = -Math.cos(gen.headingYaw);
  gen.cursorX += fx * dist;
  gen.cursorZ += fz * dist;
  gen.cursorY += dy;
}

function appendRandomStageSegment(
  course: CourseDef,
  addedPlatforms: PlatformDef[],
  addedProps: PropDef[],
): void {
  const gen = course.generator;
  const stageNum = gen.nextStage;
  const theme = STAGE_THEMES[randInt(gen, 0, STAGE_THEMES.length - 1)];
  const stageName = theme.name;
  course.stageNames[stageNum - 1] = stageName;

  // Choose stage turn bias (left sweep, right sweep, or gentle S-weave)
  const sweepDir = nextRand(gen) < 0.5 ? -1 : 1;
  const isSCurve = nextRand(gen) < 0.4;
  const stepCount = randInt(gen, 7, 10);

  // Pick 1-2 special obstacle events inside this random stage
  const bounceSlot = stageNum >= 2 && nextRand(gen) < 0.65 ? randInt(gen, 1, stepCount - 3) : -1;
  const blinkSlot =
    stageNum >= 2 && nextRand(gen) < 0.7
      ? randInt(gen, 1, Math.max(1, stepCount - 3))
      : -1;
  const movingSlot = stageNum >= 2 && nextRand(gen) < 0.75 ? randInt(gen, 2, stepCount - 2) : -1;
  const towerSlot = stageNum >= 2 && nextRand(gen) < 0.35 ? randInt(gen, 2, stepCount - 2) : -1;

  for (let i = 0; i < stepCount; i++) {
    const seq = gen.nextSeqIndex++;
    const localTurn = isSCurve
      ? Math.sin((i / stepCount) * Math.PI * 2) * 0.16 * sweepDir
      : sweepDir * randRange(gen, 0.04, 0.16);

    const prevWasBounce = i > 0 && i - 1 === bounceSlot;
    const dist = prevWasBounce ? randRange(gen, 7.6, 8.8) : randRange(gen, 5.8, 7.4);
    const dy = prevWasBounce
      ? randRange(gen, 3.0, 3.8)
      : randRange(gen, -0.35, 0.65);

    advanceCursor(gen, dist, dy, localTurn);

    const color = theme.colors[i % theme.colors.length];

    // Special 1: Lime corkscrew bounce pad
    if (i === bounceSlot) {
      const def: PlatformDef = {
        id: `inf-p-${seq}`,
        seqIndex: seq,
        stage: stageNum,
        stageName,
        kind: 'bounce',
        position: { x: gen.cursorX, y: gen.cursorY, z: gen.cursorZ },
        size: { x: 3.8, y: 0.75, z: 3.8 },
        color: OB_COLORS.bounceLime,
        bounceVelocity: 18.8,
      };
      course.platforms.push(def);
      addedPlatforms.push(def);
      continue;
    }

    // Special 2: Synchronized forward-wave blinking tiles (2 consecutive tiles)
    if (i === blinkSlot && !prevWasBounce && i + 1 < stepCount) {
      const def: PlatformDef = {
        id: `inf-p-${seq}`,
        seqIndex: seq,
        stage: stageNum,
        stageName,
        kind: 'blink',
        position: { x: gen.cursorX, y: gen.cursorY, z: gen.cursorZ },
        size: { x: 4.0, y: 0.72, z: 4.0 },
        color: OB_COLORS.orange,
        blink: { period: 4.0, phase: 0.0, solidRatio: 0.7 },
      };
      course.platforms.push(def);
      addedPlatforms.push(def);
      continue;
    }
    if (i === blinkSlot + 1 && blinkSlot >= 0) {
      const def: PlatformDef = {
        id: `inf-p-${seq}`,
        seqIndex: seq,
        stage: stageNum,
        stageName,
        kind: 'blink',
        position: { x: gen.cursorX, y: gen.cursorY, z: gen.cursorZ },
        size: { x: 4.0, y: 0.72, z: 4.0 },
        color: OB_COLORS.yellow,
        blink: { period: 4.0, phase: 3.3, solidRatio: 0.7 },
      };
      course.platforms.push(def);
      addedPlatforms.push(def);
      continue;
    }

    // Special 3: Moving glider or vertical elevator
    if (i === movingSlot && !prevWasBounce) {
      const axisPick = nextRand(gen);
      const axis: 'x' | 'y' | 'z' =
        axisPick < 0.34
          ? 'y'
          : Math.abs(Math.sin(gen.headingYaw)) > 0.6
            ? 'z'
            : 'x';
      const def: PlatformDef = {
        id: `inf-p-${seq}`,
        seqIndex: seq,
        stage: stageNum,
        stageName,
        kind: 'moving',
        position: { x: gen.cursorX, y: gen.cursorY, z: gen.cursorZ },
        size: { x: 4.4, y: 0.76, z: 4.4 },
        color: axis === 'y' ? OB_COLORS.gold : OB_COLORS.mint,
        moving: {
          axis,
          amplitude: axis === 'y' ? randRange(gen, 1.4, 1.8) : randRange(gen, 2.8, 3.4),
          speed: randRange(gen, 1.15, 1.45),
          phase: randRange(gen, 0, Math.PI * 2),
        },
      };
      course.platforms.push(def);
      addedPlatforms.push(def);
      continue;
    }

    // Standard tactile ASMR platform (wider landing pad right after bounce!)
    const sizeW = prevWasBounce ? 5.0 : randRange(gen, 3.2, 4.3);
    const sizeD = prevWasBounce ? 5.0 : randRange(gen, 3.1, 4.2);
    const isTowerFloor = i === towerSlot && !prevWasBounce;

    const def: PlatformDef = {
      id: `inf-p-${seq}`,
      seqIndex: seq,
      stage: stageNum,
      stageName,
      kind: 'static',
      position: { x: gen.cursorX, y: gen.cursorY, z: gen.cursorZ },
      size: {
        x: isTowerFloor ? 6.0 : sizeW,
        y: isTowerFloor ? 0.9 : 0.74,
        z: isTowerFloor ? 5.6 : sizeD,
      },
      color: isTowerFloor ? OB_COLORS.grayDeck : color,
    };
    course.platforms.push(def);
    addedPlatforms.push(def);

    if (isTowerFloor) {
      // Align window tower cleanly along local travel direction
      const platTopY = gen.cursorY + 0.45;
      const towerProp: PropDef = {
        id: `inf-tower-${seq}`,
        seqAnchor: seq,
        kind: 'window-tower',
        position: { x: gen.cursorX, y: platTopY - 19.65, z: gen.cursorZ },
        size: { x: 5.2, y: 27.5, z: 6.2 },
        color: OB_COLORS.grayTower,
        yaw: gen.headingYaw,
      };
      course.props.push(towerProp);
      addedProps.push(towerProp);
    }
  }

  // Stage-ending Checkpoint Monument
  const cpSeq = gen.nextSeqIndex++;
  const cpIdx = gen.nextCheckpointIndex++;
  advanceCursor(gen, 7.6, -0.15, 0);

  const nextThemeHint = STAGE_THEMES[randInt(gen, 0, STAGE_THEMES.length - 1)].name;
  const cpDef: PlatformDef = {
    id: `cp-${cpIdx}`,
    seqIndex: cpSeq,
    stage: stageNum + 1,
    stageName: nextThemeHint,
    kind: 'checkpoint',
    checkpointIndex: cpIdx,
    position: { x: gen.cursorX, y: gen.cursorY, z: gen.cursorZ },
    size: { x: 8.8, y: 2.0, z: 8.2 },
    color: OB_COLORS.grayDeck,
    portalYaw: gen.headingYaw,
    hasBackTier: true,
    label: stageName,
  };
  course.platforms.push(cpDef);
  addedPlatforms.push(cpDef);

  gen.nextStage += 1;
}

export interface StreamUpdateResult {
  addedPlatforms: PlatformDef[];
  addedProps: PropDef[];
  removedPlatformIds: string[];
  removedPropIds: string[];
}

/**
 * Generates platforms ahead of the player and prunes crossed platforms/props behind
 * so memory, draw calls, and scene nodes stay tiny and constant across an infinite run.
 */
export function streamCourseWindow(
  course: CourseDef,
  currentSeq: number,
  checkpointSeq: number,
  aheadCount = 14,
  behindKeep = 4,
): StreamUpdateResult {
  const addedPlatforms: PlatformDef[] = [];
  const addedProps: PropDef[] = [];
  const removedPlatformIds: string[] = [];
  const removedPropIds: string[] = [];

  if (!course.infinite) {
    return { addedPlatforms, addedProps, removedPlatformIds, removedPropIds };
  }

  // 1. Generate new random stages ahead until buffer >= aheadCount
  while (course.generator.nextSeqIndex - 1 - currentSeq < aheadCount) {
    appendRandomStageSegment(course, addedPlatforms, addedProps);
  }

  // 2. Remove crossed platforms behind active checkpoint & trailing window
  const safeTailSeq = Math.max(0, Math.min(checkpointSeq, currentSeq - behindKeep));
  if (safeTailSeq > course.startSeqIndex) {
    let removeCount = 0;
    while (
      removeCount < course.platforms.length - 1 &&
      course.platforms[removeCount].seqIndex < safeTailSeq
    ) {
      removedPlatformIds.push(course.platforms[removeCount].id);
      removeCount++;
    }
    if (removeCount > 0) {
      course.platforms.splice(0, removeCount);
      course.startSeqIndex = course.platforms[0].seqIndex;
    }

    // Remove props attached to pruned platforms
    for (let i = course.props.length - 1; i >= 0; i--) {
      if (course.props[i].seqAnchor < safeTailSeq) {
        removedPropIds.push(course.props[i].id);
        course.props.splice(i, 1);
      }
    }
  }

  return { addedPlatforms, addedProps, removedPlatformIds, removedPropIds };
}

export function buildCourse(seed?: number): CourseDef {
  const initialSeed =
    seed !== undefined
      ? Math.max(1, Math.floor(seed) % 2147483646)
      : Math.floor(Math.random() * 2000000000) + 1000;

  const platforms: PlatformDef[] = [
    {
      id: 's1-start',
      seqIndex: 0,
      stage: 1,
      stageName: 'Crimson Start',
      kind: 'checkpoint',
      checkpointIndex: 0,
      position: { x: 0, y: -0.45, z: 0 },
      size: { x: 6.4, y: 0.9, z: 6.8 },
      color: OB_COLORS.red,
      portalYaw: 0,
      label: 'Crimson Start',
    },
    {
      id: 's1-r1',
      seqIndex: 1,
      stage: 1,
      stageName: 'Crimson Start',
      kind: 'static',
      position: { x: 0, y: 0.0, z: -7.4 },
      size: { x: 5.0, y: 0.82, z: 4.1 },
      color: OB_COLORS.red,
    },
    {
      id: 's1-r2',
      seqIndex: 2,
      stage: 1,
      stageName: 'Crimson Start',
      kind: 'static',
      position: { x: 0, y: 0.45, z: -13.7 },
      size: { x: 5.0, y: 0.82, z: 4.1 },
      color: OB_COLORS.red,
    },
    {
      id: 's1-r3',
      seqIndex: 3,
      stage: 1,
      stageName: 'Crimson Start',
      kind: 'static',
      position: { x: 0, y: 0.9, z: -20.0 },
      size: { x: 5.0, y: 0.82, z: 4.1 },
      color: OB_COLORS.red,
    },
    {
      id: 's1-r4',
      seqIndex: 4,
      stage: 1,
      stageName: 'Crimson Start',
      kind: 'static',
      position: { x: 0, y: 1.35, z: -26.3 },
      size: { x: 5.0, y: 0.82, z: 4.1 },
      color: OB_COLORS.red,
    },
    {
      id: 'cp-1',
      seqIndex: 5,
      stage: 2,
      stageName: 'Sky Stream',
      kind: 'checkpoint',
      checkpointIndex: 1,
      position: { x: 0, y: 1.0, z: -34.2 },
      size: { x: 9.6, y: 2.2, z: 8.2 },
      color: OB_COLORS.grayDeck,
      portalYaw: 0,
      hasBackTier: true,
      label: 'Crimson Start',
    },
  ];

  const course: CourseDef = {
    platforms,
    hazards: [],
    props: [],
    startSeqIndex: 0,
    infinite: true,
    stageNames: ['Crimson Start'],
    generator: {
      nextSeqIndex: 6,
      nextStage: 2,
      nextCheckpointIndex: 2,
      cursorX: 0,
      cursorY: 1.35,
      cursorZ: -34.2,
      headingYaw: 0,
      rngSeed: initialSeed,
    },
    killY: -16.5,
  };

  // Pre-populate the opening horizon well past the sky mist so streaming is seamless
  streamCourseWindow(course, 0, 0, 18, 4);

  return course;
}
