import * as THREE from 'three';
import { createAvatarFaceTexture } from './textures';
import { JumpArc } from './types';

export interface AvatarRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headGroup: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  dispose: () => void;
}

export interface AvatarAnimInput {
  speedXZ: number;
  vy: number;
  grounded: boolean;
  jumpArc: JumpArc | null;
  time: number;
  dt: number;
  squashScaleY: number;
  tumbleTimer?: number;
  speedBoostActive?: boolean;
}

/**
 * Builds a polished composite Roblox-style blocky avatar matching the reference image:
 * - Matte charcoal/black shirt & pants
 * - Crisp white sneakers with cool-gray soles & toe trim
 * - Warm peach hands & face with subtle friendly expression
 * - Layered spiky dark brown-black sculpted 3D hair tufts
 */
export function createAvatarRig(maxAnisotropy: number): AvatarRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  // Materials calibrated for distinct roughness contrast (matte fabric vs smooth skin vs rubber sole)
  const clothBlack = track(
    new THREE.MeshStandardMaterial({
      color: 0x0d0f14,
      roughness: 0.88,
      metalness: 0.02,
    }),
  );
  const clothTrim = track(
    new THREE.MeshStandardMaterial({
      color: 0x181c24,
      roughness: 0.78,
      metalness: 0.04,
    }),
  );
  const skinMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xebb999,
      roughness: 0.62,
      metalness: 0.02,
    }),
  );
  const faceTex = track(createAvatarFaceTexture(maxAnisotropy));
  const faceMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: faceTex,
      roughness: 0.62,
      metalness: 0.02,
    }),
  );
  const hairDark = track(
    new THREE.MeshStandardMaterial({
      color: 0x15100c,
      roughness: 0.82,
      metalness: 0.02,
    }),
  );
  const hairMid = track(
    new THREE.MeshStandardMaterial({
      color: 0x261c15,
      roughness: 0.78,
      metalness: 0.03,
    }),
  );
  const shoeWhite = track(
    new THREE.MeshStandardMaterial({
      color: 0xf6f8fc,
      roughness: 0.42,
      metalness: 0.04,
    }),
  );
  const shoeSole = track(
    new THREE.MeshStandardMaterial({
      color: 0xcbd2de,
      roughness: 0.68,
      metalness: 0.02,
    }),
  );

  // Dimensions (total standing height ≈ 2.05 units, pivoted cleanly at feet Y = 0)
  // Legs: Y = 0.0 to 0.76
  const legGeo = track(new THREE.BoxGeometry(0.39, 0.54, 0.40));
  const shoeUpperGeo = track(new THREE.BoxGeometry(0.41, 0.16, 0.46));
  const shoeSoleGeo = track(new THREE.BoxGeometry(0.42, 0.075, 0.47));
  const shoeCollarGeo = track(new THREE.BoxGeometry(0.42, 0.05, 0.43));
  const shoeTreadGeo = track(new THREE.BoxGeometry(0.34, 0.015, 0.36));

  function buildLeg(side: -1 | 1): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.21, 0.76, 0);

    const pant = new THREE.Mesh(legGeo, clothBlack);
    pant.position.set(0, -0.27, 0);
    pant.castShadow = true;
    pant.receiveShadow = true;
    pivot.add(pant);

    const collar = new THREE.Mesh(shoeCollarGeo, clothTrim);
    collar.position.set(0, -0.54, 0);
    pivot.add(collar);

    const upper = new THREE.Mesh(shoeUpperGeo, shoeWhite);
    upper.position.set(0, -0.62, -0.03);
    upper.castShadow = true;
    pivot.add(upper);

    const sole = new THREE.Mesh(shoeSoleGeo, shoeSole);
    sole.position.set(0, -0.722, -0.03);
    sole.castShadow = true;
    pivot.add(sole);

    // Subtle sole inset detail visible from behind during jumps (matches reference!)
    const tread = new THREE.Mesh(shoeTreadGeo, shoeWhite);
    tread.position.set(0, -0.758, -0.02);
    pivot.add(tread);

    return pivot;
  }

  const leftLegPivot = buildLeg(-1);
  const rightLegPivot = buildLeg(1);
  bodyPivot.add(leftLegPivot, rightLegPivot);

  // Torso: Y = 0.76 to 1.52
  const torsoGeo = track(new THREE.BoxGeometry(0.84, 0.76, 0.44));
  const torso = new THREE.Mesh(torsoGeo, clothBlack);
  torso.position.set(0, 1.14, 0);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyPivot.add(torso);

  // Subtle jacket hem & shoulder yoke trim for crisp silhouette read
  const hemGeo = track(new THREE.BoxGeometry(0.86, 0.08, 0.46));
  const hem = new THREE.Mesh(hemGeo, clothTrim);
  hem.position.set(0, 0.80, 0);
  bodyPivot.add(hem);

  const neckGeo = track(new THREE.CylinderGeometry(0.14, 0.16, 0.12, 12));
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.position.set(0, 1.55, 0);
  bodyPivot.add(neck);

  // Arms: pivoted at shoulder Y = 1.44
  const sleeveGeo = track(new THREE.BoxGeometry(0.36, 0.48, 0.38));
  const cuffGeo = track(new THREE.BoxGeometry(0.37, 0.055, 0.39));
  const handGeo = track(new THREE.BoxGeometry(0.34, 0.23, 0.34));

  function buildArm(side: -1 | 1): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.61, 1.44, 0);

    const sleeve = new THREE.Mesh(sleeveGeo, clothBlack);
    sleeve.position.set(0, -0.21, 0);
    sleeve.castShadow = true;
    sleeve.receiveShadow = true;
    pivot.add(sleeve);

    const cuff = new THREE.Mesh(cuffGeo, clothTrim);
    cuff.position.set(0, -0.45, 0);
    pivot.add(cuff);

    const hand = new THREE.Mesh(handGeo, skinMat);
    hand.position.set(0, -0.57, 0);
    hand.castShadow = true;
    pivot.add(hand);

    return pivot;
  }

  const leftArmPivot = buildArm(-1);
  const rightArmPivot = buildArm(1);
  bodyPivot.add(leftArmPivot, rightArmPivot);

  // Head group: centered around Y = 1.80 (faces -Z forward!)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.56, 0);
  bodyPivot.add(headGroup);

  const headGeo = track(new THREE.BoxGeometry(0.56, 0.54, 0.56));
  const headMaterials = [
    skinMat, // +X
    skinMat, // -X
    skinMat, // +Y
    skinMat, // -Y
    skinMat, // +Z (back)
    faceMat, // -Z (front facing forward!)
  ];
  const head = new THREE.Mesh(headGeo, headMaterials);
  head.position.set(0, 0.27, 0);
  head.castShadow = true;
  head.receiveShadow = true;
  headGroup.add(head);

  // Layered spiky tousled dark brown-black hair sculpted around the head
  const hairBaseGeo = track(new THREE.BoxGeometry(0.62, 0.26, 0.62));
  const hairBase = new THREE.Mesh(hairBaseGeo, hairDark);
  hairBase.position.set(0, 0.45, 0.02);
  hairBase.castShadow = true;
  headGroup.add(hairBase);

  const hairBackGeo = track(new THREE.BoxGeometry(0.60, 0.34, 0.22));
  const hairBack = new THREE.Mesh(hairBackGeo, hairDark);
  hairBack.position.set(0, 0.28, 0.23);
  hairBack.castShadow = true;
  headGroup.add(hairBack);

  const tuftSpecs: Array<{
    pos: [number, number, number];
    size: [number, number, number];
    rot: [number, number, number];
    mid?: boolean;
  }> = [
    // Top volume tufts
    { pos: [0, 0.59, 0.02], size: [0.34, 0.16, 0.36], rot: [0.12, 0.3, -0.06], mid: true },
    { pos: [-0.18, 0.56, -0.08], size: [0.24, 0.15, 0.26], rot: [-0.18, -0.25, 0.25] },
    { pos: [0.19, 0.56, -0.04], size: [0.24, 0.15, 0.28], rot: [-0.15, 0.35, -0.28], mid: true },
    { pos: [0.06, 0.58, 0.20], size: [0.26, 0.18, 0.22], rot: [0.38, 0.18, -0.1] },
    { pos: [-0.15, 0.52, 0.22], size: [0.24, 0.20, 0.20], rot: [0.42, -0.32, 0.18], mid: true },
    // Back tousled spikes (most prominent from chase cam!)
    { pos: [0.18, 0.36, 0.29], size: [0.20, 0.26, 0.18], rot: [0.28, 0.22, -0.26] },
    { pos: [-0.16, 0.34, 0.30], size: [0.22, 0.24, 0.18], rot: [0.25, -0.18, 0.28], mid: true },
    { pos: [0.02, 0.24, 0.31], size: [0.22, 0.22, 0.16], rot: [0.34, 0.08, 0.1] },
    { pos: [0.24, 0.26, 0.16], size: [0.18, 0.24, 0.22], rot: [0.14, 0.3, -0.28], mid: true },
    { pos: [-0.25, 0.27, 0.14], size: [0.18, 0.24, 0.22], rot: [0.12, -0.32, 0.3] },
    // Front bangs & side sweeps
    { pos: [-0.14, 0.45, -0.27], size: [0.22, 0.16, 0.14], rot: [-0.28, -0.2, 0.24], mid: true },
    { pos: [0.14, 0.44, -0.27], size: [0.20, 0.18, 0.14], rot: [-0.3, 0.22, -0.22] },
    { pos: [0.29, 0.38, -0.04], size: [0.14, 0.22, 0.30], rot: [0.06, 0.12, -0.18] },
    { pos: [-0.29, 0.38, -0.04], size: [0.14, 0.22, 0.30], rot: [0.06, -0.12, 0.18], mid: true },
  ];

  tuftSpecs.forEach((spec) => {
    const geo = track(new THREE.BoxGeometry(spec.size[0], spec.size[1], spec.size[2]));
    const tuft = new THREE.Mesh(geo, spec.mid ? hairMid : hairDark);
    tuft.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    tuft.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
    tuft.castShadow = true;
    headGroup.add(tuft);
  });

  return {
    root,
    bodyPivot,
    headGroup,
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

export function updateAvatarAnimation(
  rig: AvatarRig,
  input: AvatarAnimInput,
): void {
  const {
    vy,
    grounded,
    jumpArc,
    time,
    dt,
    squashScaleY,
    tumbleTimer = 0,
    speedBoostActive = false,
  } = input;
  const k = 1 - Math.exp(-18 * dt);

  let targetLeftLegX = 0;
  let targetRightLegX = 0;
  let targetLeftArmX = 0;
  let targetRightArmX = 0;
  let targetLeftArmZ = -0.09;
  let targetRightArmZ = 0.09;
  let targetBodyPitch = 0;
  let targetBodySpinY = 0;
  let targetBodyRollZ = 0;
  let targetBodyBob = 0;
  let immediateRot = false;

  if (jumpArc) {
    const u = Math.min(1, jumpArc.elapsed / jumpArc.duration);
    // Smooth ease-in-out curve for crisp trick rotation snap
    const spinEase = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) * 0.5;
    immediateRot = true;

    if (jumpArc.trick === 'frontflip') {
      // Full 360° forward flip around torso center, tucked knees & arms
      targetBodyPitch = -Math.PI * 2 * spinEase;
      const tuck = Math.sin(u * Math.PI);
      targetLeftLegX = -1.25 * tuck;
      targetRightLegX = -1.1 * tuck;
      targetLeftArmX = 1.15 * tuck;
      targetRightArmX = 1.15 * tuck;
      targetLeftArmZ = -0.22;
      targetRightArmZ = 0.22;
      targetBodyBob = 0.25 * tuck;
    } else if (jumpArc.trick === 'spin360') {
      // Stylish 360° aerial yaw spin with flared arms & high-knee pose
      targetBodySpinY = Math.PI * 2 * spinEase;
      const flare = Math.sin(u * Math.PI);
      targetBodyPitch = -0.22 * flare;
      targetLeftLegX = 0.72 * flare;
      targetRightLegX = -0.95 * flare;
      targetLeftArmX = 0.35 * flare;
      targetRightArmX = -0.35 * flare;
      targetLeftArmZ = -0.78 * flare - 0.12;
      targetRightArmZ = 0.78 * flare + 0.12;
    } else if (jumpArc.trick === 'corkscrew') {
      // Bounce pad special: double-axis corkscrew flip + 360 twist!
      targetBodyPitch = -Math.PI * 2 * spinEase;
      targetBodySpinY = Math.PI * 2 * spinEase;
      targetBodyRollZ = Math.sin(u * Math.PI) * 0.32;
      targetLeftLegX = -0.95 * Math.sin(u * Math.PI);
      targetRightLegX = 0.65 * Math.sin(u * Math.PI);
      targetLeftArmZ = -0.88;
      targetRightArmZ = 0.88;
      targetLeftArmX = 0.55;
      targetRightArmX = -0.45;
      targetBodyBob = 0.22 * Math.sin(u * Math.PI);
    } else {
      // 'stride': Iconic athletic parkour leap matching reference pose + subtle twist
      const arcBell = Math.sin(u * Math.PI);
      targetRightLegX = -0.92 * arcBell + (1 - arcBell) * 0.1;
      targetLeftLegX = 1.02 * arcBell;
      targetLeftArmX = 0.88 * arcBell;
      targetRightArmX = -1.08 * arcBell;
      targetLeftArmZ = -0.38;
      targetRightArmZ = 0.32;
      targetBodyPitch = -0.28 * arcBell;
      targetBodyRollZ = 0.12 * arcBell;
    }
  } else if (tumbleTimer > 0) {
    // Blasted by TNT / Meteor: dramatic mid-air ragdoll tumble!
    immediateRot = true;
    targetBodyPitch = time * 11.5;
    targetBodySpinY = time * 8.2;
    targetBodyRollZ = Math.sin(time * 9.0) * 1.1;
    targetLeftArmX = -1.8 + Math.sin(time * 16) * 0.6;
    targetRightArmX = -1.6 - Math.sin(time * 16) * 0.6;
    targetLeftArmZ = -1.05;
    targetRightArmZ = 1.05;
    targetLeftLegX = Math.sin(time * 14) * 0.9;
    targetRightLegX = -Math.sin(time * 14) * 0.9;
  } else if (!grounded) {
    // Freefall pose if player missed a moving/blinking platform
    targetRightLegX = 0.35;
    targetLeftLegX = -0.45;
    targetLeftArmX = 0.28;
    targetRightArmX = 0.28;
    targetLeftArmZ = -0.68;
    targetRightArmZ = 0.68;
    targetBodyPitch = Math.max(-0.35, vy * 0.015);
  } else {
    // Ready athletic idle bounce waiting for next Jump tap (extra energized during speedboost!)
    const breathFreq = speedBoostActive ? 8.5 : 3.1;
    const breath = Math.sin(time * breathFreq);
    targetBodyBob = breath * 0.032;
    targetLeftArmZ = -0.13 - breath * 0.025;
    targetRightArmZ = 0.13 + breath * 0.025;
    targetLeftArmX = 0.08 + breath * 0.04;
    targetRightArmX = -0.06 - breath * 0.04;
    targetLeftLegX = -0.06;
    targetRightLegX = 0.06;
  }

  rig.leftLegPivot.rotation.x += (targetLeftLegX - rig.leftLegPivot.rotation.x) * k;
  rig.rightLegPivot.rotation.x += (targetRightLegX - rig.rightLegPivot.rotation.x) * k;
  rig.leftArmPivot.rotation.x += (targetLeftArmX - rig.leftArmPivot.rotation.x) * k;
  rig.rightArmPivot.rotation.x += (targetRightArmX - rig.rightArmPivot.rotation.x) * k;
  rig.leftArmPivot.rotation.z += (targetLeftArmZ - rig.leftArmPivot.rotation.z) * k;
  rig.rightArmPivot.rotation.z += (targetRightArmZ - rig.rightArmPivot.rotation.z) * k;

  if (immediateRot) {
    rig.bodyPivot.rotation.x = targetBodyPitch;
    rig.bodyPivot.rotation.y = targetBodySpinY;
    rig.bodyPivot.rotation.z = targetBodyRollZ;
    rig.bodyPivot.position.y = targetBodyBob;
  } else {
    rig.bodyPivot.rotation.x += (targetBodyPitch - rig.bodyPivot.rotation.x) * k;
    rig.bodyPivot.rotation.y += (targetBodySpinY - rig.bodyPivot.rotation.y) * k;
    rig.bodyPivot.rotation.z += (targetBodyRollZ - rig.bodyPivot.rotation.z) * k;
    rig.bodyPivot.position.y += (targetBodyBob - rig.bodyPivot.position.y) * k;
  }

  // Pivot around torso center (~1.05) during flips so character rotates naturally in mid-air
  const invSqrt = 1 / Math.sqrt(Math.max(0.5, squashScaleY));
  rig.bodyPivot.scale.set(invSqrt, squashScaleY, invSqrt);
}
