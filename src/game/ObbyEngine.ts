import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SoundEngine } from './audio';
import { AvatarRig, createAvatarRig, updateAvatarAnimation } from './character';
import { buildCourse, streamCourseWindow } from './course';
import {
  applyBlastKnockback,
  computeCameraAim,
  createInitialPlayerState,
  evaluatePlatformPose,
  shortestAngleDelta,
  stepPlayerPhysics,
} from './physics';
import { REDEEM_META, parseLiveChatCommand } from './redeems';
import { RibbonTrail } from './ribbon';
import {
  createBouncePadTexture,
  createCloudTexture,
  createConcreteBumpTexture,
  createContactShadowTexture,
  createMeteorTexture,
  createPlasticBumpTexture,
  createPortalGlowTexture,
  createSkyTexture,
  createTntSideTexture,
  createTntTopTexture,
} from './textures';
import {
  CourseDef,
  GamePhase,
  HudSnapshot,
  PHYSICS,
  PlatformDef,
  PlayerState,
  PropDef,
  RedeemKind,
  RedeemToast,
} from './types';

const BEST_JUMPS_KEY = 'sky_obby_best_jumps_v1';

interface PlatformRuntime {
  def: PlatformDef;
  group: THREE.Group;
  mainMesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  railMesh?: THREE.Mesh;
  portalMat?: THREE.MeshStandardMaterial;
  glowSprite?: THREE.Sprite;
  activated?: boolean;
  activateFlash: number;
  sinkOffset: number;
  sinkVel: number;
  ownedDisposables: Array<{ dispose: () => void }>;
}

interface PropRuntime {
  id: string;
  group: THREE.Group;
}

interface CloudInstance {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  baseX: number;
  baseY: number;
  baseZ: number;
  driftSpeed: number;
  driftRange: number;
  phase: number;
  isUpper: boolean;
}

interface RippleSlot {
  active: boolean;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  startScale: number;
}

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  vRotX: number;
  vRotY: number;
  life: number;
  maxLife: number;
  scale: number;
  color: THREE.Color;
}

interface FallingRedeemRuntime {
  kind: 'tnt' | 'meteor';
  group: THREE.Group;
  mainMesh: THREE.Mesh;
  flashMesh?: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  targetY: number;
  fuseTimer: number;
  fuseMax: number;
  bounced: boolean;
  phase: 'falling' | 'fusing';
  trailAccum: number;
}

const PARTICLE_POOL_SIZE = 96;
const RIPPLE_POOL_SIZE = 6;
const CLOUD_POOL_SIZE = 28;

// Pre-allocated scratch math objects (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _colTmp = new THREE.Color();

export function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class ObbyEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private course: CourseDef;
  private player: PlayerState;
  private avatar: AvatarRig;
  private sound = new SoundEngine();

  // Shared GPU resources & caches (eliminates geometry/material allocation churn during infinite play)
  private unitBoxGeo: THREE.BoxGeometry;
  private sharedPlasticBump: THREE.CanvasTexture;
  private sharedConcreteBump: THREE.CanvasTexture;
  private sharedBounceTex: THREE.CanvasTexture;
  private sharedPortalGlowTex: THREE.CanvasTexture;
  private sharedGrayDeckMat: THREE.MeshStandardMaterial;
  private sharedBackTierMat: THREE.MeshStandardMaterial;
  private sharedTowerMat: THREE.MeshStandardMaterial;
  private sharedBounceMat: THREE.MeshStandardMaterial;
  private sharedRailMat: THREE.MeshStandardMaterial;
  private sharedTntGeo: THREE.BoxGeometry;
  private sharedTntMaterials: THREE.MeshStandardMaterial[];
  private sharedTntFlashMat: THREE.MeshBasicMaterial;
  private sharedMeteorGeo: THREE.IcosahedronGeometry;
  private sharedMeteorMat: THREE.MeshStandardMaterial;
  private staticMatCache = new Map<number, THREE.MeshStandardMaterial>();
  private trimMatCache = new Map<number, THREE.MeshStandardMaterial>();

  private platformRuntimes: PlatformRuntime[] = [];
  private platformMap = new Map<string, PlatformRuntime>();
  private propRuntimes: PropRuntime[] = [];
  private clouds: CloudInstance[] = [];
  private ripples: RippleSlot[] = [];
  private rippleCursor = 0;
  private contactShadowMesh: THREE.Mesh;
  private ribbonTrail: RibbonTrail;
  private activeHazards: FallingRedeemRuntime[] = [];

  // Pooled zero-GC particle system
  private particleMesh: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;

  // Game loop state
  private phase: GamePhase = 'title';
  private simTime = 0;
  private wallTime = 0;
  private lastFrameMs = 0;
  private frameId = 0;
  private disposed = false;
  private resizeObserver: ResizeObserver;

  // Camera rig state (dynamically locked to the next parkour jump)
  private camYaw = 0;
  private camPitch = 0.24;
  private camPos = new THREE.Vector3(2.55, 4.35, 6.8);
  private camLook = new THREE.Vector3(-2.5, 1.35, -14.5);
  private camShake = 0;
  private camFov = 56;
  private squashScaleY = 1;
  private squashVel = 0;

  // Input state (jump-only: Space, Jump button, or click/tap canvas)
  private spaceHeld = false;
  private jumpJustPressed = false;

  // HUD throttling & state
  private bestJumps = 0;
  private lastHudEmitMs = 0;
  private toastCounter = 0;
  private checkpointToast: { id: number; stage: number; name: string } | null = null;
  private toastClearTimer = 0;
  private redeemCounter = 0;
  private activeRedeemToast: RedeemToast | null = null;
  private redeemToastTimer = 0;

  // Static resource tracking for clean disposal
  private disposables: Array<{ dispose: () => void }> = [];

  constructor(container: HTMLElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.bestJumps = this.loadBestJumps();

    this.isSoftwareGl = detectSoftwareWebGL();
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);
    this.renderer.setSize(width, height);
    this.renderer.domElement.setAttribute('data-testid', 'obby-canvas');
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // Scene, sunlit cerulean sky & smooth horizon fog that hides far map generation seamlessly
    this.scene = new THREE.Scene();
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const skyTex = this.track(createSkyTexture(maxAniso));
    this.scene.background = skyTex;
    this.scene.fog = new THREE.Fog(0x88c9ff, 48, 108);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = envTarget.texture;
    this.scene.environmentIntensity = 0.30;
    this.disposables.push(envTarget);
    pmrem.dispose();

    // Camera setup
    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.25, 290);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    // Balanced daylight rig for glossy ASMR candy blocks
    const hemi = new THREE.HemisphereLight(0x8cc9ff, 0xcbe2fa, 0.68);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff7e6, 1.52);
    this.sunLight.position.set(28, 46, 22);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 6;
    this.sunLight.shadow.camera.far = 120;
    const d = 28;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const rimLight = new THREE.DirectionalLight(0x9ed1ff, 0.38);
    rimLight.position.set(-28, 18, -36);
    this.scene.add(rimLight);

    // Shared geometries & materials for zero-allocation streaming
    this.unitBoxGeo = this.track(new THREE.BoxGeometry(1, 1, 1));
    this.sharedPlasticBump = this.track(createPlasticBumpTexture(maxAniso));
    this.sharedConcreteBump = this.track(createConcreteBumpTexture(maxAniso));
    this.sharedBounceTex = this.track(createBouncePadTexture(maxAniso));
    this.sharedPortalGlowTex = this.track(createPortalGlowTexture());

    this.sharedGrayDeckMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x737f92,
        roughness: 0.76,
        metalness: 0.05,
        bumpMap: this.sharedConcreteBump,
        bumpScale: 0.018,
      }),
    );
    this.sharedBackTierMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x626e82,
        roughness: 0.80,
        metalness: 0.04,
        bumpMap: this.sharedConcreteBump,
        bumpScale: 0.018,
      }),
    );
    this.sharedTowerMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x7d899d,
        roughness: 0.78,
        metalness: 0.04,
        bumpMap: this.sharedConcreteBump,
        bumpScale: 0.02,
      }),
    );
    this.sharedBounceMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.sharedBounceTex,
        roughness: 0.34,
        metalness: 0.04,
        bumpMap: this.sharedPlasticBump,
        bumpScale: 0.01,
      }),
    );
    this.sharedRailMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.48,
        roughness: 0.25,
      }),
    );

    // Reusable GPU meshes/materials for live-chat TNT & Meteor redeems
    const tntSideTex = this.track(createTntSideTexture());
    const tntTopTex = this.track(createTntTopTexture());
    const tntSideMat = this.track(
      new THREE.MeshStandardMaterial({
        map: tntSideTex,
        roughness: 0.52,
        metalness: 0.04,
      }),
    );
    const tntTopMat = this.track(
      new THREE.MeshStandardMaterial({
        map: tntTopTex,
        roughness: 0.58,
        metalness: 0.04,
      }),
    );
    this.sharedTntGeo = this.track(new THREE.BoxGeometry(1.18, 1.18, 1.18));
    this.sharedTntMaterials = [
      tntSideMat,
      tntSideMat,
      tntTopMat,
      tntTopMat,
      tntSideMat,
      tntSideMat,
    ];
    this.sharedTntFlashMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.9,
      }),
    );

    const meteorTex = this.track(createMeteorTexture());
    this.sharedMeteorGeo = this.track(new THREE.IcosahedronGeometry(0.95, 1));
    this.sharedMeteorMat = this.track(
      new THREE.MeshStandardMaterial({
        map: meteorTex,
        emissive: 0xff5500,
        emissiveIntensity: 0.85,
        roughness: 0.62,
        metalness: 0.08,
        flatShading: true,
      }),
    );

    // Course data & initial player state
    this.course = buildCourse();
    this.player = createInitialPlayerState(this.course);

    // Build pooled cloud ring, initial streamed platforms/props & ripple rings
    this.buildClouds();
    this.buildRipples();
    for (const def of this.course.platforms) {
      this.spawnPlatformMesh(def);
    }
    for (const prop of this.course.props) {
      this.spawnPropMesh(prop);
    }

    // Build blocky Roblox-style avatar
    this.avatar = createAvatarRig(maxAniso);
    this.avatar.root.position.set(this.player.x, this.player.y, this.player.z);
    this.avatar.root.rotation.y = this.player.yaw;
    this.scene.add(this.avatar.root);

    // Soft radial contact shadow directly beneath character
    const shadowTex = this.track(createContactShadowTexture());
    const shadowGeo = this.track(new THREE.PlaneGeometry(1.55, 1.55));
    const shadowMat = this.track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      }),
    );
    this.contactShadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    this.contactShadowMesh.rotation.x = -Math.PI * 0.5;
    this.scene.add(this.contactShadowMesh);

    // Pooled zero-GC pastel ASMR particle cubes
    const pGeo = this.track(new THREE.BoxGeometry(0.22, 0.22, 0.22));
    const pMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.32,
        metalness: 0.04,
      }),
    );
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, PARTICLE_POOL_SIZE);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rotX: 0,
        rotY: 0,
        vRotX: 0,
        vRotY: 0,
        life: 0,
        maxLife: 1,
        scale: 0,
        color: new THREE.Color(0xffffff),
      });
      _mat4.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, _colTmp.setHex(0xffffff));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.particleMesh);

    // Smooth fading white ribbon player trail
    this.ribbonTrail = this.track(new RibbonTrail());
    this.scene.add(this.ribbonTrail.mesh);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind events & resize observer
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      this.setPhase('playing');
    } else {
      this.setPhase('title');
    }

    this.lastFrameMs = performance.now();
    this.emitHud(true);
    this.tick();
  }

  private track<T extends { dispose: () => void }>(res: T): T {
    this.disposables.push(res);
    return res;
  }

  private loadBestJumps(): number {
    try {
      const raw = localStorage.getItem(BEST_JUMPS_KEY);
      if (!raw) return 0;
      const val = Number(raw);
      return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
    } catch {
      return 0;
    }
  }

  private saveBestJumps(jumps: number): void {
    try {
      localStorage.setItem(BEST_JUMPS_KEY, String(Math.floor(jumps)));
    } catch {
      // ignore storage errors
    }
  }

  private getStaticMaterial(color: number): THREE.MeshStandardMaterial {
    let mat = this.staticMatCache.get(color);
    if (!mat) {
      mat = this.track(
        new THREE.MeshStandardMaterial({
          color,
          roughness: 0.34, // Satin ASMR candy-matte finish
          metalness: 0.05,
          bumpMap: this.sharedPlasticBump,
          bumpScale: 0.01,
        }),
      );
      this.staticMatCache.set(color, mat);
    }
    return mat;
  }

  private getTrimMaterial(color: number): THREE.MeshStandardMaterial {
    let mat = this.trimMatCache.get(color);
    if (!mat) {
      const trimColor = new THREE.Color(color).multiplyScalar(0.78);
      mat = this.track(
        new THREE.MeshStandardMaterial({
          color: trimColor,
          roughness: 0.54,
          metalness: 0.04,
        }),
      );
      this.trimMatCache.set(color, mat);
    }
    return mat;
  }

  private buildClouds(): void {
    const cloudTex = this.track(createCloudTexture());
    let seed = 2026;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < CLOUD_POOL_SIZE; i++) {
      const isUpper = i >= 16;
      const mat = this.track(
        new THREE.SpriteMaterial({
          map: cloudTex,
          transparent: true,
          opacity: isUpper ? 0.86 : 0.78 + rand() * 0.18,
          depthWrite: false,
          fog: true,
        }),
      );
      const sprite = new THREE.Sprite(mat);
      const x = -95 + rand() * 190;
      const y = isUpper ? 14 + rand() * 24 : -24 + rand() * 12;
      const z = 18 - rand() * 155;
      const sx = isUpper ? 28 + rand() * 18 : 30 + rand() * 36;
      const sy = sx * (0.44 + rand() * 0.12);
      sprite.position.set(x, y, z);
      sprite.scale.set(sx, sy, 1);
      this.scene.add(sprite);
      this.clouds.push({
        sprite,
        material: mat,
        baseX: x,
        baseY: y,
        baseZ: z,
        driftSpeed: 0.05 + rand() * 0.08,
        driftRange: 2.5 + rand() * 3.5,
        phase: rand() * Math.PI * 2,
        isUpper,
      });
    }
  }

  private buildRipples(): void {
    const ringGeo = this.track(new THREE.RingGeometry(0.42, 0.78, 28));
    for (let i = 0; i < RIPPLE_POOL_SIZE; i++) {
      const material = this.track(
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const mesh = new THREE.Mesh(ringGeo, material);
      mesh.rotation.x = -Math.PI * 0.5;
      mesh.visible = false;
      this.scene.add(mesh);
      this.ripples.push({
        active: false,
        mesh,
        material,
        life: 0,
        maxLife: 0.45,
        startScale: 0.9,
      });
    }
  }

  private spawnRipple(x: number, y: number, z: number, color = 0xffffff, scale = 1): void {
    const slot = this.ripples[this.rippleCursor];
    this.rippleCursor = (this.rippleCursor + 1) % RIPPLE_POOL_SIZE;
    slot.active = true;
    slot.life = 0;
    slot.maxLife = 0.44;
    slot.startScale = scale;
    slot.material.color.setHex(color);
    slot.material.opacity = 0.72;
    slot.mesh.position.set(x, y + 0.04, z);
    slot.mesh.scale.set(scale, scale, 1);
    slot.mesh.visible = true;
  }

  private buildPortalArch(
    parent: THREE.Group,
    width: number,
    height: number,
    barThickness: number,
    ownedDisposables: Array<{ dispose: () => void }>,
  ): { mat: THREE.MeshStandardMaterial; glow: THREE.Sprite } {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 1.95,
      roughness: 0.12,
      metalness: 0.05,
    });
    ownedDisposables.push(mat);

    const bottom = new THREE.Mesh(this.unitBoxGeo, mat);
    bottom.scale.set(width, barThickness, barThickness);
    bottom.position.set(0, barThickness * 0.5, 0);

    const top = new THREE.Mesh(this.unitBoxGeo, mat);
    top.scale.set(width, barThickness, barThickness);
    top.position.set(0, height - barThickness * 0.5, 0);

    const left = new THREE.Mesh(this.unitBoxGeo, mat);
    left.scale.set(barThickness, height, barThickness);
    left.position.set(-width * 0.5 + barThickness * 0.5, height * 0.5, 0);

    const right = new THREE.Mesh(this.unitBoxGeo, mat);
    right.scale.set(barThickness, height, barThickness);
    right.position.set(width * 0.5 - barThickness * 0.5, height * 0.5, 0);

    parent.add(bottom, top, left, right);

    const glowMat = new THREE.SpriteMaterial({
      map: this.sharedPortalGlowTex,
      color: 0xeef8ff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    ownedDisposables.push(glowMat);

    const glow = new THREE.Sprite(glowMat);
    glow.position.set(0, height * 0.5, -0.05);
    glow.scale.set(width * 2.15, height * 2.15, 1);
    parent.add(glow);

    return { mat, glow };
  }

  private spawnPlatformMesh(def: PlatformDef): void {
    if (this.platformMap.has(def.id)) return;

    const group = new THREE.Group();
    group.position.set(def.position.x, def.position.y, def.position.z);

    const isGray =
      (def.kind === 'checkpoint' && (def.checkpointIndex ?? 0) > 0) ||
      def.kind === 'finish';
    const isBounce = def.kind === 'bounce';
    const isBlink = def.kind === 'blink';
    const ownedDisposables: Array<{ dispose: () => void }> = [];

    let mat: THREE.MeshStandardMaterial;
    if (isBlink) {
      mat = new THREE.MeshStandardMaterial({
        color: def.color,
        roughness: 0.34,
        metalness: 0.05,
        bumpMap: this.sharedPlasticBump,
        bumpScale: 0.01,
        transparent: true,
        opacity: 1,
      });
      ownedDisposables.push(mat);
    } else if (isGray) {
      mat = this.sharedGrayDeckMat;
    } else if (isBounce) {
      mat = this.sharedBounceMat;
    } else {
      mat = this.getStaticMaterial(def.color);
    }

    const mainMesh = new THREE.Mesh(this.unitBoxGeo, mat);
    mainMesh.scale.set(def.size.x, def.size.y, def.size.z);
    mainMesh.castShadow = !isBlink;
    mainMesh.receiveShadow = true;
    group.add(mainMesh);

    if (!isGray && !isBlink) {
      const trimMat = this.getTrimMaterial(def.color);
      const trimMesh = new THREE.Mesh(this.unitBoxGeo, trimMat);
      trimMesh.scale.set(
        Math.max(0.4, def.size.x - 0.18),
        0.16,
        Math.max(0.4, def.size.z - 0.18),
      );
      trimMesh.position.set(0, -def.size.y * 0.5 - 0.06, 0);
      group.add(trimMesh);
    }

    if (def.hasBackTier) {
      const tierMesh = new THREE.Mesh(this.unitBoxGeo, this.sharedBackTierMat);
      tierMesh.scale.set(def.size.x * 0.9, 1.15, 2.2);
      tierMesh.position.set(0, def.size.y * 0.5 + 0.575, -def.size.z * 0.5 + 1.1);
      tierMesh.castShadow = true;
      tierMesh.receiveShadow = true;
      group.add(tierMesh);
    }

    let railMesh: THREE.Mesh | undefined;
    if (def.moving) {
      const { axis, amplitude } = def.moving;
      const railLen = amplitude * 2 + 0.6;
      railMesh = new THREE.Mesh(this.unitBoxGeo, this.sharedRailMat);
      if (axis === 'x') railMesh.scale.set(railLen, 0.08, 0.18);
      else if (axis === 'y') railMesh.scale.set(0.18, railLen, 0.18);
      else railMesh.scale.set(0.18, 0.08, railLen);
      railMesh.position.set(
        def.position.x,
        def.position.y - def.size.y * 0.5 - 0.25,
        def.position.z,
      );
      this.scene.add(railMesh);
    }

    const rt: PlatformRuntime = {
      def,
      group,
      mainMesh,
      material: mat,
      railMesh,
      activated: def.checkpointIndex === 0,
      activateFlash: 0,
      sinkOffset: 0,
      sinkVel: 0,
      ownedDisposables,
    };

    if (def.kind === 'checkpoint' && (def.checkpointIndex ?? 0) > 0) {
      const portalGroup = new THREE.Group();
      portalGroup.position.set(0, def.size.y * 0.5, 0);
      portalGroup.rotation.y = def.portalYaw ?? 0;
      const arch = this.buildPortalArch(portalGroup, 3.6, 3.6, 0.44, ownedDisposables);
      rt.portalMat = arch.mat;
      rt.glowSprite = arch.glow;
      group.add(portalGroup);
    }

    this.scene.add(group);
    this.platformRuntimes.push(rt);
    this.platformMap.set(def.id, rt);
  }

  private spawnPropMesh(prop: PropDef): void {
    if (prop.kind !== 'window-tower') return;
    if (this.propRuntimes.some((p) => p.id === prop.id)) return;

    const tower = new THREE.Group();
    tower.position.set(prop.position.x, prop.position.y, prop.position.z);
    tower.rotation.y = prop.yaw ?? 0;

    const totalW = prop.size.z;
    const totalH = prop.size.y;
    const depth = 3.2;
    const winBottomY = 19.6;
    const winTopY = 24.4;
    const winW = 3.8;
    const pillarW = (totalW - winW) * 0.5;

    const base = new THREE.Mesh(this.unitBoxGeo, this.sharedTowerMat);
    base.scale.set(totalW, winBottomY, depth);
    base.position.set(0, winBottomY * 0.5, 0);
    base.castShadow = true;
    base.receiveShadow = true;
    tower.add(base);

    const jambH = winTopY - winBottomY;
    const leftJamb = new THREE.Mesh(this.unitBoxGeo, this.sharedTowerMat);
    leftJamb.scale.set(pillarW, jambH, depth);
    leftJamb.position.set(-winW * 0.5 - pillarW * 0.5, winBottomY + jambH * 0.5, 0);
    leftJamb.castShadow = true;
    leftJamb.receiveShadow = true;

    const rightJamb = new THREE.Mesh(this.unitBoxGeo, this.sharedTowerMat);
    rightJamb.scale.set(pillarW, jambH, depth);
    rightJamb.position.set(winW * 0.5 + pillarW * 0.5, winBottomY + jambH * 0.5, 0);
    rightJamb.castShadow = true;
    rightJamb.receiveShadow = true;
    tower.add(leftJamb, rightJamb);

    const capH = totalH - winTopY;
    const cap = new THREE.Mesh(this.unitBoxGeo, this.sharedTowerMat);
    cap.scale.set(totalW, capH, depth);
    cap.position.set(0, winTopY + capH * 0.5, 0);
    cap.castShadow = true;
    cap.receiveShadow = true;
    tower.add(cap);

    this.scene.add(tower);
    this.propRuntimes.push({ id: prop.id, group: tower });
  }

  private removePlatformMesh(id: string): void {
    const rt = this.platformMap.get(id);
    if (!rt) return;

    this.scene.remove(rt.group);
    if (rt.railMesh) {
      this.scene.remove(rt.railMesh);
    }
    for (const d of rt.ownedDisposables) {
      d.dispose();
    }
    this.platformMap.delete(id);
    const idx = this.platformRuntimes.indexOf(rt);
    if (idx !== -1) {
      this.platformRuntimes.splice(idx, 1);
    }
  }

  private removePropMesh(id: string): void {
    const idx = this.propRuntimes.findIndex((p) => p.id === id);
    if (idx === -1) return;
    this.scene.remove(this.propRuntimes[idx].group);
    this.propRuntimes.splice(idx, 1);
  }

  private syncCourseStream(): void {
    const res = streamCourseWindow(
      this.course,
      this.player.currentPlatformIndex,
      this.player.checkpointPlatformIndex,
      18,
      4,
    );

    for (const id of res.removedPlatformIds) {
      this.removePlatformMesh(id);
    }
    for (const id of res.removedPropIds) {
      this.removePropMesh(id);
    }
    for (const def of res.addedPlatforms) {
      this.spawnPlatformMesh(def);
    }
    for (const prop of res.addedProps) {
      this.spawnPropMesh(prop);
    }
  }

  private updateCloudBubble(): void {
    const px = this.player.x;
    const py = this.player.y;
    const pz = this.player.z;
    const fx = -Math.sin(this.camYaw);
    const fz = -Math.cos(this.camYaw);
    const rx = Math.cos(this.camYaw);
    const rz = -Math.sin(this.camYaw);
    const maxDistSq = 132 * 132;

    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      const dx = c.baseX - px;
      const dz = c.baseZ - pz;
      const distSq = dx * dx + dz * dz;

      // Recycle clouds that fell behind or outside active sky radius directly ahead in view!
      if (distSq > maxDistSq || dx * fx + dz * fz < -48) {
        const forward = 76 + Math.random() * 48;
        const side = (Math.random() - 0.5) * 140;
        c.baseX = px + fx * forward + rx * side;
        c.baseZ = pz + fz * forward + rz * side;
        c.baseY = c.isUpper
          ? py + 12 + Math.random() * 24
          : py - 24 + Math.random() * 12;
      }

      c.sprite.position.set(
        c.baseX + Math.sin(this.wallTime * c.driftSpeed + c.phase) * c.driftRange,
        c.baseY,
        c.baseZ,
      );
    }
  }

  private spawnBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    colors: number[],
    speed = 5.5,
    upBias = 4.2,
  ): void {
    for (let i = 0; i < count; i++) {
      const slot = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;

      const angle = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.85) * speed;
      slot.active = true;
      slot.x = x + (Math.random() - 0.5) * 0.45;
      slot.y = y + (Math.random() - 0.5) * 0.22;
      slot.z = z + (Math.random() - 0.5) * 0.45;
      slot.vx = Math.cos(angle) * spd;
      slot.vy = upBias * (0.55 + Math.random() * 0.85);
      slot.vz = Math.sin(angle) * spd;
      slot.rotX = Math.random() * Math.PI;
      slot.rotY = Math.random() * Math.PI;
      slot.vRotX = (Math.random() - 0.5) * 8;
      slot.vRotY = (Math.random() - 0.5) * 8;
      slot.life = 0;
      slot.maxLife = 0.42 + Math.random() * 0.42;
      slot.scale = 0.55 + Math.random() * 0.65;
      slot.color.setHex(colors[i % colors.length]);
    }
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('contextmenu', this.handleContextMenu);
    dom.addEventListener('webglcontextlost', this.handleContextLost);
  }

  private handleContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private requestJump(): void {
    if (this.phase !== 'playing') return;
    this.sound.unlock();
    this.sound.playJumpClick();
    this.jumpJustPressed = true;
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;

    if (code === 'Space') {
      e.preventDefault();
    }

    this.sound.unlock();

    if (this.phase === 'title') {
      if (code === 'Enter' || code === 'Space') {
        this.startGame();
      }
      return;
    }

    if (code === 'KeyP' || code === 'Escape') {
      if (this.phase === 'playing') this.setPhase('paused');
      else if (this.phase === 'paused') this.setPhase('playing');
      return;
    }

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (code === 'KeyR' && (this.phase === 'playing' || this.phase === 'paused')) {
      this.restartGame();
      return;
    }

    if (code === 'Space' && !this.spaceHeld && this.phase === 'playing') {
      this.spaceHeld = true;
      this.requestJump();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space') {
      this.spaceHeld = false;
    }
  };

  private handleWindowBlur = (): void => {
    this.spaceHeld = false;
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.handleWindowBlur();
    }
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.sound.unlock();
    if (this.phase !== 'playing') return;
    if (e.button === 0 && e.target === this.renderer.domElement) {
      this.requestJump();
    }
  };

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
  }

  public setPhase(phase: GamePhase): void {
    this.phase = phase;
    document.body.dataset.state = phase;
    this.sound.setMusicMode(phase);
    if (phase === 'playing') {
      this.spaceHeld = false;
      this.jumpJustPressed = false;
    }
    this.emitHud(true);
  }

  public startGame(): void {
    this.sound.unlock();
    this.sound.playClick();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    this.setPhase('playing');
  }

  public resumeGame(): void {
    this.sound.unlock();
    this.sound.playClick();
    this.setPhase('playing');
  }

  public pauseGame(): void {
    this.sound.playClick();
    this.setPhase('paused');
  }

  public returnToTitle(): void {
    this.sound.playClick();
    this.resetCourseState();
    this.setPhase('title');
  }

  public restartGame(): void {
    this.sound.unlock();
    this.sound.playClick();
    this.resetCourseState();
    this.setPhase('playing');
  }

  public toggleMute(): boolean {
    const m = this.sound.toggleMute();
    this.emitHud(true);
    return m;
  }

  public triggerTouchJump(pressed: boolean): void {
    this.sound.unlock();
    if (pressed && this.phase === 'playing') {
      this.requestJump();
    }
  }

  public triggerRedeem(kind: RedeemKind, username = 'example'): void {
    if (this.disposed) return;
    this.sound.unlock();
    this.sound.playRedeemPing();

    this.redeemCounter += 1;
    const meta = REDEEM_META[kind];
    this.activeRedeemToast = {
      id: this.redeemCounter,
      kind,
      username,
      label: meta.label,
    };
    this.redeemToastTimer = 4.2;

    if (kind === 'tnt') {
      this.spawnFallingTnt();
    } else if (kind === 'meteor') {
      this.spawnFallingMeteor();
    } else if (kind === 'speedboost') {
      this.player.speedBoostTimer = 8.0;
      this.sound.playSpeedBoost();
      this.camFov = Math.max(this.camFov, 63.5);
      this.spawnRipple(this.player.x, this.player.y, this.player.z, 0xffffff, 1.35);
    }

    this.emitHud(true);
  }

  /**
   * Future YouTube Live Chat hook: parses chat commands (!tnt, !meteor, !speed)
   * and triggers the matching live redeem effect.
   */
  public dispatchChatCommand(message: string, username = 'viewer'): RedeemKind | null {
    const kind = parseLiveChatCommand(message);
    if (!kind) return null;
    this.triggerRedeem(kind, username);
    return kind;
  }

  private getTargetLandingY(x: number, z: number, fallbackY: number): number {
    let bestTop = -Infinity;
    for (let i = 0; i < this.platformRuntimes.length; i++) {
      const rt = this.platformRuntimes[i];
      const pose = evaluatePlatformPose(rt.def, this.simTime);
      if (!pose.solid) continue;
      const halfX = rt.def.size.x * 0.5 + 0.5;
      const halfZ = rt.def.size.z * 0.5 + 0.5;
      if (Math.abs(x - pose.x) <= halfX && Math.abs(z - pose.z) <= halfZ) {
        const top = pose.y + rt.def.size.y * 0.5;
        if (top <= fallbackY + 2.5 && top > bestTop) {
          bestTop = top;
        }
      }
    }
    return bestTop > -Infinity ? bestTop : fallbackY;
  }

  private spawnFallingTnt(): void {
    const tx = this.player.x + (Math.random() - 0.5) * 0.45;
    const tz = this.player.z + (Math.random() - 0.5) * 0.45;
    const targetY = this.getTargetLandingY(tx, tz, this.player.y);

    const group = new THREE.Group();
    const startY = targetY + 6.4;
    group.position.set(tx, startY, tz);

    const mainMesh = new THREE.Mesh(this.sharedTntGeo, this.sharedTntMaterials);
    mainMesh.castShadow = !this.isSoftwareGl;
    mainMesh.receiveShadow = true;
    group.add(mainMesh);

    const flashMesh = new THREE.Mesh(this.sharedTntGeo, this.sharedTntFlashMat);
    flashMesh.scale.set(1.025, 1.025, 1.025);
    flashMesh.visible = false;
    group.add(flashMesh);

    this.scene.add(group);
    this.activeHazards.push({
      kind: 'tnt',
      group,
      mainMesh,
      flashMesh,
      x: tx,
      y: startY,
      z: tz,
      vx: 0,
      vy: -7.2,
      vz: 0,
      targetY,
      fuseTimer: 0.56,
      fuseMax: 0.56,
      bounced: false,
      phase: 'falling',
      trailAccum: 0,
    });
  }

  private spawnFallingMeteor(): void {
    const tx = this.player.x;
    const tz = this.player.z;
    const targetY = this.getTargetLandingY(tx, tz, this.player.y);

    const sinY = Math.sin(this.camYaw);
    const cosY = Math.cos(this.camYaw);
    // Launch meteor diagonally from upper-right sky inside camera frustum so player sees it streak in!
    const startX = tx + cosY * 6.5 - sinY * 5.0;
    const startZ = tz - sinY * 6.5 - cosY * 5.0;
    const startY = targetY + 9.4;
    const flightDuration = 0.62;

    const group = new THREE.Group();
    group.position.set(startX, startY, startZ);

    const mainMesh = new THREE.Mesh(this.sharedMeteorGeo, this.sharedMeteorMat);
    mainMesh.castShadow = !this.isSoftwareGl;
    group.add(mainMesh);

    this.scene.add(group);
    this.sound.playMeteorIncoming();

    this.activeHazards.push({
      kind: 'meteor',
      group,
      mainMesh,
      x: startX,
      y: startY,
      z: startZ,
      vx: (tx - startX) / flightDuration,
      vy: (targetY + 0.65 - startY) / flightDuration,
      vz: (tz - startZ) / flightDuration,
      targetY,
      fuseTimer: 0,
      fuseMax: 0,
      bounced: false,
      phase: 'falling',
      trailAccum: 0,
    });
  }

  private clearActiveHazards(): void {
    for (const h of this.activeHazards) {
      this.scene.remove(h.group);
    }
    this.activeHazards.length = 0;
  }

  private detonateHazard(h: FallingRedeemRuntime): void {
    const isMeteor = h.kind === 'meteor';
    if (isMeteor) {
      this.sound.playMeteorImpact();
      this.camShake = Math.max(this.camShake, 0.72);
      this.spawnRipple(h.x, h.targetY, h.z, 0xff6a00, 1.35);
      this.spawnRipple(h.x, h.targetY + 0.04, h.z, 0xfef08a, 0.85);
      this.spawnBurst(
        h.x,
        h.targetY + 0.45,
        h.z,
        42,
        [0xff5500, 0xff9a00, 0xfef08a, 0x292524],
        9.4,
        8.2,
      );
    } else {
      this.sound.playTntExplode();
      this.camShake = Math.max(this.camShake, 0.56);
      this.spawnRipple(h.x, h.targetY, h.z, 0xffffff, 1.2);
      this.spawnRipple(h.x, h.targetY + 0.04, h.z, 0x86efac, 0.8);
      this.spawnBurst(
        h.x,
        h.targetY + 0.55,
        h.z,
        36,
        [0xf8fafc, 0xd1d5db, 0xfef08a, 0xf97316, 0xef4444],
        8.6,
        7.4,
      );
    }

    // Platform dip feedback where explosion hits
    for (let i = 0; i < this.platformRuntimes.length; i++) {
      const rt = this.platformRuntimes[i];
      const pose = evaluatePlatformPose(rt.def, this.simTime);
      if (
        Math.abs(h.x - pose.x) <= rt.def.size.x * 0.5 + 1.2 &&
        Math.abs(h.z - pose.z) <= rt.def.size.z * 0.5 + 1.2
      ) {
        rt.sinkVel = isMeteor ? -5.2 : -4.2;
      }
    }

    const blastRadius = isMeteor ? 9.5 : 8.5;
    const distXZ = Math.hypot(this.player.x - h.x, this.player.z - h.z);
    const distY = Math.abs(this.player.y - h.targetY);
    if (distXZ <= blastRadius && distY <= 6.5) {
      applyBlastKnockback(
        this.player,
        h.x - 0.2,
        h.z + 0.18,
        isMeteor ? 1.18 : 1.0,
      );
    }
  }

  private updateFallingHazards(dt: number): void {
    for (let i = this.activeHazards.length - 1; i >= 0; i--) {
      const h = this.activeHazards[i];
      if (h.kind === 'tnt') {
        const halfSize = 0.59;
        if (h.phase === 'falling') {
          h.vy -= 29 * dt;
          h.x += h.vx * dt;
          h.y += h.vy * dt;
          h.z += h.vz * dt;
          h.group.rotation.y += dt * 1.4;

          if (h.y <= h.targetY + halfSize) {
            h.y = h.targetY + halfSize;
            if (!h.bounced) {
              h.bounced = true;
              h.vy = 4.6;
              this.sound.playTntFuse();
              this.spawnBurst(h.x, h.targetY + 0.12, h.z, 6, [0xffffff, 0xfef08a], 2.4, 2.0);
            } else {
              h.vy = 0;
              h.phase = 'fusing';
            }
          }
          // Start fuse sizzle/flash even during short bounce so it feels snappy
          if (h.bounced) {
            h.fuseTimer -= dt;
          }
        } else {
          h.fuseTimer -= dt;
        }

        // Classic Minecraft TNT fuse swell & rapid white flash pulses
        const fuseProgress = 1 - Math.max(0, h.fuseTimer) / h.fuseMax;
        if (h.bounced) {
          const pulseOn = Math.sin(fuseProgress * Math.PI * 11) > 0;
          if (h.flashMesh) {
            h.flashMesh.visible = pulseOn;
          }
          const swell = 1 + fuseProgress * 0.18 + (pulseOn ? 0.04 : 0);
          h.mainMesh.scale.set(swell, swell, swell);
          if (h.flashMesh) {
            h.flashMesh.scale.set(swell * 1.025, swell * 1.025, swell * 1.025);
          }

          h.trailAccum += dt;
          if (h.trailAccum >= 0.07) {
            h.trailAccum = 0;
            this.spawnBurst(h.x, h.y + 0.65, h.z, 2, [0xe5e7eb, 0xfef08a], 1.4, 2.6);
          }
        }

        h.group.position.set(h.x, h.y, h.z);

        if (h.fuseTimer <= 0) {
          this.detonateHazard(h);
          this.scene.remove(h.group);
          this.activeHazards.splice(i, 1);
        }
      } else {
        // Meteor streak
        h.x += h.vx * dt;
        h.y += h.vy * dt;
        h.z += h.vz * dt;
        h.group.position.set(h.x, h.y, h.z);
        h.mainMesh.rotation.x += dt * 5.2;
        h.mainMesh.rotation.y += dt * 6.8;

        h.trailAccum += dt;
        if (h.trailAccum >= 0.028) {
          h.trailAccum = 0;
          this.spawnBurst(
            h.x,
            h.y,
            h.z,
            3,
            [0xff5500, 0xffaa00, 0xfef08a, 0x3f3f46],
            2.4,
            1.4,
          );
        }

        if (h.y <= h.targetY + 0.72) {
          this.detonateHazard(h);
          this.scene.remove(h.group);
          this.activeHazards.splice(i, 1);
        }
      }
    }
  }

  private resetCourseState(): void {
    // Clear existing streamed meshes & live hazards cleanly before generating fresh random course
    this.clearActiveHazards();
    for (const rt of [...this.platformRuntimes]) {
      this.removePlatformMesh(rt.def.id);
    }
    for (const pr of [...this.propRuntimes]) {
      this.removePropMesh(pr.id);
    }

    this.course = buildCourse();
    this.player = createInitialPlayerState(this.course);
    for (const def of this.course.platforms) {
      this.spawnPlatformMesh(def);
    }
    for (const prop of this.course.props) {
      this.spawnPropMesh(prop);
    }

    this.simTime = 0;
    this.camYaw = this.player.yaw;
    this.camPitch = 0.24;
    this.camFov = 56;
    this.camShake = 0;
    this.squashScaleY = 1;
    this.squashVel = 0;
    this.ribbonTrail.reset();
    this.checkpointToast = null;
    this.toastClearTimer = 0;
    this.activeRedeemToast = null;
    this.redeemToastTimer = 0;
    this.spaceHeld = false;
    this.jumpJustPressed = false;

    this.avatar.root.position.set(this.player.x, this.player.y, this.player.z);
    this.avatar.root.rotation.y = this.player.yaw;
    this.emitHud(true);
  }

  private emitHud(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastHudEmitMs < 110) return;
    this.lastHudEmitMs = now;

    this.onHudUpdate({
      phase: this.phase,
      stage: this.player.stage,
      stageName: this.player.stageName,
      stageProgress: Math.round(this.player.maxProgress),
      jumps: this.player.maxSeqReached,
      bestJumps: this.bestJumps,
      elapsedSeconds: this.player.elapsedTime,
      falls: this.player.falls,
      muted: this.sound.isMuted(),
      checkpointToast: this.checkpointToast,
      activeRedeemToast: this.activeRedeemToast,
      speedBoostRemaining: Math.max(0, this.player.speedBoostTimer),
    });
  }

  private updateParticles(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChanged = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, _mat4);
        continue;
      }

      p.vy -= 17 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rotX += p.vRotX * dt;
      p.rotY += p.vRotY * dt;

      const fade = 1 - p.life / p.maxLife;
      const s = p.scale * fade;
      _v1.set(p.x, p.y, p.z);
      _euler.set(p.rotX, p.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(s, s, s);
      _mat4.compose(_v1, _quat, _scale);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, p.color);
    }

    if (anyChanged) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateRipples(dt: number): void {
    for (let i = 0; i < RIPPLE_POOL_SIZE; i++) {
      const r = this.ripples[i];
      if (!r.active) continue;
      r.life += dt;
      if (r.life >= r.maxLife) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const t = r.life / r.maxLife;
      const easeOut = 1 - Math.pow(1 - t, 3);
      const s = r.startScale + easeOut * 1.9;
      r.mesh.scale.set(s, s, 1);
      r.material.opacity = (1 - t) * 0.65;
    }
  }

  private updateContactShadow(): void {
    let bestTopY = -Infinity;
    const px = this.player.x;
    const py = this.player.y;
    const pz = this.player.z;

    for (let i = 0; i < this.platformRuntimes.length; i++) {
      const rt = this.platformRuntimes[i];
      const pose = evaluatePlatformPose(rt.def, this.simTime);
      if (!pose.solid) continue;

      const topY = pose.y + rt.sinkOffset + rt.def.size.y * 0.5;
      if (topY > py + 0.35) continue;

      const halfX = rt.def.size.x * 0.5 + 0.25;
      const halfZ = rt.def.size.z * 0.5 + 0.25;
      if (Math.abs(px - pose.x) <= halfX && Math.abs(pz - pose.z) <= halfZ) {
        if (topY > bestTopY) bestTopY = topY;
      }
    }

    if (bestTopY > -Infinity) {
      const heightAbove = Math.max(0, py - bestTopY);
      const scale = THREE.MathUtils.clamp(1 + heightAbove * 0.14, 0.85, 2.2);
      const opacity = THREE.MathUtils.clamp(0.58 - heightAbove * 0.085, 0.12, 0.58);
      this.contactShadowMesh.visible = true;
      this.contactShadowMesh.position.set(px, bestTopY + 0.025, pz);
      this.contactShadowMesh.scale.set(scale, scale, 1);
      (this.contactShadowMesh.material as THREE.MeshBasicMaterial).opacity = opacity;
    } else {
      this.contactShadowMesh.visible = false;
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (status === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const nowMs = performance.now();
    const rawDt = Math.min((nowMs - this.lastFrameMs) / 1000, PHYSICS.MAX_DT);
    this.lastFrameMs = nowMs;
    this.wallTime += rawDt;

    this.updateCloudBubble();

    if (this.phase === 'playing') {
      this.simTime += rawDt;

      const jumpJustPressed = this.jumpJustPressed;
      this.jumpJustPressed = false;

      const events = stepPlayerPhysics(
        this.player,
        this.course,
        { jumpJustPressed },
        this.simTime,
        rawDt,
      );

      let landedOrAdvanced = false;
      for (const ev of events) {
        if (ev.type === 'jump') {
          this.sound.playJump(ev.trick);
          this.squashScaleY = 1.24;
          this.squashVel = 0;
          this.camFov = Math.max(this.camFov, 61.2);
          this.spawnBurst(ev.x, ev.y + 0.15, ev.z, 9, [0xffffff, 0xbae6fd, 0xfef08a], 3.5, 2.3);
        } else if (ev.type === 'land') {
          landedOrAdvanced = true;
          const k = ev.intensity ?? 0.5;
          this.sound.playLand(k, this.player.jumpCount);
          this.squashScaleY = 0.74 + (1 - k) * 0.12;
          this.squashVel = 0;
          this.spawnRipple(ev.x, ev.y, ev.z, 0xffffff, 0.95);
          this.spawnBurst(ev.x, ev.y + 0.05, ev.z, 8, [0xffffff, 0xe0f2fe], 3.2, 1.4);

          if (ev.platformId) {
            const rt = this.platformMap.get(ev.platformId);
            if (rt) rt.sinkVel = -2.8;
          }
          if (k > 0.72) this.camShake = Math.max(this.camShake, 0.18);
        } else if (ev.type === 'bounce') {
          landedOrAdvanced = true;
          this.sound.playBounce();
          this.squashScaleY = 1.32;
          this.squashVel = 0;
          this.camFov = 64.5;
          this.camShake = Math.max(this.camShake, 0.24);
          this.spawnRipple(ev.x, ev.y, ev.z, 0x6ee7b7, 1.15);
          this.spawnBurst(ev.x, ev.y + 0.1, ev.z, 16, [0x27e86b, 0xffffff, 0xfef08a], 5.6, 4.8);
          if (ev.platformId) {
            const rt = this.platformMap.get(ev.platformId);
            if (rt) rt.sinkVel = -3.4;
          }
        } else if (ev.type === 'checkpoint') {
          landedOrAdvanced = true;
          this.sound.playCheckpoint();
          this.toastCounter += 1;
          this.checkpointToast = {
            id: this.toastCounter,
            stage: ev.stage ?? this.player.stage,
            name: ev.label ?? this.player.stageName,
          };
          this.toastClearTimer = 2.2;
          this.spawnRipple(ev.x, ev.y - 1.9, ev.z, 0x67e8f9, 1.4);
          this.spawnBurst(
            ev.x,
            ev.y,
            ev.z,
            22,
            [0xffffff, 0x38bdf8, 0xfacc15, 0x25c95d, 0xf472b6],
            6.2,
            5.5,
          );
          if (ev.platformId) {
            const rt = this.platformMap.get(ev.platformId);
            if (rt) {
              rt.activated = true;
              rt.activateFlash = 1.0;
            }
          }
          this.emitHud(true);
        } else if (ev.type === 'respawn') {
          this.sound.playRespawn();
          this.camShake = Math.max(this.camShake, 0.28);
          this.ribbonTrail.reset();
          this.spawnBurst(ev.x, ev.y + 0.6, ev.z, 14, [0xffffff, 0x93c5fd], 4.0, 2.8);
          this.syncCourseStream();
          this.emitHud(true);
        }
      }

      if (landedOrAdvanced) {
        if (this.player.maxSeqReached > this.bestJumps) {
          this.bestJumps = this.player.maxSeqReached;
          this.saveBestJumps(this.bestJumps);
        }
        // Generate fresh random platforms ahead and prune crossed world behind!
        this.syncCourseStream();
      }

      if (this.toastClearTimer > 0) {
        this.toastClearTimer -= rawDt;
        if (this.toastClearTimer <= 0) {
          this.checkpointToast = null;
          this.emitHud(true);
        }
      }

      if (this.redeemToastTimer > 0) {
        this.redeemToastTimer -= rawDt;
        if (this.redeemToastTimer <= 0) {
          this.activeRedeemToast = null;
          this.emitHud(true);
        }
      }

      this.updateFallingHazards(rawDt);

      this.emitHud(false);
    }

    // Update active streamed platforms, ASMR cushion spring, and portal glow
    let groundedSink = 0;
    for (let i = 0; i < this.platformRuntimes.length; i++) {
      const rt = this.platformRuntimes[i];
      const pose = evaluatePlatformPose(rt.def, this.simTime);

      // Soft memory-foam ASMR cushion spring back to rest
      const springSink = -rt.sinkOffset * 180;
      rt.sinkVel = (rt.sinkVel + springSink * rawDt) * Math.exp(-13 * rawDt);
      rt.sinkOffset += rt.sinkVel * rawDt;
      if (Math.abs(rt.sinkOffset) < 0.0005 && Math.abs(rt.sinkVel) < 0.005) {
        rt.sinkOffset = 0;
        rt.sinkVel = 0;
      }

      rt.group.position.set(pose.x, pose.y + rt.sinkOffset, pose.z);
      if (this.player.grounded && this.player.groundPlatformId === rt.def.id) {
        groundedSink = rt.sinkOffset;
      }

      if (rt.def.blink) {
        rt.material.opacity = pose.opacity;
        rt.mainMesh.visible = pose.opacity > 0.05;
        if (pose.warning) {
          rt.material.emissive.setHex(0xffffff);
          rt.material.emissiveIntensity = 0.25 + Math.sin(this.wallTime * 28) * 0.2;
        } else {
          rt.material.emissiveIntensity = 0;
        }
      }

      if (rt.portalMat && rt.glowSprite) {
        const distToPlayer = Math.hypot(
          pose.x - this.player.x,
          pose.z - this.player.z,
        );
        const fogFade = THREE.MathUtils.clamp((104 - distToPlayer) / 48, 0, 1);

        if (rt.activateFlash > 0) {
          rt.activateFlash = Math.max(0, rt.activateFlash - rawDt * 1.4);
          rt.portalMat.emissive.setHex(0x60f7a8);
          rt.portalMat.emissiveIntensity = 2.0 + rt.activateFlash * 1.8;
          rt.glowSprite.material.color.setHex(0x7effbd);
          rt.glowSprite.material.opacity = 0.78 * fogFade;
        } else if (rt.activated) {
          rt.portalMat.emissive.setHex(0x88f5ff);
          rt.portalMat.emissiveIntensity = 1.9 + Math.sin(this.wallTime * 2.5) * 0.22;
          rt.glowSprite.material.color.setHex(0x9eefff);
          rt.glowSprite.material.opacity = 0.72 * fogFade;
        } else {
          rt.portalMat.emissiveIntensity = 1.95 + Math.sin(this.wallTime * 2.4 + i) * 0.16;
          rt.glowSprite.material.opacity = 0.72 * fogFade;
        }
      }
    }

    // Spring-damp squash & stretch back to 1.0
    const springF = (1 - this.squashScaleY) * 145;
    this.squashVel = (this.squashVel + springF * rawDt) * Math.exp(-12 * rawDt);
    this.squashScaleY += this.squashVel * rawDt;

    // Update avatar transform (including soft platform cushion dip when grounded!)
    this.avatar.root.position.set(
      this.player.x,
      this.player.y + groundedSink,
      this.player.z,
    );
    this.avatar.root.rotation.y = this.player.yaw;
    updateAvatarAnimation(this.avatar, {
      speedXZ: Math.hypot(this.player.vx, this.player.vz),
      vy: this.player.vy,
      grounded: this.player.grounded,
      jumpArc: this.player.jumpArc,
      time: this.wallTime,
      dt: Math.max(0.008, rawDt),
      squashScaleY: this.squashScaleY,
      tumbleTimer: this.player.tumbleTimer,
      speedBoostActive: this.player.speedBoostTimer > 0,
    });

    this.updateContactShadow();
    this.updateParticles(rawDt);
    this.updateRipples(rawDt);
    this.updateCamera(rawDt);

    if (this.phase === 'playing') {
      const emitting =
        !this.player.grounded ||
        this.player.jumpArc !== null ||
        this.player.tumbleTimer > 0 ||
        this.player.speedBoostTimer > 0;
      this.avatar.root.updateMatrixWorld(true);
      _v1.set(0, 1.05, 0.24);
      this.avatar.bodyPivot.localToWorld(_v1);
      this.ribbonTrail.update({
        x: _v1.x,
        y: _v1.y,
        z: _v1.z,
        emitting,
        maxAge: this.player.speedBoostTimer > 0 ? 0.56 : 0.42,
        dt: rawDt,
        cameraPos: this.camera.position,
      });
    }

    this.sunLight.position.set(this.player.x + 28, this.player.y + 46, this.player.z + 22);
    this.sunLight.target.position.set(this.player.x, this.player.y, this.player.z - 8);

    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private updateCamera(dt: number): void {
    const k = 1 - Math.exp(-8.5 * Math.max(0.008, dt));

    const boostFov = this.player.speedBoostTimer > 0 ? 4.5 : 0;
    const targetFov =
      (this.player.jumpArc ? (this.player.jumpArc.isBounce ? 62.5 : 59.5) : 56) + boostFov;
    this.camFov += (targetFov - this.camFov) * (1 - Math.exp(-7 * Math.max(0.008, dt)));
    if (Math.abs(this.camera.fov - this.camFov) > 0.05) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.phase === 'title') {
      const swayX = Math.sin(this.wallTime * 0.42) * 0.42;
      const swayY = Math.cos(this.wallTime * 0.35) * 0.16;
      _v1.set(2.55 + swayX, 4.35 + swayY, 6.8);
      _v2.set(-2.5, 1.35, -14.5);
      this.camPos.lerp(_v1, k);
      this.camLook.lerp(_v2, k);
    } else {
      // Camera is dynamically locked onto the next parkour jump (no mouse override)
      const aim = computeCameraAim(this.player, this.course, this.camYaw);
      const yawBlend = 1 - Math.exp(-7.2 * Math.max(0.008, dt));
      const pitchBlend = 1 - Math.exp(-5.5 * Math.max(0.008, dt));
      this.camYaw += shortestAngleDelta(this.camYaw, aim.yaw) * yawBlend;
      this.camPitch += (aim.pitch - this.camPitch) * pitchBlend;

      const dist = 7.4;
      const sideOffset = 1.25;
      const sinY = Math.sin(this.camYaw);
      const cosY = Math.cos(this.camYaw);
      const horizDist = Math.cos(this.camPitch) * dist;
      const vertHeight = Math.sin(this.camPitch) * dist + 2.0;

      const targetX = this.player.x + sinY * horizDist + cosY * sideOffset;
      const targetY = this.player.y + vertHeight;
      const targetZ = this.player.z + cosY * horizDist - sinY * sideOffset;

      const lookAhead = 4.4;
      const lookY = this.player.y * 0.65 + aim.aimY * 0.35 + 1.25;
      _v1.set(targetX, targetY, targetZ);
      _v2.set(
        this.player.x - sinY * lookAhead + cosY * (sideOffset * 0.12),
        lookY,
        this.player.z - cosY * lookAhead - sinY * (sideOffset * 0.12),
      );

      this.camPos.lerp(_v1, k);
      this.camLook.lerp(_v2, k);
    }

    let shakeX = 0;
    let shakeY = 0;
    if (this.camShake > 0.002) {
      const mag = this.camShake * this.camShake * 1.1;
      shakeX = (Math.random() - 0.5) * mag;
      shakeY = (Math.random() - 0.5) * mag;
      this.camShake = Math.max(0, this.camShake - dt * 1.9);
    }

    this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
    this.camera.lookAt(this.camLook);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('contextmenu', this.handleContextMenu);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);

    this.clearActiveHazards();
    for (const rt of [...this.platformRuntimes]) {
      this.removePlatformMesh(rt.def.id);
    }
    for (const pr of [...this.propRuntimes]) {
      this.removePropMesh(pr.id);
    }

    this.sound.dispose();
    this.avatar.dispose();
    this.disposables.forEach((d) => d.dispose());
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
