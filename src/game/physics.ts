import { getPlatformBySeq } from './course';
import {
  CourseDef,
  InputState,
  JumpArc,
  JumpTrick,
  PHYSICS,
  PhysicsEvent,
  PlatformDef,
  PlayerState,
  SpinnerHazard,
  Vec3,
} from './types';

export interface PlatformPose {
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  solid: boolean;
  warning: boolean;
  opacity: number;
}

export function evaluatePlatformPose(
  p: PlatformDef,
  time: number,
  prevTime?: number,
): PlatformPose {
  let x = p.position.x;
  let y = p.position.y;
  let z = p.position.z;
  let dx = 0;
  let dy = 0;
  let dz = 0;

  if (p.moving) {
    const { axis, amplitude, speed, phase } = p.moving;
    const offsetNow = Math.sin(time * speed + phase) * amplitude;
    const offsetPrev =
      prevTime !== undefined
        ? Math.sin(prevTime * speed + phase) * amplitude
        : offsetNow;
    const delta = offsetNow - offsetPrev;

    if (axis === 'x') {
      x += offsetNow;
      dx = delta;
    } else if (axis === 'y') {
      y += offsetNow;
      dy = delta;
    } else {
      z += offsetNow;
      dz = delta;
    }
  }

  let solid = true;
  let warning = false;
  let opacity = 1;

  if (p.blink) {
    const { period, phase, solidRatio } = p.blink;
    const cycle = (((time + phase) % period) + period) % period;
    const t = cycle / period;
    if (t < solidRatio) {
      solid = true;
      const warnStart = Math.max(0, solidRatio - 0.24);
      if (t >= warnStart) {
        warning = true;
        const pulse = Math.sin((t - warnStart) * 38) * 0.5 + 0.5;
        opacity = 0.55 + pulse * 0.45;
      }
    } else {
      solid = false;
      warning = false;
      opacity = 0.14;
    }
  }

  return { x, y, z, dx, dy, dz, solid, warning, opacity };
}

export function computeLookYaw(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  fallback = 0,
): number {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  if (Math.hypot(dx, dz) < 0.05) return fallback;
  return Math.atan2(-dx, -dz);
}

export interface CameraAim {
  yaw: number;
  pitch: number;
  aimX: number;
  aimY: number;
  aimZ: number;
}

export function computeCameraAim(
  player: PlayerState,
  course: CourseDef,
  fallbackYaw: number,
): CameraAim {
  let aimX = player.x - Math.sin(fallbackYaw) * 8;
  let aimY = player.y;
  let aimZ = player.z - Math.cos(fallbackYaw) * 8;

  if (player.jumpArc) {
    const arc = player.jumpArc;
    const u = Math.min(1, arc.elapsed / arc.duration);
    const afterPlat = getPlatformBySeq(course, arc.targetPlatformIndex + 1);

    const blendNext = afterPlat && u > 0.5 ? (u - 0.5) * 2 * 0.65 : 0;
    const nextX = afterPlat ? afterPlat.position.x : arc.targetX;
    const nextY = afterPlat
      ? afterPlat.position.y + afterPlat.size.y * 0.5
      : arc.targetY;
    const nextZ = afterPlat ? afterPlat.position.z : arc.targetZ;

    aimX = arc.targetX + (nextX - arc.targetX) * blendNext;
    aimY = arc.targetY + (nextY - arc.targetY) * blendNext;
    aimZ = arc.targetZ + (nextZ - arc.targetZ) * blendNext;
  } else {
    const nextPlat = getPlatformBySeq(course, player.currentPlatformIndex + 1);
    if (nextPlat) {
      aimX = nextPlat.position.x;
      aimY = nextPlat.position.y + nextPlat.size.y * 0.5;
      aimZ = nextPlat.position.z;
    }
  }

  const yaw = computeLookYaw(player.x, player.z, aimX, aimZ, fallbackYaw);
  const distXZ = Math.max(4, Math.hypot(aimX - player.x, aimZ - player.z));
  const slope = (aimY - player.y) / distXZ;
  const pitch = Math.max(0.14, Math.min(0.32, 0.24 - slope * 0.26));

  return { yaw, pitch, aimX, aimY, aimZ };
}

function findNextCheckpointSeq(course: CourseDef, fromSeq: number): number {
  for (let i = 0; i < course.platforms.length; i++) {
    const p = course.platforms[i];
    if (p.seqIndex > fromSeq && p.kind === 'checkpoint') {
      return p.seqIndex;
    }
  }
  return fromSeq + 9;
}

export function createInitialPlayerState(course: CourseDef): PlayerState {
  const spawn = course.platforms[0];
  const next = course.platforms[1] ?? spawn;
  const spawnTop = spawn.position.y + spawn.size.y * 0.5;
  const startPos: Vec3 = {
    x: spawn.position.x,
    y: spawnTop,
    z: spawn.position.z + 1.0,
  };
  const initialYaw = computeLookYaw(
    startPos.x,
    startPos.z,
    next.position.x,
    next.position.z,
    spawn.portalYaw ?? 0,
  );
  const stageEndSeq = findNextCheckpointSeq(course, spawn.seqIndex);

  return {
    x: startPos.x,
    y: startPos.y,
    z: startPos.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: initialYaw,
    grounded: true,
    groundPlatformId: spawn.id,
    currentPlatformIndex: spawn.seqIndex,
    jumpArc: null,
    jumpCount: 0,
    jumpBufferTimer: 0,
    checkpointIndex: 0,
    checkpointPlatformIndex: spawn.seqIndex,
    checkpointPos: { ...startPos },
    checkpointYaw: initialYaw,
    stage: 1,
    stageName: course.stageNames[0] ?? 'Crimson Start',
    stageStartSeq: spawn.seqIndex,
    stageEndSeq,
    falls: 0,
    maxSeqReached: spawn.seqIndex,
    maxProgress: 0,
    elapsedTime: 0,
    finished: false,
    distanceTraveled: 0,
    lastLandingSpeed: 0,
    lastEvent: null,
    hitInvulnTimer: 0,
    speedBoostTimer: 0,
    tumbleTimer: 0,
  };
}

export function respawnPlayer(state: PlayerState, course: CourseDef): PhysicsEvent {
  const cpPlat =
    getPlatformBySeq(course, state.checkpointPlatformIndex) ?? course.platforms[0];
  const nextPlat = getPlatformBySeq(course, cpPlat.seqIndex + 1) ?? cpPlat;
  const topY = cpPlat.position.y + cpPlat.size.y * 0.5;

  state.x = cpPlat.position.x;
  state.y = topY;
  state.z = cpPlat.position.z;
  state.vx = 0;
  state.vy = 0;
  state.vz = 0;
  state.yaw = computeLookYaw(
    state.x,
    state.z,
    nextPlat.position.x,
    nextPlat.position.z,
    state.checkpointYaw,
  );
  state.grounded = true;
  state.groundPlatformId = cpPlat.id;
  state.currentPlatformIndex = cpPlat.seqIndex;
  state.jumpArc = null;
  state.jumpBufferTimer = 0;
  state.falls += 1;
  state.hitInvulnTimer = 0.65;
  state.tumbleTimer = 0;

  const ev: PhysicsEvent = {
    type: 'respawn',
    stage: state.stage,
    x: state.x,
    y: state.y,
    z: state.z,
  };
  state.lastEvent = ev;
  return ev;
}

export function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function checkSpinnerCollision(
  player: PlayerState,
  hazard: SpinnerHazard,
  time: number,
): boolean {
  const barY = hazard.pivot.y + hazard.heightOffset;
  const playerBottom = player.y;
  const playerTop = player.y + PHYSICS.PLAYER_HEIGHT;
  const halfT = hazard.thickness * 0.5;

  if (playerTop < barY - halfT || playerBottom > barY + halfT) {
    return false;
  }

  const angle = hazard.phase + time * hazard.speed;
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const rx = player.x - hazard.pivot.x;
  const rz = player.z - hazard.pivot.z;

  const localX = rx * cos - rz * sin;
  const localZ = rx * sin + rz * cos;

  const halfLen = hazard.length * 0.5;
  const pad = PHYSICS.PLAYER_HALF_W * 0.68;
  return Math.abs(localX) <= halfLen + pad && Math.abs(localZ) <= halfT + pad;
}

export function computeStageProgress(
  player: PlayerState,
  _course: CourseDef,
): number {
  const span = Math.max(1, player.stageEndSeq - player.stageStartSeq);
  const done = Math.max(0, player.currentPlatformIndex - player.stageStartSeq);
  return Math.max(0, Math.min(100, Math.round((done / span) * 100)));
}

const TRICK_CYCLE: JumpTrick[] = ['stride', 'frontflip', 'spin360'];

export function estimateJumpDuration(
  fromX: number,
  fromY: number,
  fromZ: number,
  targetX: number,
  targetY: number,
  targetZ: number,
  speedBoostActive: boolean,
  isBounce = false,
): number {
  const distXZ = Math.hypot(targetX - fromX, targetZ - fromZ);
  const dy = targetY - fromY;
  const baseDuration = isBounce
    ? Math.max(0.54, Math.min(0.74, 0.42 + distXZ * 0.028))
    : Math.max(0.4, Math.min(0.62, 0.33 + distXZ * 0.024 + Math.max(0, dy) * 0.028));
  return speedBoostActive ? baseDuration * 0.56 : baseDuration;
}

/**
 * Pure auto-play decision helper: returns true when the avatar is grounded
 * and the upcoming platform will be solid and aligned on landing.
 */
export function shouldAutoJump(
  state: PlayerState,
  course: CourseDef,
  time: number,
  cooldownRemaining: number,
): boolean {
  if (state.finished || !state.grounded || state.jumpArc !== null) return false;
  if (cooldownRemaining > 0) return false;

  const nextPlat = getPlatformBySeq(course, state.currentPlatformIndex + 1);
  if (!nextPlat) return false;

  const targetX = nextPlat.position.x;
  const targetZ = nextPlat.position.z;
  const targetY = nextPlat.position.y + nextPlat.size.y * 0.5;
  const estDuration = estimateJumpDuration(
    state.x,
    state.y,
    state.z,
    targetX,
    targetY,
    targetZ,
    state.speedBoostTimer > 0,
    false,
  );

  const landingPose = evaluatePlatformPose(nextPlat, time + estDuration);
  if (!landingPose.solid) return false;

  if (nextPlat.kind === 'moving' && nextPlat.moving) {
    const halfX = nextPlat.size.x * 0.5 + PHYSICS.PLAYER_HALF_W * 0.45;
    const halfZ = nextPlat.size.z * 0.5 + PHYSICS.PLAYER_HALF_D * 0.45;
    const alignedX = Math.abs(landingPose.x - nextPlat.position.x) <= halfX * 0.72;
    const alignedZ = Math.abs(landingPose.z - nextPlat.position.z) <= halfZ * 0.72;
    if (!alignedX || !alignedZ) return false;
  }

  return true;
}

function buildNextJumpArc(
  state: PlayerState,
  course: CourseDef,
  time: number,
  isBounce: boolean,
): JumpArc | null {
  const nextSeq = state.currentPlatformIndex + 1;
  const targetPlat = getPlatformBySeq(course, nextSeq);
  if (!targetPlat) return null;

  const pose = evaluatePlatformPose(targetPlat, time);

  // Aim at the platform's center (for moving platforms, snap the moving axis to rail center so timing matters)
  const targetX =
    targetPlat.kind === 'moving' && targetPlat.moving?.axis === 'x'
      ? targetPlat.position.x
      : pose.x;
  const targetZ =
    targetPlat.kind === 'moving' && targetPlat.moving?.axis === 'z'
      ? targetPlat.position.z
      : pose.z;
  const targetY = pose.y + targetPlat.size.y * 0.5;

  const distXZ = Math.hypot(targetX - state.x, targetZ - state.z);
  const dy = targetY - state.y;

  const duration = estimateJumpDuration(
    state.x,
    state.y,
    state.z,
    targetX,
    targetY,
    targetZ,
    state.speedBoostTimer > 0,
    isBounce,
  );

  const peakHeight = isBounce
    ? Math.max(4.4, Math.abs(dy) * 0.45 + 3.2)
    : Math.max(1.85, distXZ * 0.22 + Math.max(0, dy) * 0.25);

  const trick: JumpTrick = isBounce
    ? 'corkscrew'
    : TRICK_CYCLE[state.jumpCount % TRICK_CYCLE.length];

  return {
    startX: state.x,
    startY: state.y,
    startZ: state.z,
    targetX,
    targetY,
    targetZ,
    targetPlatformIndex: nextSeq,
    elapsed: 0,
    duration,
    peakHeight,
    trick,
    isBounce,
  };
}

/**
 * Evaluates a smooth parabola between startY and targetY that peaks above both.
 */
export function evaluateArcY(
  startY: number,
  targetY: number,
  peakHeight: number,
  u: number,
): number {
  const linear = startY + (targetY - startY) * u;
  const apexY = Math.max(startY, targetY) + peakHeight;
  const midLinear = (startY + targetY) * 0.5;
  const arcOffset = Math.max(0.8, apexY - midLinear);
  return linear + 4 * arcOffset * u * (1 - u);
}

export function stepPlayerPhysics(
  state: PlayerState,
  course: CourseDef,
  input: InputState,
  time: number,
  rawDt: number,
): PhysicsEvent[] {
  const dt = Math.min(Math.max(rawDt, 0), PHYSICS.MAX_DT);
  const events: PhysicsEvent[] = [];
  state.lastEvent = null;

  if (state.finished || dt <= 0) {
    return events;
  }

  const prevTime = time - dt;
  state.elapsedTime += dt;
  if (state.hitInvulnTimer > 0) {
    state.hitInvulnTimer = Math.max(0, state.hitInvulnTimer - dt);
  }
  if (state.speedBoostTimer > 0) {
    state.speedBoostTimer = Math.max(0, state.speedBoostTimer - dt);
  }
  if (state.tumbleTimer > 0) {
    state.tumbleTimer = Math.max(0, state.tumbleTimer - dt);
  }

  if (input.jumpJustPressed) {
    state.jumpBufferTimer = PHYSICS.JUMP_BUFFER_TIME;
  } else {
    state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
  }

  // Carry player with grounded platform (and handle blinking platform vanishing)
  if (state.grounded && state.groundPlatformId) {
    const groundPlat = getPlatformBySeq(course, state.currentPlatformIndex);
    if (groundPlat) {
      const pose = evaluatePlatformPose(groundPlat, time, prevTime);
      if (pose.solid) {
        state.x += pose.dx;
        state.y += pose.dy;
        state.z += pose.dz;
      } else {
        state.grounded = false;
        state.groundPlatformId = null;
        state.vy = -1.5;
      }
    }
  }

  // Smoothly face toward next obby platform while grounded
  const nextPlat = getPlatformBySeq(course, state.currentPlatformIndex + 1);
  if (nextPlat && state.grounded) {
    const nextPose = evaluatePlatformPose(nextPlat, time);
    const targetYaw = computeLookYaw(state.x, state.z, nextPose.x, nextPose.z, state.yaw);
    const diff = shortestAngleDelta(state.yaw, targetYaw);
    state.yaw += diff * (1 - Math.exp(-PHYSICS.TURN_RATE * dt));
  }

  // Trigger jump to next obby when grounded & jump buffered
  if (state.grounded && state.jumpBufferTimer > 0) {
    const arc = buildNextJumpArc(state, course, time, false);
    if (arc) {
      state.jumpArc = arc;
      state.grounded = false;
      state.groundPlatformId = null;
      state.jumpBufferTimer = 0;
      state.jumpCount += 1;
      state.yaw = computeLookYaw(
        arc.startX,
        arc.startZ,
        arc.targetX,
        arc.targetZ,
        state.yaw,
      );
      const ev: PhysicsEvent = {
        type: 'jump',
        trick: arc.trick,
        x: state.x,
        y: state.y,
        z: state.z,
      };
      state.lastEvent = ev;
      events.push(ev);
    }
  }

  const prevX = state.x;
  const prevY = state.y;
  const prevZ = state.z;

  if (state.jumpArc) {
    const arc = state.jumpArc;
    arc.elapsed += dt;
    const u = Math.min(1, arc.elapsed / arc.duration);

    state.x = arc.startX + (arc.targetX - arc.startX) * u;
    state.z = arc.startZ + (arc.targetZ - arc.startZ) * u;
    state.y = evaluateArcY(arc.startY, arc.targetY, arc.peakHeight, u);

    state.vx = (state.x - prevX) / dt;
    state.vy = (state.y - prevY) / dt;
    state.vz = (state.z - prevZ) / dt;

    if (u >= 1) {
      const targetPlat = getPlatformBySeq(course, arc.targetPlatformIndex);
      if (targetPlat) {
        const targetPose = evaluatePlatformPose(targetPlat, time);
        const halfX = targetPlat.size.x * 0.5 + PHYSICS.PLAYER_HALF_W * 0.45;
        const halfZ = targetPlat.size.z * 0.5 + PHYSICS.PLAYER_HALF_D * 0.45;
        const onPlatXZ =
          Math.abs(state.x - targetPose.x) <= halfX &&
          Math.abs(state.z - targetPose.z) <= halfZ;

        state.jumpArc = null;

        if (targetPose.solid && onPlatXZ) {
          const landingTopY = targetPose.y + targetPlat.size.y * 0.5;
          state.y = landingTopY;
          state.currentPlatformIndex = arc.targetPlatformIndex;
          state.maxSeqReached = Math.max(state.maxSeqReached, arc.targetPlatformIndex);
          state.stage = Math.max(state.stage, targetPlat.stage);
          state.stageName =
            course.stageNames[state.stage - 1] ?? targetPlat.stageName ?? state.stageName;

          if (targetPlat.kind === 'bounce') {
            const bounceArc = buildNextJumpArc(state, course, time, true);
            if (bounceArc) {
              state.jumpArc = bounceArc;
              state.grounded = false;
              state.groundPlatformId = null;
              state.jumpCount += 1;
              state.yaw = computeLookYaw(
                bounceArc.startX,
                bounceArc.startZ,
                bounceArc.targetX,
                bounceArc.targetZ,
                state.yaw,
              );
              const ev: PhysicsEvent = {
                type: 'bounce',
                intensity: 1,
                trick: bounceArc.trick,
                platformId: targetPlat.id,
                x: state.x,
                y: state.y,
                z: state.z,
              };
              state.lastEvent = ev;
              events.push(ev);
            }
          } else {
            state.vx = 0;
            state.vy = 0;
            state.vz = 0;
            state.grounded = true;
            state.groundPlatformId = targetPlat.id;
            state.lastLandingSpeed = 12;

            const landEv: PhysicsEvent = {
              type: 'land',
              intensity: arc.isBounce ? 0.95 : 0.65,
              platformId: targetPlat.id,
              x: state.x,
              y: state.y,
              z: state.z,
            };
            state.lastEvent = landEv;
            events.push(landEv);

            if (
              targetPlat.kind === 'checkpoint' &&
              targetPlat.checkpointIndex !== undefined &&
              targetPlat.checkpointIndex > state.checkpointIndex
            ) {
              state.checkpointIndex = targetPlat.checkpointIndex;
              state.checkpointPlatformIndex = arc.targetPlatformIndex;
              state.stage = targetPlat.stage;
              state.stageStartSeq = arc.targetPlatformIndex;
              state.stageEndSeq = findNextCheckpointSeq(course, arc.targetPlatformIndex);
              state.stageName =
                course.stageNames[targetPlat.stage - 1] ??
                targetPlat.stageName ??
                `Stage ${targetPlat.stage}`;
              state.checkpointPos = {
                x: targetPlat.position.x,
                y: landingTopY,
                z: targetPlat.position.z,
              };
              const following =
                getPlatformBySeq(course, arc.targetPlatformIndex + 1) ?? targetPlat;
              state.checkpointYaw = computeLookYaw(
                targetPlat.position.x,
                targetPlat.position.z,
                following.position.x,
                following.position.z,
                state.yaw,
              );
              const cpEv: PhysicsEvent = {
                type: 'checkpoint',
                stage: targetPlat.stage,
                label: state.stageName,
                platformId: targetPlat.id,
                x: state.x,
                y: landingTopY + 2.0,
                z: state.z,
              };
              state.lastEvent = cpEv;
              events.push(cpEv);
            }
          }
        } else {
          // Missed vanished blinking tile or swung-away moving platform -> fall!
          state.grounded = false;
          state.groundPlatformId = null;
          state.vx *= 0.25;
          state.vz *= 0.25;
          state.vy = -4.0;
        }
      } else {
        state.jumpArc = null;
      }
    }
  } else if (!state.grounded) {
    state.vy = Math.max(
      -PHYSICS.MAX_FALL_SPEED,
      state.vy - PHYSICS.GRAVITY * dt,
    );
    state.x += state.vx * dt;
    state.y += state.vy * dt;
    state.z += state.vz * dt;
  }

  // Dynamic killY relative to checkpoint elevation so infinite vertical climbs/descents respawn crisply
  const dynamicKillY = state.checkpointPos.y - 17;
  if (state.y < dynamicKillY) {
    events.push(respawnPlayer(state, course));
    return events;
  }

  state.maxProgress = computeStageProgress(state, course);

  return events;
}

/**
 * Blasts the player skyward and sideways into a tumble from a TNT or Meteor explosion.
 */
export function applyBlastKnockback(
  state: PlayerState,
  blastX: number,
  blastZ: number,
  power = 1,
): void {
  const dx = state.x - blastX;
  const dz = state.z - blastZ;
  const dist = Math.hypot(dx, dz);

  // Push away from explosion center (or backward along facing if centered directly on player)
  const dirX = dist > 0.12 ? dx / dist : Math.sin(state.yaw);
  const dirZ = dist > 0.12 ? dz / dist : Math.cos(state.yaw);

  state.jumpArc = null;
  state.grounded = false;
  state.groundPlatformId = null;
  state.vx = dirX * 8.2 * power;
  state.vz = dirZ * 8.2 * power;
  state.vy = 13.5 * power;
  state.tumbleTimer = 1.6;
}

