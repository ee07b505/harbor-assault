// 海港突击 · HARBOR ASSAULT — 核心 3D 实时游戏引擎（49节骨骼战术士兵 + AI PBR 无缝海港 + 网格 A* 掩体 AI）
import * as THREE from '../vendor/three.module.min.js';
import {
  createSunLight,
  createFillLight,
  createSkyGradient,
  createWaterSurface,
  createDistantRange,
  createCloudLayer,
  createRoundedBox,
} from '../vendor/VisualKit.js';
import { createVfxDirector, VfxPreset } from '../vendor/VfxKit.js';
import {
  RECOIL_IMPULSES_27,
  DIFFICULTIES,
  WEAPONS,
  DROP_RIFLE_IDS,
  MELEE_SPEC,
  GRENADE_SPEC,
  GADGET_ORDER,
  TACTICAL_GADGETS,
  ADRENALINE_SPEC,
  BASE_UPGRADES,
  BINGO_BONUSES,
  ENEMY_TYPES,
  ZONES,
  MISSIONS,
  computePlayerDamage,
} from './data.js';
import { HarborAudio } from './audio.js';
import { HarborEventBus } from './eventBus.js';
import { HarborAssetBank } from './assetLoader.js';
import { createHarborTextures } from './textures.js';
import { HarborPostFX } from './postfx.js';
import { TILE_SIZE, createRng, generateZoneLayout } from './levelGen.js';
import {
  findGridPath,
  chooseTacticalPosition,
  computeSeparationForce,
  FireSlotCoordinator,
} from './pathfinding.js';
import {
  buildCommandoActor,
  buildEnemyActor,
  buildPickupMesh,
  buildAssaultChopper,
  buildGantryCrane,
  buildHarborLampPost,
  buildFuelBarrel,
  buildLootboxMesh,
  buildWoodenCrateObstacle,
  buildSandbagWall,
  buildWarehouseRackObstacle,
  buildFuelTankObstacle,
  buildHarborForklift,
  buildCargoShip,
  buildWarehouseRoofTrusses,
  buildParachuteCanopy,
  buildCrossbowBoltMesh,
  buildFirePoolVisual,
  buildDestructibleCrate,
  buildExitGate,
  buildHarborBuoy,
  buildRefineryTowerCluster,
  buildHarborSeagulls,
  buildMarketStall,
  buildRescueBeacon,
} from './models.js';
import { getWeaponSilhouette, getUpgradeIcon, AMMO_ICONS, renderStatBars } from './icons.js';

function turnToward(current, target, maxStep) {
  let diff = ((target - current + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  if (Math.abs(diff) <= maxStep) return target;
  return current + Math.sign(diff) * maxStep;
}

const STORAGE_KEY = 'harbor_assault_save_v1';
const SETTINGS_KEY = 'harbor_assault_settings_v1';
const ICON_SOUND_ON = '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 8v4h3.5l4.5 3.5V4.5L6.5 8H3z"/><path d="M14 7.2a4.2 4.2 0 0 1 0 5.6"/><path d="M16.2 5a7 7 0 0 1 0 10"/></svg>';
const ICON_SOUND_OFF = '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 8v4h3.5l4.5 3.5V4.5L6.5 8H3z"/><path d="M14 7.5l4 5M18 7.5l-4 5"/></svg>';
const ICON_SKULL = '<svg viewBox="0 0 20 20" width="13" height="13" fill="currentColor"><path d="M10 2.5c-4 0-7 2.8-7 6.5 0 2.2 1.1 4 2.6 5.1V17h2.2v-1.8h1.1V17h2.2v-1.8h1.1V17h2.2v-2.9c1.5-1.1 2.6-2.9 2.6-5.1 0-3.7-3-6.5-7-6.5zM7.4 10.6a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm5.2 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z"/></svg>';

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function formatTime(sec) {
  // 按厘秒整数换算，避免 59.996 秒被四舍五入成 "01:60.00"
  const cs = Math.floor(Math.max(0, sec) * 100 + 1e-6);
  const m = Math.floor(cs / 6000);
  const rem = (cs % 6000) / 100;
  return `${String(m).padStart(2, '0')}:${rem.toFixed(2).padStart(5, '0')}`;
}

export class HarborAssaultGame {
  constructor() {
    this.canvas = document.getElementById('game');
    this.crossCanvas = document.getElementById('crosshair-layer');
    this.crossCtx = this.crossCanvas.getContext('2d');
    this.minimapCanvas = document.getElementById('minimap');
    this.minimapCtx = this.minimapCanvas.getContext('2d');

    this.audio = new HarborAudio();
    this.save = this.loadSave();
    this.settings = this.loadSettings();
    this.audio.setMasterVolume(this.settings.volume / 100);
    this.audio.setBgmEnabled(this.settings.bgm);
    this.audio.setSfxEnabled(this.settings.sfx);

    // 内部零 vibrate 阻尼相机冲击控制器（彻底消除浏览器 navigator.vibrate 警告）
    this.camShake = 0;
    this.camShakeAngle = 0;
    this.camFovKick = 0;
    this.slowMoTimer = 0;
    this.slowMoScale = 1.0;
    this.pendingVictoryTimer = 0;
    this.pendingDefeatTimer = 0;
    this.pendingDefeatInfo = null;
    this.bossDeathFxTimer = 0;
    this.bossDeathPos = null;
    this.introBlend = 0;
    this.introStartPos = new THREE.Vector3();
    this.introStartLook = new THREE.Vector3();
    this.zoneTransitioning = false;
    this.zoneStartSnapshot = null;
    this.onboardDismissed = false;
    this.earlyCrateOfferUsed = false;
    this.radioToastTimer = 0;
    this.multiKillCount = 0;
    this.multiKillTimer = 0;
    this.hpLagDisplay = 100;
    this.bossHpLagDisplay = 100;
    this.footstepAccum = 0;
    this.damageArcs = [];
    this.destructibles = [];
    this.buoys = [];
    this.refineries = [];
    this.gulls = null;
    this.grenadeArcLine = null;
    this.bossDashLine = null;

    // 校准后的写实战术默认移速（5.2 m/s）与电影后期参数
    this.tuningValues = {
      playerSpeed: 5.2,
      rollCooldown: 1.05,
      rollIFrames: 0.30,
      recoilStrength: 1.0,
      cameraLookAhead: 0.15,
      screenShake: 1.0,
      bloomStrength: 0.82,
      exposure: 1.22,
    };
    this.loadTuning();

    this.phase = 'title';
    this.result = null;
    this.difficultyId = 'normal';
    this.skinId = 'navy';
    this.starterId = 'BasicPistol';
    this.seed = 48291;
    this.combatRng = createRng(this.seed ^ 0x51a7b3);

    this.fixedDt = 1 / 60;
    this.accum = 0;
    this.tick = 0;
    this.fps = 60;
    this.elapsedSec = 0;
    this.hitstopTimer = 0;
    this.bannerTimer = 0;

    this.keys = new Set();
    this.mouseScreen = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.42 };
    this.mouseWorld = new THREE.Vector3();
    this.mouseDownL = false;
    this.rollBuffer = 0;
    this.meleeBuffer = 0;
    this.grenadeHolding = false;
    this.grenadeCharge = 0;
    this.grenadeIndicator = null;

    this.zoneIndex = 0;
    this.layout = null;
    this.activeRoomIndex = 0;
    this.enemies = [];
    this.corpses = [];
    this.parachutes = [];
    this.damageNumbers = [];
    this.scorchDecals = [];
    this.hitMarkerTimer = 0;
    this.hitMarkerKill = false;
    this.fireSlots = new FireSlotCoordinator();
    this.bus = new HarborEventBus();
    this.assets = new HarborAssetBank();
    this.projectiles = [];
    this.grenades = [];
    this.fields = [];
    this.smokeClouds = [];
    this.explosionFx = [];
    this.tallOccluders = [];
    this.marketStalls = [];
    this.rescueBeacons = [];
    this.barrels = [];
    this.lootboxes = [];
    this.pickups = [];
    this.shells = [];
    this.gateMeshes = [];
    this.exitMesh = null;
    this.lampLightsPos = [];
    this.sodiumLights = [];
    this.combatFlashLight = null;
    this.combatFlashTimer = 0;
    this.combatFlashMax = 0.08;
    this.combatFlashPeak = 0;
    this.motePoints = null;
    this.chopper = null;
    this.chopperFlyTimer = 0;
    this.bossZoneRing = null;
    this.bossZoneRadius = 21;
    this.bossZoneActive = false;
    this.bossZoneTick = 0;
    this.runStats = {
      kills: 0,
      shotsFired: 0,
      shotsHit: 0,
      crits: 0,
      totalDamage: 0,
      roomsCleared: 0,
      barrelKills: 0,
      killer: '',
      killerWeapon: '',
    };

    this.bingoBoard = [];
    this.ownedUpgrades = new Set();
    this.completedLines = new Set();
    this.pendingCandidates = [];
    this.pendingBonusMode = false;
    this.pendingBonusChoices = [];

    this.initThree();
    this.initPlayer();
    this.bindUI();
    this.bindInputs();
    this.buildTitleDiorama();
    this.exposeAgentHook();
    this.refreshTitleUI();
    this.assets.loadAll(this.renderer).then(() => this.onAssetsReady());

    this.lastFrameTime = performance.now();
    requestAnimationFrame(t => this.frame(t));
  }

  onAssetsReady() {
    this.textures = createHarborTextures(this.assets);
    if (this.motePoints?.material) {
      this.motePoints.material.map = this.textures.moteTex;
      this.motePoints.material.needsUpdate = true;
    }
    if (this.grenadeIndicator?.material) {
      this.grenadeIndicator.material.map = this.textures.warningRingTex;
      this.grenadeIndicator.material.needsUpdate = true;
    }

    // 热替换玩家为 49 节骨骼士兵实模
    const oldPos = this.playerVisual.root.position.clone();
    const oldRotY = this.playerVisual.root.rotation.y;
    this.scene.remove(this.playerVisual.root);
    this.playerVisual = buildCommandoActor(this.skinId, this.assets);
    this.playerVisual.root.position.copy(oldPos);
    this.playerVisual.root.rotation.y = oldRotY;
    this.scene.add(this.playerVisual.root);
    this.syncWeaponVisual();

    if (this.phase === 'title') {
      this.buildTitleDiorama();
    } else if (this.layout) {
      this.rebuildLiveVisualsAfterAssets();
    }
  }

  rebuildLiveVisualsAfterAssets() {
    if (!this.layout) return;
    while (this.worldGroup.children.length) this.worldGroup.remove(this.worldGroup.children[0]);
    this.gateMeshes = [];
    this.exitMesh = null;
    this.lampLightsPos = [];
    this.renderZoneGeometry(this.layout, { spawnDynamic: false });
    this.syncGateVisuals();
    if (this.layout.exitPortal?.active && this.exitMesh) {
      this.exitMesh.glowMat.opacity = 0.88;
    }

    // 热替换在场油桶、补给箱、敌兵与地面掉落物为写实 CC0 实模与骨骼士兵
    for (const b of this.barrels) {
      if (!b.alive) continue;
      this.dynamicGroup.remove(b.mesh);
      b.mesh = buildFuelBarrel(this.assets);
      b.mesh.position.set(b.x, 0, b.z);
      this.dynamicGroup.add(b.mesh);
    }
    for (const lb of this.lootboxes) {
      this.dynamicGroup.remove(lb.mesh);
      const { root, lid, beaconMat } = buildLootboxMesh(this.assets);
      root.position.set(lb.x, 0, lb.z);
      if (lb.opened && lid) lid.rotation.x = -1.2;
      this.dynamicGroup.add(root);
      lb.mesh = root;
      lb.lid = lid;
      lb.beaconMat = beaconMat;
    }
    for (const dc of this.destructibles) {
      if (!dc.alive) continue;
      this.dynamicGroup.remove(dc.mesh);
      dc.mesh = buildDestructibleCrate(this.assets, this.textures);
      dc.mesh.position.set(dc.x, 0, dc.z);
      this.dynamicGroup.add(dc.mesh);
    }
    for (const e of this.enemies) {
      if (!e.alive) continue;
      this.dynamicGroup.remove(e.vis.root);
      e.vis = buildEnemyActor(e.type, this.assets, this.textures);
      e.vis.root.position.set(e.x, 0, e.z);
      e.vis.root.rotation.y = e.yaw;
      this.dynamicGroup.add(e.vis.root);
    }
    for (const p of this.pickups) {
      if (p.collected) continue;
      this.dynamicGroup.remove(p.mesh);
      p.mesh = buildPickupMesh(p.kind, p.weaponId, this.assets);
      p.mesh.position.set(p.x, 0.35, p.z);
      this.dynamicGroup.add(p.mesh);
    }
  }

  loadSave() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.version === 1) return parsed;
      }
    } catch {}
    return {
      version: 1,
      bestTime: { normal: null, hard: null },
      missions: { firstClear: 0, hardClear: 0, barrelKills: 0, bingoMaster: 0 },
    };
  }

  persistSave() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.save)); } catch {}
  }

  loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p && typeof p === 'object') {
          return {
            volume: clamp(Number(p.volume ?? 78), 0, 100),
            bgm: p.bgm !== false,
            sfx: p.sfx !== false,
            screenShake: p.screenShake !== false,
          };
        }
      }
    } catch {}
    return { volume: 78, bgm: true, sfx: true, screenShake: true };
  }

  persistSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch {}
  }

  triggerShake(strength = 0.12, fovKick = 0, dirAngle = null) {
    if (!this.settings?.screenShake) return;
    const mult = this.tuningValues?.screenShake ?? 1.0;
    this.camShake = Math.min(0.65, Math.max(this.camShake, strength * mult));
    if (dirAngle !== null) this.camShakeAngle = dirAngle;
    else this.camShakeAngle = Math.random() * Math.PI * 2;
    this.camFovKick = clamp(this.camFovKick + fovKick * mult, -3.5, 4.5);
  }

  showRadioToast(text, dur = 1.9) {
    const el = document.getElementById('radio-toast');
    if (!el) return;
    el.textContent = text;
    el.classList.remove('hidden');
    this.radioToastTimer = dur;
  }

  hideLiveOverlays() {
    document.getElementById('pickup-prompt')?.classList.add('hidden');
    document.getElementById('banner')?.classList.add('hidden');
    document.getElementById('radio-toast')?.classList.add('hidden');
    document.getElementById('onboard-hint')?.classList.add('hidden');
  }

  loadTuning() {
    fetch('./tuning.json')
      .then(r => (r.ok ? r.json() : null))
      .then(cfg => {
        if (!cfg || !cfg.params) return;
        for (const [k, meta] of Object.entries(cfg.params)) {
          if (typeof meta?.value === 'number') this.tuningValues[k] = meta.value;
        }
      })
      .catch(() => {});
  }

  // 生成黄金黄昏重工业 PMREM IBL 环境反射贴图（冷海蓝天顶 + 浓烈琥珀落日地平线）
  buildHarborEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(40, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0x38587a, side: THREE.BackSide })
    );
    const horizon = new THREE.Mesh(
      new THREE.CylinderGeometry(36, 36, 14, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xf49b4e, side: THREE.BackSide })
    );
    horizon.position.y = 2.5;
    const sunPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(28, 16),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.85, 1.1), side: THREE.DoubleSide })
    );
    sunPanel.position.set(22, 11, -22);
    sunPanel.lookAt(0, 0, 0);
    const seaFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(70, 70),
      new THREE.MeshBasicMaterial({ color: 0x162b3c, side: THREE.DoubleSide })
    );
    seaFloor.rotation.x = -Math.PI / 2;
    seaFloor.position.y = -12;

    envScene.add(sky, horizon, sunPanel, seaFloor);
    const envRT = pmrem.fromScene(envScene, 0.04);
    pmrem.dispose();
    return envRT.texture;
  }

  initThree() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);

    // 硬件 GPU 自动开启 2048px 柔和实时斜阳阴影；软件渲染器安全回退至精准太阳角度投影面（杜绝 WebGL 报错）
    const gl = this.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const glRenderer = String(gl.getParameter(gl.RENDERER) || '');
    const unmasked = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    this.isSoftwareGL = /swiftshader|llvmpipe|software/i.test(`${glRenderer} ${unmasked}`);

    this.renderer.shadowMap.enabled = !this.isSoftwareGL;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.20;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.postfx = new HarborPostFX(this.renderer, window.innerWidth, window.innerHeight);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x1b2736, 0.0052);
    this.scene.environment = this.buildHarborEnvironment();

    this.camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.5, 320);
    this.camera.position.set(0, 18.5, 14);
    this.camTarget = new THREE.Vector3();
    this.camPos = new THREE.Vector3(0, 18.5, 14);

    // 黄金黄昏重工业明暗分层布光：低角度浓烈暖金斜阳主光 + 深冷海蓝暮色半球光 + 冰蓝轮廓光
    this.scene.add(createSkyGradient({ sunDirection: [0.68, 0.14, -0.72] }));
    this.scene.add(createDistantRange({ radius: 175 }));
    this.scene.add(createCloudLayer({ count: 10 }));

    this.sunLight = createSunLight({ radius: 52 });
    this.sunLight.color.setHex(0xffd08c);
    this.sunLight.intensity = 2.85;
    this.sunLight.castShadow = !this.isSoftwareGL;
    if (!this.isSoftwareGL && this.sunLight.shadow) {
      this.sunLight.shadow.mapSize.set(2048, 2048);
      this.sunLight.shadow.camera.left = -28;
      this.sunLight.shadow.camera.right = 28;
      this.sunLight.shadow.camera.top = 28;
      this.sunLight.shadow.camera.bottom = -28;
      this.sunLight.shadow.camera.near = 4;
      this.sunLight.shadow.camera.far = 96;
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.04;
      this.sunLight.shadow.camera.updateProjectionMatrix();
    }
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const fill = createFillLight({ intensity: 0.65 });
    this.scene.add(fill);

    this.hemiLight = new THREE.HemisphereLight(0x88b8de, 0x3b4856, 1.15);
    this.scene.add(this.hemiLight);

    // 前左 3/4 冷海天光补光：确保面向镜头的角色、集装箱波纹与道具正面层次分明不发黑
    const rim = new THREE.DirectionalLight(0x9bc8ee, 1.05);
    rim.position.set(-22, 16, 22);
    this.scene.add(rim);

    // 6 盏动态复用暖琥珀码头钠灯真实 PointLight（实时照亮周边混凝土与集装箱波纹）
    this.sodiumLights = [];
    for (let i = 0; i < 6; i++) {
      const pl = new THREE.PointLight(0xff9c3a, 18, 17, 1.65);
      pl.position.set(0, -50, 0);
      this.scene.add(pl);
      this.sodiumLights.push({ light: pl, phase: i * 1.37 });
    }

    // 1 盏专属战斗动态火光 PointLight（开枪枪口闪光与油桶/手雷爆炸瞬时照亮周围掩体）
    this.combatFlashLight = new THREE.PointLight(0xffc966, 0, 16, 1.8);
    this.combatFlashLight.position.set(0, -50, 0);
    this.scene.add(this.combatFlashLight);

    // 深海大西洋黄昏海面 + 远景夕阳水面暖金倒影带
    this.water = createWaterSurface({ size: [340, 340], quality: 'standard', color: 0x0d2638 });
    this.water.position.set(0, -0.62, 0);
    this.scene.add(this.water);

    this.textures = createHarborTextures(this.assets);

    // 漂浮黄昏海雾与微尘粒子层（赋予空气透视与电影景深）
    const moteCount = 160;
    const motePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (Math.random() - 0.5) * 44;
      motePos[i * 3 + 1] = 0.6 + Math.random() * 5.8;
      motePos[i * 3 + 2] = (Math.random() - 0.5) * 44;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    const moteMat = new THREE.PointsMaterial({
      map: this.textures.moteTex,
      color: new THREE.Color(1.4, 1.05, 0.65),
      size: 0.42,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.motePoints = new THREE.Points(moteGeo, moteMat);
    this.scene.add(this.motePoints);
    this.vfx = createVfxDirector({
      presets: {
        sparks: VfxPreset.BULLET_IMPACT,
        slash: VfxPreset.MELEE_IMPACT,
        smoke: VfxPreset.IMPACT_DUST,
        block: VfxPreset.BLOCK_SPARK,
        ring: VfxPreset.SHOCK_RING,
      },
    });
    this.scene.add(this.vfx.container);

    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);
    this.dynamicGroup = new THREE.Group();
    this.scene.add(this.dynamicGroup);

    // 3D 破片手雷抛物线虚线弧轨
    const arcGeo = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 18 }, () => new THREE.Vector3()));
    const arcMat = new THREE.LineDashedMaterial({
      color: 0xffd166,
      dashSize: 0.45,
      gapSize: 0.25,
      transparent: true,
      opacity: 0.85,
    });
    this.grenadeArcLine = new THREE.Line(arcGeo, arcMat);
    this.grenadeArcLine.visible = false;
    this.scene.add(this.grenadeArcLine);

    // Boss 重装冲锋地面红色轨迹预告带
    const dashGeo = new THREE.PlaneGeometry(2.1, 1);
    dashGeo.translate(0, 0.5, 0);
    const dashMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.6, 0.26, 0.24),
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.bossDashLine = new THREE.Mesh(dashGeo, dashMat);
    this.bossDashLine.rotation.x = -Math.PI / 2;
    this.bossDashLine.position.y = 0.08;
    this.bossDashLine.visible = false;
    this.scene.add(this.bossDashLine);

    const indGeo = new THREE.PlaneGeometry(1, 1);
    const indMat = new THREE.MeshBasicMaterial({
      map: this.textures.warningRingTex,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.grenadeIndicator = new THREE.Mesh(indGeo, indMat);
    this.grenadeIndicator.rotation.x = -Math.PI / 2;
    this.grenadeIndicator.position.y = 0.09;
    this.grenadeIndicator.visible = false;
    this.scene.add(this.grenadeIndicator);

    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.05);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.postfx) this.postfx.resize(w, h);
    this.crossCanvas.width = w;
    this.crossCanvas.height = h;
  }

  triggerCombatFlash(x, z, intensity = 24, duration = 0.08, colorHex = 0xffcb66, distance = 15) {
    if (!this.combatFlashLight) return;
    this.combatFlashLight.color.setHex(colorHex);
    this.combatFlashLight.distance = distance;
    this.combatFlashLight.position.set(x, 1.35, z);
    this.combatFlashPeak = Math.max(this.combatFlashPeak, intensity);
    this.combatFlashMax = Math.max(0.05, duration);
    this.combatFlashTimer = duration;
  }

  initPlayer() {
    this.playerVisual = buildCommandoActor(this.skinId, this.assets);
    this.scene.add(this.playerVisual.root);
    this.resetPlayerState();
  }

  resetPlayerState() {
    const starter = WEAPONS[this.starterId] || WEAPONS.BasicPistol;
    this.player = {
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vz: 0,
      yaw: Math.PI,
      radius: 0.48,
      hp: 100,
      maxHp: 100,
      armor: 0,
      maxArmor: 100,
      action: 'FREE',
      rollTimer: 0,
      rollDuration: 0.48,
      rollCooldown: 0,
      rollDirX: 0,
      rollDirZ: -1,
      rollYaw: Math.PI,
      rollLandedDust: false,
      recoilKick: 0,
      deathProgress: 0,
      momentumTimer: 0,
      tacticalRollReady: false,
      luckyPanCd: 0,
      meleeTimer: 0,
      meleeCooldown: 0,
      meleeSwingSign: 1,
      fireCooldown: 0,
      recoilIndex: 0,
      recoilHeat: 0,
      moveSpread: 0,
      continuousFireSec: 0,
      idleNoAttackSec: 0,
      reloading: false,
      reloadElapsed: 0,
      reloadDuration: 1.8,
      activeReloadTried: false,
      hitFlash: 0,
      muzzleTimer: 0,
      swapTimer: 0,
      walkCycle: 0,
      grenadeCount: GRENADE_SPEC.maxCarried,
      grenadeRegenTimer: 0,
      activeGadget: 'frag',
      chips: 20,
      adrenalineTimer: 0,
      slots: [
        null,
        null,
        { id: starter.id, mag: starter.mag, reserve: Math.min(starter.maxReserve, starter.mag * 5) },
        { id: 'MELEE', name: MELEE_SPEC.name },
        { id: 'GRENADE', name: GRENADE_SPEC.name },
      ],
      activeSlot: 2,
      lastGunSlot: 2,
    };
    this.syncWeaponVisual();
  }

  currentSlotObj() {
    return this.player.slots[this.player.activeSlot];
  }

  currentWeaponCfg() {
    const s = this.currentSlotObj();
    if (!s || s.id === 'MELEE' || s.id === 'GRENADE') return null;
    return WEAPONS[s.id] || null;
  }

  syncWeaponVisual() {
    const s = this.currentSlotObj();
    if (!s) return;
    if (s.id === 'MELEE') this.playerVisual.setWeaponModel('crowbar');
    else if (s.id === 'GRENADE') this.playerVisual.setWeaponModel('pistol');
    else {
      const cfg = WEAPONS[s.id];
      this.playerVisual.setWeaponModel(cfg?.modelType || 'pistol', cfg?.glbTint ?? null);
    }
  }

  cycleGadget(silent = false) {
    if (!this.player) return 'frag';
    const cur = this.player.activeGadget || 'frag';
    const idx = GADGET_ORDER.indexOf(cur);
    const next = GADGET_ORDER[(idx + 1) % GADGET_ORDER.length];
    this.player.activeGadget = next;
    const gCfg = TACTICAL_GADGETS[next];
    if (!silent) {
      this.audio?.playWeaponSwap?.();
      this.showRadioToast(`战术副具 · ${gCfg.shortName}`, 1.3);
      this.bus?.emit('gadget:cycle', { gadget: next });
      this.updateHUD();
    }
    return next;
  }

  buildTitleDiorama() {
    this.clearWorld();
    if (this.postfx) this.postfx.chromaticBoost = 0;
    const preview = generateZoneLayout(0, this.seed);
    this.layout = preview;
    this.renderZoneGeometry(preview);
    this.player.x = preview.spawn.worldX;
    this.player.z = preview.spawn.worldZ;
    this.player.y = 0;
    this.playerVisual.root.position.set(this.player.x, 0, this.player.z);
    this.playerVisual.root.rotation.y = 0.55;
  }

  clearWorld() {
    while (this.worldGroup.children.length) this.worldGroup.remove(this.worldGroup.children[0]);
    while (this.dynamicGroup.children.length) this.dynamicGroup.remove(this.dynamicGroup.children[0]);
    this.enemies = [];
    this.corpses = [];
    this.parachutes = [];
    this.damageNumbers = [];
    this.scorchDecals = [];
    this.fireSlots.clear();
    this.projectiles = [];
    this.grenades = [];
    this.fields = [];
    this.smokeClouds = [];
    this.explosionFx = [];
    this.tallOccluders = [];
    this.marketStalls = [];
    this.rescueBeacons = [];
    this.barrels = [];
    this.destructibles = [];
    this.lootboxes = [];
    this.pickups = [];
    this.shells = [];
    this.gateMeshes = [];
    this.exitMesh = null;
    this.buoys = [];
    this.refineries = [];
    this.gulls = null;
    this.lampLightsPos = [];
    for (const s of this.sodiumLights || []) s.light.position.set(0, -50, 0);
    this.chopper = null;
    this.chopperFlyTimer = 0;
    this.bossZoneRing = null;
    this.bossZoneActive = false;
    this.grenadeIndicator.visible = false;
    if (this.grenadeArcLine) this.grenadeArcLine.visible = false;
    if (this.bossDashLine) this.bossDashLine.visible = false;
  }

  // 构建整张战区的无缝世界 UV 地面网格（1 次 Draw Call，彻底消灭瓦片棋盘格接缝）
  buildSeamlessFloorMesh(layout, deckMat) {
    const { width, height, grid, toWorldX, toWorldZ } = layout;
    const pos = [];
    const norm = [];
    const uv = [];
    const half = TILE_SIZE * 0.5;
    const uvScale = 1 / 7.2;

    const pushQuad = (ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, u0, v0, u1, v1) => {
      pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, dx, dy, dz);
      for (let k = 0; k < 6; k++) norm.push(nx, ny, nz);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    };

    const isFloorLike = (x, y) => {
      if (x < 0 || y < 0 || x >= width || y >= height) return false;
      const v = grid[y][x];
      return v === 1 || v === 3 || v === 4;
    };

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!isFloorLike(x, y)) continue;
        const wx = toWorldX(x);
        const wz = toWorldZ(y);
        const x0 = wx - half, x1 = wx + half;
        const z0 = wz - half, z1 = wz + half;
        pushQuad(
          x0, 0, z1, x1, 0, z1, x1, 0, z0, x0, 0, z0,
          0, 1, 0,
          x0 * uvScale, z1 * uvScale, x1 * uvScale, z0 * uvScale
        );
        // 仅在码头临海边缘生成 0.85m 混凝土侧裙边
        if (grid[y][x - 1] === 0) pushQuad(x0, -0.85, z0, x0, -0.85, z1, x0, 0, z1, x0, 0, z0, -1, 0, 0, 0, 0, 1, 0.35);
        if (grid[y][x + 1] === 0) pushQuad(x1, -0.85, z1, x1, -0.85, z0, x1, 0, z0, x1, 0, z1, 1, 0, 0, 0, 0, 1, 0.35);
        if (grid[y - 1]?.[x] === 0) pushQuad(x1, -0.85, z0, x0, -0.85, z0, x0, 0, z0, x1, 0, z0, 0, 0, -1, 0, 0, 1, 0.35);
        if (grid[y + 1]?.[x] === 0) pushQuad(x0, -0.85, z1, x1, -0.85, z1, x1, 0, z1, x0, 0, z1, 0, 0, 1, 0, 0, 1, 0.35);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const mesh = new THREE.Mesh(geo, deckMat);
    mesh.receiveShadow = !this.isSoftwareGL;
    return mesh;
  }

  renderZoneGeometry(layout, { spawnDynamic = true } = {}) {
    const { width, height, grid, zone, rooms, gates, exitPortal, bounds, toWorldX, toWorldZ } = layout;

    // 按战区切换雾色与灯色基调（一眼区分四大海港战区）
    const biomeCfg = zone.id === 'fuel'
      ? { fog: 0x261d1c, lamp: 0xff8c3a, floorTex: this.textures.fuelFloorTex, floorBump: this.textures.fuelFloorBump, rough: 0.76, metal: 0.22 }
      : zone.id === 'customs'
        ? { fog: 0x162230, lamp: 0x7ec8f2, floorTex: this.textures.warehouseFloorTex, floorBump: this.textures.warehouseFloorBump, rough: 0.80, metal: 0.08 }
        : zone.id === 'berth'
          ? { fog: 0x201822, lamp: 0xff6b4a, floorTex: this.textures.yardFloorTex, floorBump: this.textures.yardFloorBump, rough: 0.84, metal: 0.08 }
          : { fog: 0x1b2736, lamp: 0xff9c3a, floorTex: this.textures.yardFloorTex, floorBump: this.textures.yardFloorBump, rough: 0.88, metal: 0.05 };

    if (this.scene.fog) this.scene.fog.color.setHex(biomeCfg.fog);
    for (const s of this.sodiumLights || []) s.light.color.setHex(biomeCfg.lamp);
    // Zone 3 海关货仓切换柔和室内顶光，压弱露天斜阳硬影；露天战区恢复黄金黄昏斜阳
    if (zone.id === 'customs') {
      this.sunLight.intensity = 1.45;
      this.sunLight.color.setHex(0xd4e8f8);
      if (this.hemiLight) { this.hemiLight.color.setHex(0xb8dcf5); this.hemiLight.intensity = 1.65; }
    } else {
      this.sunLight.intensity = 2.85;
      this.sunLight.color.setHex(0xffd08c);
      if (this.hemiLight) { this.hemiLight.color.setHex(0x88b8de); this.hemiLight.intensity = 1.15; }
    }

    const wallPositions = [];
    const bollardPositions = [];
    const fenderPositions = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (grid[y][x] === 2) {
          const wx = toWorldX(x), wz = toWorldZ(y);
          wallPositions.push([wx, wz]);
          if ((x + y) % 5 === 0) bollardPositions.push([wx, wz]);
          if ((x + y) % 3 === 0) {
            if (grid[y][x - 1] === 0) fenderPositions.push([wx - TILE_SIZE * 0.52, wz, Math.PI * 0.5]);
            else if (grid[y][x + 1] === 0) fenderPositions.push([wx + TILE_SIZE * 0.52, wz, Math.PI * 0.5]);
            else if (grid[y + 1]?.[x] === 0) fenderPositions.push([wx, wz + TILE_SIZE * 0.52, 0]);
          }
        }
      }
    }

    // 1. 无缝 AI PBR 地面（堆场沥青 / 油库铆钉铁板 / 货仓耐磨混凝土地坪）
    const deckMat = new THREE.MeshStandardMaterial({
      color: zone.id === 'fuel' ? 0xf2f4f8 : 0xe2e7ec,
      map: biomeCfg.floorTex,
      bumpMap: biomeCfg.floorBump,
      bumpScale: 0.04,
      roughness: biomeCfg.rough,
      metalness: zone.id === 'fuel' ? 0.14 : biomeCfg.metal,
    });
    this.worldGroup.add(this.buildSeamlessFloorMesh(layout, deckMat));

    // Zone 3 海关货仓：在仓库底部铺设整块暗色工业混凝土地基，防止相邻房间通道缝隙透出青色海水
    if (zone.id === 'customs') {
      const spanX = (bounds.maxTx - bounds.minTx + 4) * TILE_SIZE;
      const spanZ = (bounds.maxTy - bounds.minTy + 4) * TILE_SIZE;
      const cx = toWorldX((bounds.minTx + bounds.maxTx) * 0.5);
      const cz = toWorldZ((bounds.minTy + bounds.maxTy) * 0.5);
      const subSlab = new THREE.Mesh(
        new THREE.BoxGeometry(spanX, 0.35, spanZ),
        new THREE.MeshStandardMaterial({ color: 0x1c242d, roughness: 0.94, metalness: 0.05 })
      );
      subSlab.position.set(cx, -0.56, cz);
      this.worldGroup.add(subSlab);
    }

    // 2. 低矮风化混凝土黄黑警示防波护墙（AI PBR seawall 贴图）
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xd6dce2,
      map: this.textures.wallTex,
      bumpMap: this.textures.wallBump,
      bumpScale: 0.05,
      roughness: 0.88,
      metalness: 0.08,
    });
    const dummy = new THREE.Object3D();
    const wallGeo = new THREE.BoxGeometry(TILE_SIZE, 0.56, TILE_SIZE);
    const wallInst = new THREE.InstancedMesh(wallGeo, wallMat, wallPositions.length);
    wallPositions.forEach(([wx, wz], idx) => {
      dummy.position.set(wx, 0.28, wz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      wallInst.setMatrixAt(idx, dummy.matrix);
    });
    wallInst.instanceMatrix.needsUpdate = true;
    wallInst.castShadow = !this.isSoftwareGL;
    wallInst.receiveShadow = !this.isSoftwareGL;
    this.worldGroup.add(wallInst);

    // 3. 码头铸铁系船柱 + 仅贴临海护墙外侧的黑色橡胶防撞护舷
    if (bollardPositions.length > 0 && zone.id !== 'customs') {
      const bollardMat = new THREE.MeshStandardMaterial({ color: 0x3b4550, roughness: 0.44, metalness: 0.74 });
      const bollardGeo = new THREE.CylinderGeometry(0.16, 0.22, 0.52, 10);
      const bollardInst = new THREE.InstancedMesh(bollardGeo, bollardMat, bollardPositions.length);
      bollardPositions.forEach(([wx, wz], idx) => {
        dummy.position.set(wx, 0.80, wz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bollardInst.setMatrixAt(idx, dummy.matrix);
      });
      bollardInst.instanceMatrix.needsUpdate = true;
      bollardInst.castShadow = !this.isSoftwareGL;
      bollardInst.receiveShadow = !this.isSoftwareGL;
      this.worldGroup.add(bollardInst);

      if (fenderPositions.length > 0) {
        const fenderMat = new THREE.MeshStandardMaterial({ color: 0x1a1f25, roughness: 0.90, metalness: 0.08 });
        const fenderGeo = new THREE.BoxGeometry(0.95, 0.36, 0.20);
        const fenderInst = new THREE.InstancedMesh(fenderGeo, fenderMat, fenderPositions.length);
        fenderPositions.forEach(([fx, fz, rotY], idx) => {
          dummy.position.set(fx, -0.08, fz);
          dummy.rotation.set(0, rotY, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          fenderInst.setMatrixAt(idx, dummy.matrix);
        });
        fenderInst.instanceMatrix.needsUpdate = true;
        this.worldGroup.add(fenderInst);
      }
    }

    // 4. 分生态战区工业掩体（集装箱/双层叠箱/木货箱堆/叉车/储油罐/钢货架/沙袋阵）+ 泊位喷漆标线 + 水洼 + 工业灯柱
    const containerShadowMat = new THREE.MeshBasicMaterial({ color: 0x09111c, transparent: true, opacity: 0.34, depthWrite: false });
    const projectedSunMat = new THREE.MeshBasicMaterial({
      map: this.textures.shadowSoftTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    const puddleMat = new THREE.MeshStandardMaterial({
      color: 0x627c92,
      alphaMap: this.textures.puddleTex,
      transparent: true,
      opacity: zone.id === 'customs' ? 0.14 : 0.26,
      roughness: 0.08,
      metalness: 0.38,
      depthWrite: false,
    });
    const stencilTex = this.textures.stencils[this.zoneIndex % this.textures.stencils.length];
    const stencilMat = new THREE.MeshBasicMaterial({
      map: stencilTex,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });

    const sunShadowDirX = -26 / Math.hypot(26, 20);
    const sunShadowDirZ = -20 / Math.hypot(26, 20);
    const sunShadowRotY = Math.atan2(-sunShadowDirZ, sunShadowDirX);
    const puddleRng = createRng(this.seed ^ (this.zoneIndex * 4099 + 131));

    for (const r of rooms) {
      // Zone 3 海关货仓：为每个房间加装高大工业库房侧墙、工字钢柱与北侧顶梁工矿灯
      if (zone.id === 'customs') {
        this.worldGroup.add(buildWarehouseRoofTrusses(r, toWorldX, toWorldZ, this.textures));
      }

      // 每间战区入口地面喷漆泊位标线 + 金属排水铁栅（增强工业细节）
      const stencil = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 2.8), stencilMat);
      stencil.rotation.x = -Math.PI / 2;
      stencil.position.set(r.worldCx, 0.012, r.worldCz + (r.isSpawnRoom ? 0.2 : 1.4));
      this.worldGroup.add(stencil);

      const grateMat = new THREE.MeshBasicMaterial({ map: this.textures.grateTex, transparent: true, opacity: 0.68, depthWrite: false });
      const grate = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), grateMat);
      grate.rotation.x = -Math.PI / 2;
      grate.position.set(toWorldX(r.x0 + 2), 0.014, toWorldZ(r.y0 + r.h - 2));
      this.worldGroup.add(grate);

      // 有机雨后/海风潮湿薄水膜
      const puddleCount = r.w >= 13 ? 3 : 2;
      for (let pi = 0; pi < puddleCount; pi++) {
        const px = toWorldX(r.x0 + 2 + puddleRng() * Math.max(2, r.w - 4));
        const pz = toWorldZ(r.y0 + 2 + puddleRng() * Math.max(2, r.h - 4));
        const pScale = 2.4 + puddleRng() * 2.1;
        const puddle = new THREE.Mesh(new THREE.PlaneGeometry(pScale, pScale * (0.72 + puddleRng() * 0.45)), puddleMat);
        puddle.rotation.x = -Math.PI / 2;
        puddle.rotation.z = puddleRng() * Math.PI * 2;
        puddle.position.set(px, 0.015, pz);
        puddle.receiveShadow = !this.isSoftwareGL;
        this.worldGroup.add(puddle);
      }

      for (const c of r.containers) {
        const cw = c.wTiles * TILE_SIZE - 0.10;
        const cd = c.hTiles * TILE_SIZE - 0.10;
        const kind = c.kind || 'container';

        const registerTallOccluder = (obj, topY) => {
          const mats = [];
          obj.traverse(ch => {
            if (!ch.isMesh || !ch.material) return;
            const list = Array.isArray(ch.material) ? ch.material : [ch.material];
            for (const m of list) {
              if (!mats.includes(m)) mats.push(m);
            }
          });
          if (mats.length > 0) {
            this.tallOccluders.push({
              cx: c.worldX,
              cz: c.worldZ,
              hx: cw * 0.5 + 0.32,
              hz: cd * 0.5 + 0.32,
              topY,
              mats,
              opacity: 1.0,
            });
          }
        };

        if (kind === 'crate_cluster') {
          const obj = buildWoodenCrateObstacle(cw, cd, this.assets, this.textures);
          obj.position.set(c.worldX, 0, c.worldZ);
          this.worldGroup.add(obj);
        } else if (kind === 'sandbag') {
          const obj = buildSandbagWall(cw, cd, this.assets);
          obj.position.set(c.worldX, 0, c.worldZ);
          this.worldGroup.add(obj);
        } else if (kind === 'warehouse_rack') {
          const obj = buildWarehouseRackObstacle(cw, cd, this.assets, this.textures);
          obj.position.set(c.worldX, 0, c.worldZ);
          this.worldGroup.add(obj);
          registerTallOccluder(obj, 3.3);
        } else if (kind === 'fuel_tank') {
          const obj = buildFuelTankObstacle(cw, cd, this.assets, this.textures);
          obj.position.set(c.worldX, 0, c.worldZ);
          this.worldGroup.add(obj);
          registerTallOccluder(obj, 3.0);
        } else if (kind === 'forklift') {
          const obj = buildHarborForklift(this.textures);
          obj.scale.setScalar(0.84);
          obj.position.set(c.worldX, 0, c.worldZ);
          obj.rotation.y = cw >= cd ? Math.PI * 0.5 : 0;
          this.worldGroup.add(obj);
        } else {
          // 写实瓦楞海运集装箱（含双层叠箱地标，接入镜头遮挡平滑半透明）
          const cMat = new THREE.MeshStandardMaterial({
            color: c.color,
            map: this.textures.containerTex,
            bumpMap: this.textures.containerBump,
            bumpScale: 0.065,
            roughness: 0.76,
            metalness: 0.24,
          });
          const box = createRoundedBox({ width: cw, height: 2.3, depth: cd, radius: 0.04, material: cMat });
          box.position.set(c.worldX, 1.15, c.worldZ);
          box.castShadow = !this.isSoftwareGL;
          box.receiveShadow = !this.isSoftwareGL;
          this.worldGroup.add(box);
          const occMats = [cMat];

          if (kind === 'container_double') {
            const topColor = zone.containerPalette[(r.containers.indexOf(c) + 1) % zone.containerPalette.length];
            const topMat = new THREE.MeshStandardMaterial({
              color: topColor,
              map: this.textures.containerTex,
              bumpMap: this.textures.containerBump,
              bumpScale: 0.065,
              roughness: 0.78,
              metalness: 0.22,
            });
            const topBox = createRoundedBox({ width: cw * 0.96, height: 2.15, depth: cd * 0.94, radius: 0.04, material: topMat });
            topBox.position.set(c.worldX + 0.06, 3.38, c.worldZ - 0.04);
            topBox.rotation.y = 0.03;
            topBox.castShadow = !this.isSoftwareGL;
            topBox.receiveShadow = !this.isSoftwareGL;
            this.worldGroup.add(topBox);
            occMats.push(topMat);
          }
          this.tallOccluders.push({
            cx: c.worldX,
            cz: c.worldZ,
            hx: cw * 0.5 + 0.32,
            hz: cd * 0.5 + 0.32,
            topY: kind === 'container_double' ? 4.5 : 2.35,
            mats: occMats,
            opacity: 1.0,
          });
        }

        if (this.isSoftwareGL && kind !== 'sandbag') {
          const aoSh = new THREE.Mesh(new THREE.PlaneGeometry(cw + 0.45, cd + 0.45), containerShadowMat);
          aoSh.rotation.x = -Math.PI / 2;
          aoSh.position.set(c.worldX - 0.14, 0.018, c.worldZ + 0.10);
          const castLen = kind === 'container_double' ? 5.6 : 4.0;
          const castW = Math.max(cw, cd) * 0.92;
          const sunSh = new THREE.Mesh(new THREE.PlaneGeometry(castLen, castW), projectedSunMat);
          sunSh.rotation.x = -Math.PI / 2;
          sunSh.rotation.z = sunShadowRotY;
          sunSh.position.set(
            c.worldX + sunShadowDirX * (castLen * 0.42),
            0.016,
            c.worldZ + sunShadowDirZ * (castLen * 0.42)
          );
          this.worldGroup.add(aoSh, sunSh);
        }
      }

      // 每间战区角落放置 1~2 盏工业钠灯/工矿灯柱，登记动态 PointLight 挂点
      const lamp1 = buildHarborLampPost(toWorldX(r.x0 + 1), toWorldZ(r.y0 + 1), this.textures.lampPoolTex, this.textures.lampConeTex, 0.35, biomeCfg.lamp);
      this.worldGroup.add(lamp1.root);
      this.lampLightsPos.push(lamp1.lightPos);
      if (r.w >= 12) {
        const lamp2 = buildHarborLampPost(toWorldX(r.x0 + r.w - 2), toWorldZ(r.y0 + r.h - 2), this.textures.lampPoolTex, this.textures.lampConeTex, Math.PI + 0.35, biomeCfg.lamp);
        this.worldGroup.add(lamp2.root);
        this.lampLightsPos.push(lamp2.lightPos);
      }

      if (spawnDynamic) {
        for (const b of r.barrels) {
          const mesh = buildFuelBarrel(this.assets);
          mesh.position.set(b.worldX, 0, b.worldZ);
          this.dynamicGroup.add(mesh);
          this.barrels.push({
            x: b.worldX,
            z: b.worldZ,
            hp: 40,
            alive: true,
            radius: 0.48,
            mesh,
            roomIndex: r.index,
          });
        }

        for (const l of r.lootboxes) {
          const { root, lid, beaconMat } = buildLootboxMesh(this.assets);
          root.position.set(l.worldX, 0, l.worldZ);
          this.dynamicGroup.add(root);
          this.lootboxes.push({
            x: l.worldX,
            z: l.worldZ,
            opened: false,
            mesh: root,
            lid,
            beaconMat,
            roomIndex: r.index,
          });
        }

        for (const d of (r.destructibles || [])) {
          const mesh = buildDestructibleCrate(this.assets, this.textures);
          mesh.position.set(d.worldX, 0, d.worldZ);
          this.dynamicGroup.add(mesh);
          this.destructibles.push({
            x: d.worldX,
            z: d.worldZ,
            hp: 35,
            alive: true,
            radius: 0.45,
            mesh,
            roomIndex: r.index,
          });
        }
      }
    }

    // 5. 房间激光安全闸门
    for (const g of gates) {
      const group = new THREE.Group();
      const postMat = new THREE.MeshStandardMaterial({ color: 0x323b46, roughness: 0.40, metalness: 0.76 });
      const beamMat = new THREE.MeshBasicMaterial({
        color: g.isBossGate ? new THREE.Color(2.4, 0.34, 0.36) : new THREE.Color(2.1, 1.25, 0.32),
        transparent: true,
        opacity: 0.76,
        toneMapped: false,
      });
      const halfSpan = (g.widthTiles * TILE_SIZE) * 0.5;
      const pL = createRoundedBox({ width: 0.46, height: 2.4, depth: 0.46, radius: 0.04, material: postMat });
      pL.position.set(-halfSpan, 1.2, 0);
      const pR = createRoundedBox({ width: 0.46, height: 2.4, depth: 0.46, radius: 0.04, material: postMat });
      pR.position.set(halfSpan, 1.2, 0);
      const barrier = new THREE.Mesh(new THREE.BoxGeometry(g.widthTiles * TILE_SIZE, 1.55, 0.18), beamMat);
      barrier.position.set(0, 0.9, 0);
      barrier.visible = false;
      group.add(pL, pR, barrier);
      group.position.set(g.worldX, 0, g.worldZ);
      this.worldGroup.add(group);
      this.gateMeshes.push({ gate: g, group, barrier, beamMat });
    }

    // 6. 海港撤离码头闸口（旋转信标灯 + 发光引导箭标）
    if (exitPortal) {
      this.exitMesh = buildExitGate(exitPortal.worldX, exitPortal.worldZ);
      this.worldGroup.add(this.exitMesh.group);
    }

    // 6B. M2 战术事件房设施（走私黑市摊位 / 海难救援信标）
    if (spawnDynamic) {
      for (const r of rooms) {
        if (!r.isEventRoom) continue;
        const padMat = new THREE.MeshBasicMaterial({
          color: r.eventType === 'market' ? 0xf2a922 : 0x38bdf8,
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const pad = new THREE.Mesh(new THREE.PlaneGeometry((r.w - 2) * TILE_SIZE, (r.h - 2) * TILE_SIZE), padMat);
        pad.rotation.x = -Math.PI / 2;
        pad.position.set(r.worldCx, 0.016, r.worldCz);
        this.worldGroup.add(pad);

        if (r.eventType === 'market' && r.marketStalls?.length) {
          for (const st of r.marketStalls) {
            const vis = buildMarketStall(st.kind, st.weaponId, this.assets);
            vis.root.position.set(st.worldX, 0, st.worldZ);
            this.dynamicGroup.add(vis.root);
            this.marketStalls.push({ ...st, roomIndex: r.index, vis });
          }
        }
        if (r.eventType === 'rescue' && r.rescueEvent) {
          const re = r.rescueEvent;
          const vis = buildRescueBeacon();
          vis.root.position.set(re.worldX, 0, re.worldZ);
          this.dynamicGroup.add(vis.root);
          this.rescueBeacons.push({ ...re, roomIndex: r.index, vis });
        }
      }
    }

    // 7. 远景龙门吊、巨型锚泊货轮、炼油塔群、摇晃航标浮标与高空盘旋海鸥
    this.worldGroup.add(buildGantryCrane(toWorldX(Math.max(2, bounds.minTx - 3)), rooms[0].worldCz - 4, 0.14));
    this.worldGroup.add(buildGantryCrane(toWorldX(Math.min(width - 3, bounds.maxTx + 3)), rooms[rooms.length - 1].worldCz, Math.PI - 0.14));
    if (zone.id !== 'customs') {
      const shipX = toWorldX(bounds.maxTx) + 14.5;
      const shipZ = (rooms[0].worldCz + rooms[rooms.length - 1].worldCz) * 0.5;
      this.worldGroup.add(buildCargoShip(shipX, shipZ, 0.04, this.textures));

      const refX = toWorldX(bounds.minTx) - 14.0;
      const refZ = rooms[Math.min(1, rooms.length - 1)].worldCz - 4;
      const refinery = buildRefineryTowerCluster(refX, refZ, this.textures);
      this.worldGroup.add(refinery.root);
      this.refineries.push(refinery);

      const buoyCoords = [
        [toWorldX(bounds.minTx) - 6.5, rooms[0].worldCz + 3],
        [toWorldX(bounds.maxTx) + 6.5, rooms[rooms.length - 1].worldCz - 3],
      ];
      for (const [bx, bz] of buoyCoords) {
        const b = buildHarborBuoy(bx, bz);
        this.worldGroup.add(b.root);
        this.buoys.push(b);
      }

      this.gulls = buildHarborSeagulls(rooms[0].worldCx, rooms[0].worldCz - 6);
      this.worldGroup.add(this.gulls.root);
    }
  }

  startNewRun() {
    document.activeElement?.blur?.();
    this.audio.unlock();
    this.audio.playUiClick();
    this.pendingUpgradeOffers = 0;
    this.slowMoTimer = 0;
    this.slowMoScale = 1.0;
    this.pendingVictoryTimer = 0;
    this.pendingDefeatTimer = 0;
    this.pendingDefeatInfo = null;
    this.bossDeathFxTimer = 0;
    this.zoneTransitioning = false;
    this.earlyCrateOfferUsed = false;
    this.onboardDismissed = false;
    this.damageArcs = [];
    this.multiKillCount = 0;
    this.multiKillTimer = 0;

    // 捕获标题页镜头起点，用于 0.85s 平滑拉升至实战俯视镜头
    const fromTitle = this.phase === 'title';
    if (fromTitle) {
      this.introStartPos.copy(this.camera.position);
      this.introStartLook.set(this.player.x - 0.6, 1.15, this.player.z - 0.8);
      this.introBlend = 0.85;
    } else {
      this.introBlend = 0;
    }

    const seedEl = document.getElementById('seed-input');
    const parsedSeed = parseInt(seedEl?.value || '48291', 10);
    this.seed = Number.isFinite(parsedSeed) && parsedSeed > 0 ? parsedSeed : 48291;
    this.combatRng = createRng(this.seed ^ 0x51a7b3);

    this.elapsedSec = 0;
    this.zoneIndex = 0;
    this.result = null;
    this.ownedUpgrades.clear();
    this.completedLines.clear();
    this.pendingBonusMode = false;
    this.runStats = {
      kills: 0,
      shotsFired: 0,
      shotsHit: 0,
      crits: 0,
      totalDamage: 0,
      roomsCleared: 0,
      barrelKills: 0,
      killer: '',
      killerWeapon: '',
    };

    const deck = [...BASE_UPGRADES];
    const bRng = createRng(this.seed ^ 0x9931);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(bRng() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    this.bingoBoard = deck.map((u, idx) => ({
      ...u,
      row: Math.floor(idx / 4),
      col: idx % 4,
      owned: false,
      inBingoLine: false,
    }));

    this.resetPlayerState();
    this.hpLagDisplay = 100;
    this.loadZone(0, true);
    this.bus?.emit('run:start', { seed: this.seed, difficulty: this.difficultyId, starter: this.starterId });

    document.getElementById('card').classList.add('hidden');
    document.getElementById('seed-popover')?.classList.add('hidden');
    document.getElementById('end-modal').classList.add('hidden');
    document.getElementById('pause-modal').classList.add('hidden');
    document.getElementById('upgrade-modal').classList.add('hidden');
    document.getElementById('lowhp-vignette')?.classList.remove('active');
    document.getElementById('hud-root').classList.remove('hidden');
    document.getElementById('onboard-hint')?.classList.remove('hidden');
    document.body.classList.add('playing-cursor');
  }

  retryCurrentZoneEasy() {
    if (this.difficultyId !== 'easy') return;
    this.audio.unlock();
    this.audio.playUiClick();
    // 回滚至进入该战区前的计时与统计快照
    if (this.zoneStartSnapshot) {
      this.elapsedSec = this.zoneStartSnapshot.elapsedSec;
      this.runStats.kills = this.zoneStartSnapshot.kills;
      this.runStats.roomsCleared = this.zoneStartSnapshot.roomsCleared;
      this.runStats.shotsFired = this.zoneStartSnapshot.shotsFired;
      this.runStats.shotsHit = this.zoneStartSnapshot.shotsHit;
      this.runStats.crits = this.zoneStartSnapshot.crits;
      this.runStats.totalDamage = this.zoneStartSnapshot.totalDamage;
    }
    this.player.hp = this.player.maxHp;
    this.hpLagDisplay = 100;
    this.player.armor = this.ownedUpgrades.has('Vest') ? 65 : 0;
    this.player.action = 'FREE';
    this.player.deathProgress = 0;
    this.pendingDefeatTimer = 0;
    this.slowMoTimer = 0;
    this.slowMoScale = 1.0;
    this.result = null;
    document.getElementById('lowhp-vignette')?.classList.remove('active');
    document.getElementById('pause-modal')?.classList.add('hidden');
    document.getElementById('upgrade-modal')?.classList.add('hidden');
    document.getElementById('end-modal').classList.add('hidden');
    document.getElementById('hud-root').classList.remove('hidden');
    document.body.classList.add('playing-cursor');
    this.loadZone(this.zoneIndex, false);
  }

  transitionToZone(nextIdx) {
    if (this.zoneTransitioning || nextIdx >= ZONES.length) return;
    this.zoneTransitioning = true;
    this.audio.playZoneTransition();
    const nextZone = ZONES[nextIdx] || ZONES[0];
    const curtain = document.getElementById('zone-curtain');
    const subEl = document.getElementById('curtain-sub');
    const titleEl = document.getElementById('curtain-title');
    if (curtain && subEl && titleEl) {
      subEl.textContent = nextZone.sub;
      titleEl.textContent = nextZone.name;
      curtain.classList.remove('hidden');
      requestAnimationFrame(() => curtain.classList.add('show'));
      setTimeout(() => {
        this.loadZone(nextIdx, false);
        curtain.classList.remove('show');
        setTimeout(() => {
          curtain.classList.add('hidden');
          this.zoneTransitioning = false;
        }, 280);
      }, 320);
    } else {
      this.loadZone(nextIdx, false);
      this.zoneTransitioning = false;
    }
  }

  loadZone(zoneIdx, withChopper = false) {
    this.zoneIndex = zoneIdx;
    this.zoneStartSnapshot = {
      elapsedSec: this.elapsedSec,
      kills: this.runStats.kills,
      roomsCleared: this.runStats.roomsCleared,
      shotsFired: this.runStats.shotsFired,
      shotsHit: this.runStats.shotsHit,
      crits: this.runStats.crits,
      totalDamage: this.runStats.totalDamage,
    };
    this.clearWorld();
    this.layout = generateZoneLayout(zoneIdx, this.seed);
    this.renderZoneGeometry(this.layout);
    this.activeRoomIndex = 0;
    if (this.layout.rooms[0]) this.layout.rooms[0].explored = true;

    if (this.ownedUpgrades.has('Vest')) {
      this.player.armor = Math.max(this.player.armor, 65);
    }

    this.player.x = this.layout.spawn.worldX;
    this.player.z = this.layout.spawn.worldZ;
    this.player.y = 0;
    this.player.vx = 0;
    this.player.vz = 0;
    this.player.yaw = Math.PI;
    this.audio.setBossMode(Boolean(this.layout.zone.isBossZone));
    this.audio.setCombatActive(false);

    for (const r of this.layout.rooms) {
      for (const eSpec of r.enemies) {
        this.spawnEnemy(eSpec.type, eSpec.worldX, eSpec.worldZ, r.index, eSpec.waypoints);
      }
    }

    this.phase = 'playing';
    this.player.action = 'FREE';

    this.camTarget.set(this.player.x, 0, this.player.z - 1.2);
    this.camPos.set(this.player.x, 16.4, this.player.z + 11.4);
    if (this.introBlend <= 0) {
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camTarget);
    }

    if (withChopper) {
      this.chopperFlyTimer = 2.4;
      this.chopper = buildAssaultChopper();
      this.chopper.rope.visible = false;
      this.chopper.root.position.set(this.player.x - 6.0, 11.8, this.player.z - 8.5);
      this.chopper.root.rotation.y = 0.55;
      this.dynamicGroup.add(this.chopper.root);
      this.vfx.play('smoke', { position: [this.player.x, 0.25, this.player.z], count: 16 });
    }
    this.showBanner(this.layout.zone.name, this.layout.zone.sub, 1.5);

    this.updateHUD();
    this.drawMinimap();
  }

  spawnEnemy(typeId, x, z, roomIndex, waypoints = null) {
    const cfg = ENEMY_TYPES[typeId] || ENEMY_TYPES.sailor;
    const vis = buildEnemyActor(typeId, this.assets, this.textures);
    vis.root.position.set(x, 0, z);
    this.dynamicGroup.add(vis.root);

    const enemy = {
      id: `e-${this.tick}-${this.enemies.length}-${Math.floor(this.combatRng() * 9999)}`,
      type: typeId,
      cfg,
      roomIndex,
      x,
      z,
      vx: 0,
      vz: 0,
      yaw: 0,
      hp: cfg.hp,
      hpLag: cfg.hp,
      maxHp: cfg.hp,
      armor: cfg.armor || 0,
      maxArmor: cfg.armor || 0,
      alive: true,
      aiState: 0,
      aggro: 0,
      alertDelay: 0,
      alertShowTimer: 0,
      windupTimer: 0,
      pendingAttackKind: null,
      repathTimer: this.combatRng() * 0.35,
      tacticalTimer: this.combatRng() * 0.5,
      path: [],
      tacticalTarget: null,
      armingTimer: 0,
      killDirX: 0,
      killDirZ: 1,
      lastSeenX: x,
      lastSeenZ: z,
      hasLastSeen: false,
      waypoints: waypoints && waypoints.length ? waypoints : [{ x, z }],
      wpIndex: 0,
      wpWait: 0.4,
      fireCd: 0.55 + this.combatRng() * 0.65,
      burstLeft: 0,
      strafeDir: this.combatRng() < 0.5 ? 1 : -1,
      strafeTimer: 1.5,
      sniperPhase: 'IDLE',
      sniperTimer: 0,
      sniperDirX: 0,
      sniperDirZ: 1,
      sniperLaserMesh: null,
      sniperDotMesh: null,
      bossPhase: 1,
      bossAttackTimer: 1.7,
      bossAttackIdx: 0,
      bossPendingPattern: -1,
      bossWindupTimer: 0,
      bossSummoned: false,
      bossDashTimer: 0,
      bossDashVx: 0,
      bossDashVz: 0,
      stunTimer: 0,
      slowTimer: 0,
      burnTimer: 0,
      burnTick: 0,
      hitFlash: 0,
      walkCycle: this.combatRng() * 6,
      vis,
    };
    this.enemies.push(enemy);
    return enemy;
  }

  spawnParachuteDrop(typeId, x, z, roomIndex) {
    const canopy = buildParachuteCanopy();
    canopy.position.set(x, 14.0, z);
    const previewVis = buildEnemyActor(typeId, this.assets, this.textures);
    previewVis.root.position.set(0, 0, 0);
    canopy.add(previewVis.root);

    const shadowRing = new THREE.Mesh(
      new THREE.PlaneGeometry(2.1, 2.1),
      new THREE.MeshBasicMaterial({ map: this.textures.warningRingTex, transparent: true, opacity: 0.65, depthWrite: false })
    );
    shadowRing.rotation.x = -Math.PI / 2;
    shadowRing.position.set(x, 0.06, z);

    this.dynamicGroup.add(canopy, shadowRing);
    previewVis.updateAnim?.(0.016, { speed: 1.2, walkCycle: 0, action: 'FREE' });
    this.parachutes.push({
      typeId,
      x,
      z,
      roomIndex,
      elapsed: 0,
      duration: 1.8,
      swayPhase: this.combatRng() * Math.PI * 2,
      canopy,
      previewVis,
      shadowRing,
    });
  }

  updateParachutes(dt) {
    for (let i = this.parachutes.length - 1; i >= 0; i--) {
      const pc = this.parachutes[i];
      pc.elapsed += dt;
      const t = clamp(pc.elapsed / pc.duration, 0, 1);
      const y = 14.0 * Math.pow(1 - t, 1.35);
      const sway = Math.sin(pc.elapsed * 5.2 + pc.swayPhase) * (1 - t) * 0.45;
      pc.canopy.position.set(pc.x + sway, y, pc.z);
      pc.canopy.rotation.z = sway * 0.4;
      pc.previewVis?.updateAnim?.(dt, { speed: 1.5, walkCycle: pc.elapsed * 3.4, action: 'FREE' });
      pc.shadowRing.scale.setScalar(0.55 + t * 0.55);
      if (t >= 1) {
        this.dynamicGroup.remove(pc.canopy, pc.shadowRing);
        this.parachutes.splice(i, 1);
        this.vfx.play('smoke', { position: [pc.x, 0.25, pc.z], count: 12 });
        const spawned = this.spawnEnemy(pc.typeId, pc.x, pc.z, pc.roomIndex);
        spawned.aiState = 2;
        spawned.aggro = 1.0;
        spawned.alertDelay = 0.35;
        spawned.alertShowTimer = 0.85;
        spawned.lastSeenX = this.player.x;
        spawned.lastSeenZ = this.player.z;
        spawned.hasLastSeen = true;
      }
    }
  }

  spawnDamageNumber(x, y, z, text, kind = 'normal') {
    if (this.damageNumbers.length > 26) this.damageNumbers.shift();
    this.damageNumbers.push({
      x: x + (this.combatRng() - 0.5) * 0.35,
      y,
      z: z + (this.combatRng() - 0.5) * 0.35,
      vy: kind === 'crit' ? 2.1 : 1.6,
      text: String(text),
      kind,
      life: kind === 'crit' ? 0.82 : 0.65,
      maxLife: kind === 'crit' ? 0.82 : 0.65,
    });
  }

  spawnScorchDecal(x, z, radius) {
    if (this.scorchDecals.length >= 24) {
      const old = this.scorchDecals.shift();
      this.dynamicGroup.remove(old);
    }
    const size = Math.min(5.2, radius * 1.45);
    const decal = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({
        map: this.textures.scorchTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    decal.rotation.x = -Math.PI / 2;
    decal.rotation.z = this.combatRng() * Math.PI * 2;
    decal.position.set(x, 0.022, z);
    this.dynamicGroup.add(decal);
    this.scorchDecals.push(decal);
  }

  showBanner(main, sub, dur = 1.8) {
    document.getElementById('banner-main').textContent = main;
    document.getElementById('banner-sub').textContent = sub;
    document.getElementById('banner').classList.remove('hidden');
    this.bannerTimer = dur;
  }

  worldToTileX(wx) { return Math.round((wx + this.layout.originX) / TILE_SIZE); }
  worldToTileY(wz) { return Math.round((wz + this.layout.originZ) / TILE_SIZE); }

  isBlockedTile(tx, ty) {
    if (!this.layout) return true;
    const { width, height, grid, gates } = this.layout;
    if (tx < 0 || ty < 0 || tx >= width || ty >= height) return true;
    const v = grid[ty][tx];
    if (v === 0 || v === 2 || v === 4) return true;
    if (v === 3) {
      for (const g of gates) {
        if (g.locked && Math.abs(tx - g.tx) <= 1 && ty === g.ty) return true;
      }
    }
    return false;
  }

  resolveCircleMove(x, z, dx, dz, radius) {
    const ox = this.layout.originX;
    const oz = this.layout.originZ;
    const tryPos = (nx, nz) => {
      const minX = Math.floor((nx + ox - radius + TILE_SIZE * 0.5) / TILE_SIZE);
      const maxX = Math.floor((nx + ox + radius + TILE_SIZE * 0.5) / TILE_SIZE);
      const minY = Math.floor((nz + oz - radius + TILE_SIZE * 0.5) / TILE_SIZE);
      const maxY = Math.floor((nz + oz + radius + TILE_SIZE * 0.5) / TILE_SIZE);
      for (let ty = minY; ty <= maxY; ty++) {
        for (let tx = minX; tx <= maxX; tx++) {
          if (this.isBlockedTile(tx, ty)) return false;
        }
      }
      return true;
    };

    let rx = x, rz = z;
    if (tryPos(x + dx, z + dz)) { rx = x + dx; rz = z + dz; }
    else {
      let movedAxis = false;
      if (tryPos(x + dx, z)) { rx = x + dx; movedAxis = true; }
      if (tryPos(rx, z + dz)) { rz = z + dz; movedAxis = true; }
      // 轻柔贴角滑出（彻底修复 U 形门廊与沙袋边角斜向走位卡顿）
      if (Math.hypot(dx, dz) > 0.001 && (!movedAxis || Math.hypot(rx - x, rz - z) < Math.hypot(dx, dz) * 0.45)) {
        const nudge = Math.min(0.30, Math.hypot(dx, dz) * 1.35);
        if (Math.abs(dz) >= Math.abs(dx)) {
          if (tryPos(x + nudge, z + dz)) { rx = x + nudge; rz = z + dz; }
          else if (tryPos(x - nudge, z + dz)) { rx = x - nudge; rz = z + dz; }
        } else {
          if (tryPos(x + dx, z + nudge)) { rx = x + dx; rz = z + nudge; }
          else if (tryPos(x + dx, z - nudge)) { rx = x + dx; rz = z - nudge; }
        }
      }
    }
    return { x: rx, z: rz };
  }

  hasLineOfSight(x0, z0, x1, z1) {
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(2, Math.ceil(dist / 0.7));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const sx = x0 + (x1 - x0) * t;
      const sz = z0 + (z1 - z0) * t;
      if (this.isBlockedTile(this.worldToTileX(sx), this.worldToTileY(sz))) return false;
      // 战术烟雾弹浓烟区彻底阻断敌方视线与狙击锁定
      if (this.smokeClouds?.length) {
        for (const sc of this.smokeClouds) {
          if (sc.life > 0.25 && Math.hypot(sx - sc.x, sz - sc.z) <= sc.radius * 0.92) return false;
        }
      }
    }
    return true;
  }

  // 射线探测前方最近实心掩体/墙壁距离（用于激光狙击瞄准线贴墙截断，绝不穿墙）
  raycastWallDistance(x0, z0, dirX, dirZ, maxDist = 24) {
    const step = 0.32;
    for (let d = 0.6; d <= maxDist; d += step) {
      const sx = x0 + dirX * d;
      const sz = z0 + dirZ * d;
      if (this.isBlockedTile(this.worldToTileX(sx), this.worldToTileY(sz))) return d;
    }
    return maxDist;
  }

  getRoomAt(x, z) {
    if (!this.layout) return -1;
    const tx = this.worldToTileX(x);
    const ty = this.worldToTileY(z);
    if (ty < 0 || ty >= this.layout.height || tx < 0 || tx >= this.layout.width) return -1;
    return this.layout.roomOwner[ty][tx];
  }

  alertEnemiesByNoise(ox, oz, range) {
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const room = this.layout?.rooms[e.roomIndex];
      if (!room || room.state === 'UNVISITED' || room.state === 'CLEARED') continue;
      if (Math.hypot(e.x - ox, e.z - oz) <= range) {
        e.lastSeenX = ox; e.lastSeenZ = oz; e.hasLastSeen = true;
        e.aggro = Math.min(1, e.aggro + 0.55);
        if (e.aiState < 2) e.aiState = 2;
      }
    }
  }

  // 从房间外攻击未进入房间的敌人时，整间房的敌人立即警觉并点亮迷雾与残敌计数（杜绝挨打时 HUD 显示残敌 0）
  alertRoom(roomIdx) {
    const room = this.layout?.rooms[roomIdx];
    if (!room || room.state === 'CLEARED') return;
    if (!room.explored) {
      room.explored = true;
      this.drawMinimap();
      this.updateHUD();
    }
    for (const e of this.enemies) {
      if (!e.alive || e.roomIndex !== roomIdx) continue;
      e.lastSeenX = this.player.x; e.lastSeenZ = this.player.z; e.hasLastSeen = true;
      e.aggro = 1.0;
      if (e.aiState < 2) e.aiState = 2;
    }
  }

  tryFirePlayer() {
    if (this.phase !== 'playing' || this.player.action === 'DEAD') return;
    if (this.player.action === 'ROLLING') {
      // 翻滚收招最后 0.07s 允许提前开火取消后摇，手感干脆利落
      if (this.player.rollTimer > 0.07) return;
      this.player.action = 'FREE';
      this.player.rollTimer = 0;
    }
    const slot = this.currentSlotObj();
    if (!slot) return;
    if (slot.id === 'MELEE') { this.triggerMelee(false); return; }
    if (slot.id === 'GRENADE') { this.throwGrenade(false); return; }

    const cfg = WEAPONS[slot.id];
    if (!cfg || this.player.fireCooldown > 0 || this.player.reloading) return;

    if (slot.mag <= 0) {
      this.audio.playEmptyClick();
      this.player.fireCooldown = 0.25;
      this.startReload();
      return;
    }

    slot.mag--;
    this.runStats.shotsFired++;
    this.player.fireCooldown = cfg.fireRate;
    this.player.muzzleTimer = 0.055;
    this.player.recoilKick = Math.min(1.0, (this.player.recoilKick || 0) + 0.36 * cfg.recoilMult);
    this.audio.playShot(cfg.soundProfile, false);
    if (cfg.mag >= 6 && slot.mag > 0 && slot.mag <= Math.min(3, Math.ceil(cfg.mag * 0.25))) {
      this.audio.playLowAmmoTick();
    }
    if (!cfg.isBoltArrow) this.audio.playShellClink();
    this.alertEnemiesByNoise(this.player.x, this.player.z, cfg.noiseRange);

    const inCoverBipod = Boolean(
      cfg.coverBipodBonus &&
      (this.player.action === 'COVER_HUG' || this.player.action === 'CORNER_READY' || this.player.action === 'CORNER_PEEK')
    );
    const impulse = RECOIL_IMPULSES_27[this.player.recoilIndex % RECOIL_IMPULSES_27.length];
    this.player.recoilIndex = (this.player.recoilIndex + 1) % RECOIL_IMPULSES_27.length;
    this.player.recoilHeat = Math.min(2.5, this.player.recoilHeat + 0.16 * cfg.recoilMult * (inCoverBipod ? 0.5 : 1.0) * this.tuningValues.recoilStrength);

    const spreadDeg =
      (cfg.baseSpread +
      (this.ownedUpgrades.has('RunAndGun') ? 0 : this.player.moveSpread) +
      Math.abs(impulse) * cfg.recoilToSpread * 0.22 * this.tuningValues.recoilStrength) * (inCoverBipod ? 0.42 : 1.0);

    const baseAngle = Math.atan2(Math.sin(this.player.yaw), Math.cos(this.player.yaw));
    const sx = this.player.x + Math.sin(baseAngle) * 1.05;
    const sz = this.player.z + Math.cos(baseAngle) * 1.05;

    const tacticalUsed = this.player.tacticalRollReady;
    const patienceSec = this.player.idleNoAttackSec;
    this.player.tacticalRollReady = false;
    this.player.idleNoAttackSec = 0;

    const shotDamage = inCoverBipod ? Math.round(cfg.damage * 1.15) : cfg.damage;
    for (let i = 0; i < cfg.pellets; i++) {
      let offsetDeg = (this.combatRng() * 2 - 1) * spreadDeg * 0.5 + impulse * 1.1;
      if (cfg.pellets > 1) {
        const fan = ((i / (cfg.pellets - 1)) - 0.5) * cfg.pelletSpreadDeg;
        offsetDeg += fan + (this.combatRng() * 2 - 1) * 2.2;
      }
      const ang = baseAngle + (offsetDeg * Math.PI) / 180;
      const spd = cfg.muzzleSpeed * (1 + (this.combatRng() * 2 - 1) * (cfg.muzzleSpeedMod || 0));
      this.spawnProjectile({
        owner: 'player',
        weaponId: cfg.id,
        x: sx,
        z: sz,
        vx: Math.sin(ang) * spd,
        vz: Math.cos(ang) * spd,
        damage: shotDamage,
        maxDist: cfg.maxRange,
        pierce: cfg.pierce || 0,
        explosiveRadius: cfg.explosiveRadius || 0,
        bypassesShield: Boolean(cfg.bypassesShield),
        color: cfg.tracerColor,
        tracerLength: cfg.tracerLength || 1.8,
        modelType: cfg.modelType,
        isBoltArrow: Boolean(cfg.isBoltArrow),
        isFullAuto: cfg.actionType === 'AUTO',
        continuousFireSec: this.player.continuousFireSec,
        tacticalRollReady: tacticalUsed,
        patienceIdleSec: patienceSec,
        originX: this.player.x,
        originZ: this.player.z,
      });
    }
    this.bus?.emit('weapon:fire', { weaponId: cfg.id, x: sx, z: sz, inCoverBipod });

    if (!cfg.isBoltArrow) this.spawnShellCasing(this.player.x, this.player.z, baseAngle);
    this.vfx.play('smoke', { position: [sx, 1.08, sz], count: cfg.category === 'Shotgun' ? 4 : 2 });
    this.triggerCombatFlash(sx, sz, cfg.category === 'Shotgun' || cfg.category === 'DMR_SR' ? 32 : 20, 0.075, 0xffc864, 14);

    const shake = cfg.shakeOnShot * this.tuningValues.screenShake;
    if (shake > 0.01) {
      this.triggerShake(shake * 0.55, shake * 2.6, baseAngle + Math.PI);
      if (shake >= 0.16 && this.postfx) this.postfx.triggerImpact(Math.min(0.45, shake * 1.4));
    }
    if (slot.mag === 0 && slot.reserve > 0) this.startReload();
  }

  startReload() {
    const slot = this.currentSlotObj();
    const cfg = this.currentWeaponCfg();
    if (!slot || !cfg || this.player.reloading) return;
    const cap = this.ownedUpgrades.has('ExtMagazine') ? cfg.extMag : cfg.mag;
    if (slot.mag >= cap || slot.reserve <= 0) return;

    let dur = cfg.reloadTime;
    if (this.ownedUpgrades.has('QuickdrawMag')) dur = Math.max(0.55, dur - 0.75);
    if (this.ownedUpgrades.has('TacticoolReloads')) dur *= 0.5;
    if ((this.player.adrenalineTimer || 0) > 0) dur /= ADRENALINE_SPEC.reloadSpeedMult;

    this.player.reloading = true;
    this.player.reloadElapsed = 0;
    this.player.reloadDuration = Math.max(0.45, dur);
    this.player.activeReloadTried = false;
    this.audio.playReloadStart();
  }

  tryActiveReloadHit() {
    if (!this.player.reloading || this.player.activeReloadTried) return false;
    const cfg = this.currentWeaponCfg();
    if (!cfg) return false;
    const progress = this.player.reloadElapsed / this.player.reloadDuration;
    this.player.activeReloadTried = true;
    if (progress >= cfg.activeReloadStart && progress <= cfg.activeReloadEnd) {
      this.finishReload(true);
      this.vfx.play('ring', { position: [this.player.x, 0.55, this.player.z], count: 1 });
      this.vfx.play('block', { position: [this.player.x, 1.15, this.player.z], count: 12 });
      this.spawnDamageNumber(this.player.x, 2.15, this.player.z, '完美换弹!', 'crit');
      return true;
    }
    return false;
  }

  finishReload(instant = false) {
    const slot = this.currentSlotObj();
    const cfg = this.currentWeaponCfg();
    this.player.reloading = false;
    if (!slot || !cfg) return;
    const cap = this.ownedUpgrades.has('ExtMagazine') ? cfg.extMag : cfg.mag;
    const take = Math.min(cap - slot.mag, slot.reserve);
    slot.mag += take;
    slot.reserve -= take;
    this.audio.playReloadDone(instant);
  }

  triggerRoll() {
    if (this.phase !== 'playing' || this.player.action === 'ROLLING' || this.player.action === 'DEAD') return;
    if (this.player.rollCooldown > 0) { this.rollBuffer = 0.12; return; }

    let mx = 0, mz = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) mz -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) mz += 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) mx -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) mx += 1;
    const len = Math.hypot(mx, mz);
    if (len > 0.01) {
      this.player.rollDirX = mx / len;
      this.player.rollDirZ = mz / len;
    } else {
      this.player.rollDirX = Math.sin(this.player.yaw);
      this.player.rollDirZ = Math.cos(this.player.yaw);
    }

    this.player.action = 'ROLLING';
    this.player.rollYaw = Math.atan2(this.player.rollDirX, this.player.rollDirZ);
    this.player.rollLandedDust = false;
    this.player.rollTimer = this.player.rollDuration;
    const baseCd = this.tuningValues.rollCooldown;
    this.player.rollCooldown = this.ownedUpgrades.has('ShoulderPads') ? baseCd * 0.5 : baseCd;
    this.player.tacticalRollReady = true;
    this.audio.playRoll();
    this.vfx.play('smoke', { position: [this.player.x, 0.18, this.player.z], count: 10 });
  }

  triggerMelee(isLunge = false) {
    if (this.phase !== 'playing' || this.player.action === 'ROLLING' || this.player.action === 'DEAD') return;
    if (this.player.meleeCooldown > 0) { this.meleeBuffer = 0.12; return; }
    this.player.meleeTimer = isLunge ? MELEE_SPEC.lungeDuration : MELEE_SPEC.swingDuration;
    this.player.meleeCooldown = isLunge ? MELEE_SPEC.lungeCooldown : MELEE_SPEC.swingCooldown;
    this.player.meleeSwingSign *= -1;
    this.audio.playMelee(isLunge);

    const dirX = Math.sin(this.player.yaw);
    const dirZ = Math.cos(this.player.yaw);
    if (isLunge) {
      const moved = this.resolveCircleMove(this.player.x, this.player.z, dirX * 1.9, dirZ * 1.9, this.player.radius);
      this.player.x = moved.x; this.player.z = moved.z;
    }

    const range = isLunge ? MELEE_SPEC.lungeRange : MELEE_SPEC.swingRange;
    const baseDmg = isLunge ? MELEE_SPEC.lungeDamage : MELEE_SPEC.swingDamage;
    const tacticalUsed = this.player.tacticalRollReady;
    const patienceSec = this.player.idleNoAttackSec;
    this.player.tacticalRollReady = false;
    this.player.idleNoAttackSec = 0;

    let hitAny = false;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.x - this.player.x;
      const dz = e.z - this.player.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range + e.cfg.radius) continue;
      const dot = (dx * dirX + dz * dirZ) / Math.max(0.001, dist);
      if (dot < 0.15 && dist > 1.2) continue;

      const { damage, isCrit } = computePlayerDamage({
        baseDamage: baseDmg,
        distance: dist,
        isFirearm: false,
        isFullAuto: false,
        continuousFireSec: 0,
        targetFullHp: e.hp >= e.maxHp && e.armor >= e.maxArmor,
        targetDebuffed: e.stunTimer > 0 || e.slowTimer > 0 || e.burnTimer > 0,
        playerHpRatio: this.player.hp / this.player.maxHp,
        tacticalRollReady: tacticalUsed,
        patienceIdleSec: patienceSec,
        upgrades: this.ownedUpgrades,
        rng: this.combatRng,
      });

      this.damageEnemy(e, damage, isCrit, true, dirX, dirZ, true);
      if (this.ownedUpgrades.has('HardHitter')) {
        e.stunTimer = Math.max(e.stunTimer, 1.4);
        e.slowTimer = Math.max(e.slowTimer, 4.5);
      }
      if (!e.cfg.isBoss) {
        const px = e.x, pz = e.z;
        const kb = this.resolveCircleMove(e.x, e.z, dirX * 1.4, dirZ * 1.4, e.cfg.radius);
        e.x = kb.x; e.z = kb.z;
        if (Math.hypot(e.x - px, e.z - pz) < 0.7) e.stunTimer = Math.max(e.stunTimer, 0.9);
      }
      hitAny = true;
    }

    for (const b of this.barrels) {
      if (b.alive && Math.hypot(b.x - this.player.x, b.z - this.player.z) <= range + 0.6) {
        this.explodeBarrel(b);
        hitAny = true;
      }
    }
    for (const dc of this.destructibles) {
      if (dc.alive && Math.hypot(dc.x - this.player.x, dc.z - this.player.z) <= range + 0.65) {
        this.breakDestructible(dc);
        hitAny = true;
      }
    }

    this.vfx.play('slash', { position: [this.player.x + dirX * 1.3, 1.0, this.player.z + dirZ * 1.3], count: isLunge ? 16 : 10 });
    if (hitAny) {
      this.hitstopTimer = isLunge ? 0.045 : 0.028;
      this.triggerShake(isLunge ? 0.22 : 0.12, isLunge ? 2.2 : 0.9, this.player.yaw);
    }
  }

  throwGrenade(isLong = true, targetX = null, targetZ = null, gadgetOverride = null) {
    if (this.phase !== 'playing' || this.player.grenadeCount <= 0) return;
    this.player.grenadeCount--;
    this.player.grenadeRegenTimer = GRENADE_SPEC.regenTime;

    const gadgetId = gadgetOverride || this.player.activeGadget || 'frag';
    const gCfg = TACTICAL_GADGETS[gadgetId] || TACTICAL_GADGETS.frag;

    const tx = targetX !== null ? targetX : this.mouseWorld.x;
    const tz = targetZ !== null ? targetZ : this.mouseWorld.z;
    const dx = tx - this.player.x;
    const dz = tz - this.player.z;
    const dist = Math.hypot(dx, dz) || 1;
    const actualDist = clamp(dist, 2.2, isLong ? 14.0 : 6.8);

    this.spawnGrenade({
      owner: 'player',
      gadgetType: gCfg.id,
      gadgetColor: gCfg.color,
      startX: this.player.x,
      startZ: this.player.z,
      targetX: this.player.x + (dx / dist) * actualDist,
      targetZ: this.player.z + (dz / dist) * actualDist,
      flightTime: isLong ? gCfg.flightLong : gCfg.flightShort,
      damage: gCfg.damage,
      radius: gCfg.radius,
      spawnsFire: gCfg.id === 'molotov' || this.ownedUpgrades.has('Molotov'),
      appliesStun: gCfg.id === 'flash' || this.ownedUpgrades.has('StunGrenade'),
    });
    this.audio.playRoll();
    this.bus?.emit('gadget:use', { gadget: gCfg.id, x: this.player.x, z: this.player.z });
  }

  spawnGrenade(opts) {
    let mesh;
    if (opts.owner === 'player') {
      const col = opts.gadgetColor ?? 0x4b7a57;
      mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.13, 0.30, 8),
        new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.32,
          roughness: 0.45,
          metalness: 0.48,
        })
      );
    } else {
      // 敌方/Boss 迫击炮与破片榴弹：修长黄铜弹体 + 猩红弹头，告别圆球观感
      mesh = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.14, 0.44, 8),
        new THREE.MeshStandardMaterial({ color: 0x3b444e, roughness: 0.42, metalness: 0.72 })
      );
      const warhead = new THREE.Mesh(
        new THREE.ConeGeometry(0.11, 0.22, 8),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.45, 0.22), toneMapped: false })
      );
      warhead.position.y = 0.32;
      mesh.add(body, warhead);
    }
    const ringColor = opts.gadgetType === 'smoke' ? 0xbae6fd : opts.gadgetType === 'flash' ? 0x7dd3fc : 0xffffff;
    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry(opts.radius * 2, opts.radius * 2),
      new THREE.MeshBasicMaterial({ map: this.textures.warningRingTex, color: ringColor, transparent: true, opacity: 0.88, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(opts.targetX, 0.09, opts.targetZ);
    this.dynamicGroup.add(mesh, ring);
    this.grenades.push({ ...opts, elapsed: 0, mesh, ring });
  }

  // HDR 分枪型曳光弹 + 鱼叉弩枪 3D 实体羽箭
  spawnProjectile(opts) {
    let mesh;
    if (opts.owner === 'player' && opts.isBoltArrow) {
      mesh = buildCrossbowBoltMesh();
    } else if (opts.owner === 'player') {
      const len = opts.tracerLength || 1.9;
      const isSniper = opts.modelType === 'sniper';
      const isShotgun = opts.modelType === 'shotgun' || opts.modelType === 'sawedoff';
      const coreW = isSniper ? 0.085 : isShotgun ? 0.05 : 0.065;
      const glowW = isSniper ? 0.20 : isShotgun ? 0.12 : 0.15;
      const baseCol = new THREE.Color(opts.color || 0xffd166).multiplyScalar(1.85);
      mesh = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.BoxGeometry(coreW, coreW, len),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(2.9, 2.55, 1.95), toneMapped: false })
      );
      const glow = new THREE.Mesh(
        new THREE.BoxGeometry(glowW, glowW * 0.65, len * 1.14),
        new THREE.MeshBasicMaterial({ color: baseCol, transparent: true, opacity: 0.76, toneMapped: false })
      );
      mesh.add(core, glow);
    } else {
      const isSniperShot = Math.hypot(opts.vx, opts.vz) >= 45;
      const len = isSniperShot ? 1.55 : 0.74;
      mesh = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.09, len),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 2.75, 2.2), toneMapped: false })
      );
      const sheath = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.14, len * 1.14),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 0.42, 0.22), transparent: true, opacity: 0.86, toneMapped: false })
      );
      mesh.add(core, sheath);
    }
    mesh.position.set(opts.x, 1.05, opts.z);
    mesh.rotation.y = Math.atan2(opts.vx, opts.vz);
    this.dynamicGroup.add(mesh);
    this.projectiles.push({ ...opts, traveled: 0, hitIds: new Set(), mesh });
  }

  spawnShellCasing(x, z, yaw) {
    if (this.shells.length > 32) {
      const old = this.shells.shift();
      this.dynamicGroup.remove(old.mesh);
    }
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 0.14), new THREE.MeshStandardMaterial({ color: 0xd4a346, roughness: 0.3, metalness: 0.85 }));
    const sideAngle = yaw - Math.PI * 0.5 + (this.combatRng() - 0.5) * 0.5;
    mesh.position.set(x, 1.05, z);
    this.dynamicGroup.add(mesh);
    this.shells.push({
      mesh,
      vx: Math.sin(sideAngle) * (2.6 + this.combatRng() * 1.4),
      vy: 3.4 + this.combatRng() * 1.2,
      vz: Math.cos(sideAngle) * (2.6 + this.combatRng() * 1.4),
      life: 1.4,
    });
  }

  spawnDamageField(x, z, radius, damagePerTick, interval, lifetime, color = 0xd95d2b) {
    // 贴合周边实心集装箱边缘裁剪视觉半径，杜绝火场穿模渗透到掩体内部
    let visualRadius = radius;
    if (this.layout) {
      const tx = this.worldToTileX(x);
      const ty = this.worldToTileY(z);
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = tx + dx, ny = ty + dy;
          if (this.layout.grid[ny]?.[nx] === 4 || this.layout.grid[ny]?.[nx] === 2) {
            const distToEdge = Math.hypot(this.layout.toWorldX(nx) - x, this.layout.toWorldZ(ny) - z) - TILE_SIZE * 0.52;
            if (distToEdge > 0.75) visualRadius = Math.min(visualRadius, distToEdge);
          }
        }
      }
    }
    const fireVis = buildFirePoolVisual(visualRadius, this.textures.firePoolTex, this.textures.flameBladeTex);
    fireVis.root.position.set(x, 0, z);
    fireVis.root.rotation.y = this.combatRng() * Math.PI * 2;
    this.dynamicGroup.add(fireVis.root);
    // 伤害半径严格对齐可见火场，杜绝“看不见火却被烧”
    const effectiveRadius = Math.min(radius, visualRadius + 0.22);
    this.fields.push({
      x,
      z,
      radius: effectiveRadius,
      damagePerTick,
      interval,
      tickTimer: 0.1,
      life: lifetime,
      maxLife: lifetime,
      mesh: fireVis.root,
      fireVis,
    });
  }

  // 体积爆炸演出：多层羽化火球精灵 + 滚滚黑烟云团 + 地面锐利冲击波环（彻底替代扁平单色球）
  spawnVolumetricExplosion(x, z, radius = 4.6, style = 'fire') {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    const puffs = [];
    const isFlash = style === 'flash';

    // 地面锐利冲击波扩张环
    const ringMat = new THREE.MeshBasicMaterial({
      map: this.textures?.shockwaveTex || null,
      color: isFlash ? new THREE.Color(1.4, 2.2, 2.8) : new THREE.Color(2.4, 1.45, 0.55),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const ringMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.0), ringMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.14;
    group.add(ringMesh);

    const fbCount = isFlash ? 5 : 8;
    for (let i = 0; i < fbCount; i++) {
      const ang = (i / fbCount) * Math.PI * 2 + this.combatRng() * 0.5;
      const rOff = i === 0 ? 0 : (0.35 + this.combatRng() * 0.95) * (radius * 0.28);
      const mat = new THREE.SpriteMaterial({
        map: this.textures?.fireballTex || null,
        color: isFlash ? 0xe0f7ff : (i < 3 ? 0xfff3c4 : 0xff9234),
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      const baseScale = (i === 0 ? 2.4 : 1.35 + this.combatRng() * 1.15) * (radius / 4.4);
      sp.position.set(Math.cos(ang) * rOff, 0.55 + this.combatRng() * 0.65, Math.sin(ang) * rOff);
      sp.scale.set(baseScale * 0.45, baseScale * 0.45, 1);
      group.add(sp);
      puffs.push({
        sprite: sp,
        mat,
        kind: 'fire',
        vx: Math.cos(ang) * (1.2 + this.combatRng() * 2.2),
        vy: 1.4 + this.combatRng() * 2.0,
        vz: Math.sin(ang) * (1.2 + this.combatRng() * 2.2),
        baseScale,
        maxLife: isFlash ? 0.34 : (0.42 + this.combatRng() * 0.22),
        age: 0,
      });
    }

    if (!isFlash) {
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + 0.3;
        const rOff = (0.4 + this.combatRng() * 0.8) * (radius * 0.25);
        const mat = new THREE.SpriteMaterial({
          map: this.textures?.smokePuffTex || null,
          color: 0x262c34,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        });
        const sp = new THREE.Sprite(mat);
        const baseScale = (1.6 + this.combatRng() * 1.1) * (radius / 4.4);
        sp.position.set(Math.cos(ang) * rOff, 0.65 + this.combatRng() * 0.45, Math.sin(ang) * rOff);
        sp.scale.set(baseScale * 0.5, baseScale * 0.5, 1);
        group.add(sp);
        puffs.push({
          sprite: sp,
          mat,
          kind: 'smoke',
          vx: Math.cos(ang) * (0.9 + this.combatRng() * 1.4),
          vy: 1.8 + this.combatRng() * 1.3,
          vz: Math.sin(ang) * (0.9 + this.combatRng() * 1.4),
          baseScale,
          maxLife: 0.85 + this.combatRng() * 0.35,
          age: 0,
        });
      }
    }

    this.dynamicGroup.add(group);
    this.explosionFx.push({
      group,
      ringMesh,
      ringMat,
      puffs,
      radius,
      age: 0,
      maxLife: isFlash ? 0.42 : 1.25,
    });
  }

  updateExplosionFx(dt) {
    for (let i = this.explosionFx.length - 1; i >= 0; i--) {
      const fx = this.explosionFx[i];
      fx.age += dt;
      const rt = clamp(fx.age / 0.34, 0, 1);
      const ringScale = 0.6 + fx.radius * 1.05 * (1 - Math.pow(1 - rt, 3));
      fx.ringMesh.scale.setScalar(ringScale);
      fx.ringMat.opacity = Math.max(0, (1 - rt) * 0.92);
      fx.ringMesh.visible = rt < 1;

      for (const pf of fx.puffs) {
        pf.age += dt;
        const t = clamp(pf.age / pf.maxLife, 0, 1);
        pf.sprite.position.x += pf.vx * dt * (1 - t * 0.65);
        pf.sprite.position.y += pf.vy * dt * (1 - t * 0.5);
        pf.sprite.position.z += pf.vz * dt * (1 - t * 0.65);
        const sc = pf.kind === 'fire'
          ? pf.baseScale * (0.45 + 0.95 * Math.sin(Math.min(1, t * 1.35) * Math.PI * 0.5))
          : pf.baseScale * (0.55 + 1.15 * t);
        pf.sprite.scale.set(sc, sc, 1);
        pf.mat.opacity = pf.kind === 'fire'
          ? Math.max(0, (1 - t * t) * 0.95)
          : Math.max(0, Math.sin(t * Math.PI) * 0.66);
      }

      if (fx.age >= fx.maxLife) {
        this.dynamicGroup.remove(fx.group);
        this.explosionFx.splice(i, 1);
      }
    }
  }

  // 海港战术烟雾弹：生成 5.5s 浓厚体积烟幕，阻断敌军视线并立刻打断激光狙击锁定
  spawnSmokeCloud(x, z, radius = 4.8, duration = 5.5) {
    this.audio.playSmokeHiss();
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    const sprites = [];
    // 地面浓烟边界雾环（清晰标示烟幕安全遮蔽范围）
    const discMat = new THREE.MeshBasicMaterial({
      map: this.textures?.smokePuffTex || null,
      color: 0xe6f1fa,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const disc = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2.1, radius * 2.1), discMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.12;
    group.add(disc);

    for (let i = 0; i < 13; i++) {
      const ang = (i / 13) * Math.PI * 2 + (i % 3) * 0.25;
      const rOff = i < 2 ? 0.3 * i : radius * (0.26 + (i % 3) * 0.19);
      const mat = new THREE.SpriteMaterial({
        map: this.textures?.smokePuffTex || null,
        color: i % 2 === 0 ? 0xf2f8fd : 0xcbd8e6,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      const baseScale = i < 2 ? radius * 1.38 : radius * (0.92 + (i % 2) * 0.24);
      sp.position.set(Math.cos(ang) * rOff, 0.9 + (i % 3) * 0.42, Math.sin(ang) * rOff);
      sp.scale.set(baseScale * 0.4, baseScale * 0.4, 1);
      group.add(sp);
      sprites.push({ sp, mat, baseScale, phase: i * 1.15 });
    }
    this.dynamicGroup.add(group);
    this.smokeClouds.push({ x, z, radius, life: duration, maxLife: duration, group, sprites, discMat });
    // 立即打断被烟雾遮挡的激光狙击锁定
    for (const e of this.enemies) {
      if (e.alive && e.cfg.isLaserSniper && !this.hasLineOfSight(e.x, e.z, this.player.x, this.player.z)) {
        e.sniperPhase = 'idle';
        e.sniperTimer = 0;
        if (e.sniperLaserMesh) e.sniperLaserMesh.visible = false;
        if (e.sniperDotMesh) e.sniperDotMesh.visible = false;
      }
    }
    this.showRadioToast('烟幕展开 · 视线遮蔽', 1.4);
  }

  updateSmokeClouds(dt) {
    for (let i = this.smokeClouds.length - 1; i >= 0; i--) {
      const sc = this.smokeClouds[i];
      sc.life -= dt;
      const elapsed = sc.maxLife - sc.life;
      const rise = clamp(elapsed / 0.45, 0, 1);
      const fade = sc.life < 1.1 ? clamp(sc.life / 1.1, 0, 1) : 1;
      if (sc.discMat) sc.discMat.opacity = 0.56 * rise * fade;
      for (const s of sc.sprites) {
        const pulse = 0.94 + Math.sin(elapsed * 1.8 + s.phase) * 0.08;
        const cur = s.baseScale * (0.45 + 0.55 * rise) * pulse;
        s.sp.scale.set(cur, cur, 1);
        s.mat.opacity = 0.86 * rise * fade;
      }
      if (sc.life <= 0) {
        this.dynamicGroup.remove(sc.group);
        this.smokeClouds.splice(i, 1);
      }
    }
  }

  detonateFlashbang(x, z, radius = 5.4, damage = 18) {
    this.audio.playFlashbang();
    this.spawnVolumetricExplosion(x, z, radius * 0.85, 'flash');
    this.triggerCombatFlash(x, z, 68, 0.24, 0xd8f3ff, 28);
    this.triggerShake(0.18, 1.5);
    let stunned = 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (Math.hypot(e.x - x, e.z - z) <= radius + e.cfg.radius) {
        this.damageEnemy(e, damage, false, false, 0, 0, true);
        if (e.alive) {
          e.stunTimer = Math.max(e.stunTimer, TACTICAL_GADGETS.flash.stunDuration);
          e.slowTimer = Math.max(e.slowTimer, TACTICAL_GADGETS.flash.slowDuration);
          this.spawnDamageNumber(e.x, 2.25, e.z, '致盲眩晕!', 'armor');
          stunned++;
        }
      }
    }
    if (stunned > 0) this.showRadioToast(`震撼致盲 ×${stunned}`, 1.3);
  }

  explodeAt(x, z, radius, damage, fromPlayer, spawnsFire = false, appliesStun = false, fromBarrel = false) {
    this.audio.playExplosion(radius >= 4.5);
    this.spawnVolumetricExplosion(x, z, radius, 'fire');
    this.vfx.play('sparks', { position: [x, 0.8, z], count: 24 });
    this.vfx.play('smoke', { position: [x, 0.6, z], count: 14 });
    this.spawnScorchDecal(x, z, radius);
    this.triggerCombatFlash(x, z, 52, 0.28, 0xff7028, 24);
    if (this.postfx) this.postfx.triggerImpact(radius >= 4.5 ? 0.85 : 0.55);
    this.triggerShake(0.28, 2.8);
    this.bus?.emit('explosion', { x, z, radius, fromPlayer, fromBarrel });

    if (spawnsFire) this.spawnDamageField(x, z, radius * 0.72, 12, 0.5, 5.0, 0xd95d2b);

    let barrelMultiKills = 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dist = Math.hypot(e.x - x, e.z - z);
      if (dist <= radius + e.cfg.radius) {
        const falloff = 1 - (dist / (radius + e.cfg.radius)) * 0.35;
        const dmg = Math.round(damage * falloff * (fromBarrel ? 1.65 : 1.0));
        const wasAlive = e.alive;
        this.damageEnemy(e, dmg, false, false, 0, 0, true);
        if (wasAlive && !e.alive && fromBarrel) {
          barrelMultiKills++;
          this.runStats.barrelKills++;
          this.save.missions.barrelKills = (this.save.missions.barrelKills || 0) + 1;
          this.persistSave();
        }
        if (appliesStun && e.alive) { e.slowTimer = Math.max(e.slowTimer, 5.0); e.stunTimer = Math.max(e.stunTimer, 0.6); }
        if (spawnsFire && e.alive) e.burnTimer = Math.max(e.burnTimer, 4.0);
      }
    }
    if (barrelMultiKills >= 2) this.showRadioToast(`油桶连爆 ×${barrelMultiKills}`);

    for (const b of this.barrels) {
      if (b.alive && Math.hypot(b.x - x, b.z - z) <= radius) this.explodeBarrel(b);
    }
    for (const dc of this.destructibles) {
      if (dc.alive && Math.hypot(dc.x - x, dc.z - z) <= radius) this.breakDestructible(dc);
    }

    if (!fromPlayer || fromBarrel) {
      if (Math.hypot(this.player.x - x, this.player.z - z) <= radius + this.player.radius) {
        this.damagePlayer(damage * (fromBarrel ? 0.55 : 1.0), fromBarrel ? '燃烧燃油桶' : '破片爆炸', '高爆弹头');
      }
    }
  }

  explodeBarrel(b) {
    if (!b.alive) return;
    b.alive = false;
    this.dynamicGroup.remove(b.mesh);
    this.explodeAt(b.x, b.z, 4.8, 95, true, true, false, true);
  }

  breakDestructible(dc) {
    if (!dc.alive) return;
    dc.alive = false;
    this.dynamicGroup.remove(dc.mesh);
    this.audio.playMelee(false);
    this.vfx.play('smoke', { position: [dc.x, 0.5, dc.z], count: 10 });
    this.vfx.play('sparks', { position: [dc.x, 0.55, dc.z], count: 8 });
    const roll = this.combatRng();
    if (roll < 0.22) this.spawnPickup('bandage', dc.x, dc.z, dc.roomIndex);
    else if (roll < 0.46) this.spawnPickup('ammo', dc.x, dc.z, dc.roomIndex);
    else if (roll < 0.78) this.spawnPickup('chips', dc.x, dc.z, dc.roomIndex);
    else if (roll < 0.86) this.spawnPickup('adrenaline', dc.x, dc.z, dc.roomIndex);
  }

  damageEnemy(e, rawDamage, isCrit, isMelee, dirX, dirZ, bypassShield = false) {
    if (!e.alive) return;
    let blockedByShield = false;
    if (e.cfg.hasFrontShield && !bypassShield) {
      const eFwdX = Math.sin(e.yaw), eFwdZ = Math.cos(e.yaw);
      if (dirX * eFwdX + dirZ * eFwdZ < -0.35) {
        this.audio.playHit('shield');
        this.vfx.play('block', { position: [e.x + eFwdX * 0.6, 1.0, e.z + eFwdZ * 0.6], count: 10 });
        rawDamage = Math.round(rawDamage * 0.2);
        blockedByShield = true;
      }
    }
    if (e.aiState < 3) {
      e.aiState = 3; e.aggro = 1.0;
      e.alertDelay = 0;
      e.lastSeenX = this.player.x; e.lastSeenZ = this.player.z; e.hasLastSeen = true;
    }
    if (e.roomIndex !== this.activeRoomIndex) this.alertRoom(e.roomIndex);

    let rem = rawDamage;
    let hitKind = isCrit ? 'crit' : 'flesh';
    const prevArmor = e.armor;
    if (e.armor > 0) {
      const absorbed = Math.min(e.armor, rem);
      e.armor -= absorbed; rem -= absorbed;
      if (!isCrit) hitKind = 'armor';
    }
    const armorBroke = prevArmor > 0 && e.armor <= 0;
    e.hp -= rem;
    e.hitFlash = 0.048;
    this.runStats.totalDamage += rawDamage;
    if (!isMelee && !bypassShield) this.runStats.shotsHit++;
    if (isCrit) this.runStats.crits++;

    if (Math.hypot(dirX, dirZ) > 0.1) {
      e.killDirX = dirX;
      e.killDirZ = dirZ;
      if (!e.cfg.isBoss && !e.cfg.kamikaze) {
        const push = this.resolveCircleMove(e.x, e.z, dirX * 0.14, dirZ * 0.14, e.cfg.radius);
        e.x = push.x;
        e.z = push.z;
      }
    }
    if (armorBroke) {
      this.audio.playArmorBreak();
      this.vfx.play('block', { position: [e.x, 1.3, e.z], count: 18 });
      this.spawnDamageNumber(e.x, e.cfg.isBoss ? 3.2 : 2.3, e.z, '破甲!', 'armor');
      this.bus?.emit('enemy:armorBreak', { enemyId: e.id, type: e.type, isBoss: Boolean(e.cfg.isBoss) });
    } else {
      this.audio.playHit(hitKind);
    }
    this.vfx.play(blockedByShield ? 'block' : 'sparks', { position: [e.x, 1.1, e.z], count: isCrit ? 14 : 7 });

    const numKind = blockedByShield ? 'shield' : isCrit ? 'crit' : hitKind === 'armor' ? 'armor' : 'normal';
    const label = blockedByShield ? `格挡 ${rawDamage}` : isCrit ? `${rawDamage}!` : `${rawDamage}`;
    this.spawnDamageNumber(e.x, e.cfg.isBoss ? 2.8 : 1.95, e.z, label, numKind);
    this.hitMarkerTimer = 0.14;
    this.hitMarkerKill = e.hp <= 0;

    if (e.cfg.isBoss && e.bossPhase === 1 && e.hp <= e.maxHp * 0.5 && e.hp > 0) {
      this.enterBossPhase2(e);
    }
    if (e.hp <= 0) this.killEnemy(e, isCrit);
  }

  enterBossPhase2(boss) {
    boss.bossPhase = 2;
    boss.stunTimer = 1.0; // 破甲硬直 1 秒给玩家走位与反打窗口
    boss.bossWindupTimer = 0;
    boss.bossPendingPattern = -1;
    this.audio.playExplosion(true);
    this.audio.playBossHorn();
    this.triggerShake(0.32, 3.0);
    this.spawnVolumetricExplosion(boss.x, boss.z, 5.2, 'fire');
    this.vfx.play('sparks', { position: [boss.x, 1.4, boss.z], count: 28 });
    // 破甲瞬间震碎双肩外装重甲子网格，暴露猩红反应堆核心
    for (const part of boss.vis?.bossArmorParts || []) part.visible = false;
    this.showBanner('铁锚统领破甲', '封锁激光圈正在收紧', 2.2);
    this.bossZoneActive = true;
    this.bossZoneRadius = 20.0;
    const room = this.layout.rooms[boss.roomIndex];
    this.bossZoneCenter = { x: room.worldCx, z: room.worldCz };

    const ringGeo = new THREE.RingGeometry(0.95, 1.0, 64);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.7, 0.24, 0.28),
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.bossZoneRing = new THREE.Mesh(ringGeo, ringMat);
    this.bossZoneRing.rotation.x = -Math.PI / 2;
    this.bossZoneRing.position.set(room.worldCx, 0.14, room.worldCz);
    this.bossZoneRing.scale.setScalar(this.bossZoneRadius);
    this.dynamicGroup.add(this.bossZoneRing);
  }

  killEnemy(e, isCrit = false) {
    if (!e.alive) return;
    e.alive = false;
    this.runStats.kills++;
    this.audio.playKillConfirm(isCrit);
    this.fireSlots.release(e.id);
    if (e.sniperLaserMesh) { this.dynamicGroup.remove(e.sniperLaserMesh); e.sniperLaserMesh = null; }
    if (e.sniperDotMesh) { this.dynamicGroup.remove(e.sniperDotMesh); e.sniperDotMesh = null; }
    if (e.cfg.isBoss && this.bossDashLine) this.bossDashLine.visible = false;

    // 轻量连杀捷报（右上角无线电浮标，不遮挡战场）
    this.multiKillCount = this.multiKillTimer > 0 ? this.multiKillCount + 1 : 1;
    this.multiKillTimer = 2.6;
    if (this.multiKillCount === 2) this.showRadioToast('双杀');
    else if (this.multiKillCount === 3) this.showRadioToast('三连杀');
    else if (this.multiKillCount >= 4) this.showRadioToast(`连杀 ×${this.multiKillCount}`);

    // 非自爆单位保留击退倒地尸体演出 1.4 秒，打击感拉满
    if (e.cfg.kamikaze) {
      this.dynamicGroup.remove(e.vis.root);
    } else {
      if (e.vis.hpBg) e.vis.hpBg.visible = false;
      if (e.vis.alertSprite) e.vis.alertSprite.visible = false;
      if (e.vis.telegraphMat) e.vis.telegraphMat.opacity = 0;
      this.corpses.push({
        vis: e.vis,
        x: e.x,
        z: e.z,
        vx: (e.killDirX || 0) * 2.2,
        vz: (e.killDirZ || 0) * 2.2,
        elapsed: 0,
        life: 1.4,
      });
    }

    this.vfx.play('smoke', { position: [e.x, 0.7, e.z], count: e.cfg.isBoss ? 28 : 12 });
    if (e.cfg.kamikaze) this.explodeAt(e.x, e.z, e.cfg.explosionRadius, 65, true, false, false, false);
    else if (e.cfg.isBoss) this.explodeAt(e.x, e.z, 6.5, 0, true, false, false, false);

    const diff = DIFFICULTIES[this.difficultyId];
    this.spawnPickup('ammo', e.x + (this.combatRng() - 0.5) * 0.8, e.z + (this.combatRng() - 0.5) * 0.8, e.roomIndex);
    if (e.cfg.guaranteesWeaponDrop || this.combatRng() < 0.65) {
      this.spawnPickup('chips', e.x - 0.45, e.z + 0.35, e.roomIndex, e.cfg.guaranteesWeaponDrop ? 18 : 7);
    }
    if (this.combatRng() < diff.medkitDropScale) {
      this.spawnPickup(this.combatRng() < 0.35 ? 'firstaid' : 'bandage', e.x + 0.5, e.z - 0.4, e.roomIndex);
    } else if (this.combatRng() < 0.08) {
      this.spawnPickup('adrenaline', e.x + 0.4, e.z + 0.4, e.roomIndex);
    }
    if (e.cfg.guaranteesWeaponDrop || this.combatRng() < 0.16) {
      const wid = DROP_RIFLE_IDS[Math.floor(this.combatRng() * DROP_RIFLE_IDS.length)];
      this.spawnPickup('weapon', e.x, e.z, e.roomIndex, wid);
    }
    this.bus?.emit('enemy:kill', { enemyId: e.id, type: e.type, isCrit, x: e.x, z: e.z });

    // 战中降落伞空降增援触发（轻量无线电提示，不遮挡屏幕中央）
    const room = this.layout?.rooms[e.roomIndex];
    if (room && room.isCombatRoom && !room.reinforcementsTriggered && room.reinforcements?.length > 0) {
      const aliveCount = this.enemies.filter(o => o.alive && o.roomIndex === room.index).length;
      if (aliveCount <= Math.ceil(room.enemies.length * 0.5)) {
        room.reinforcementsTriggered = true;
        this.audio.playParachuteWind();
        this.showRadioToast('空降增援抵达', 2.0);
        for (const rSpec of room.reinforcements) {
          this.spawnParachuteDrop(rSpec.type, rSpec.worldX, rSpec.worldZ, room.index);
        }
      }
    }

    // 房间最后一名敌兵触发 0.25s 慢动作终结；Boss 触发 0.85s 慢动作连锁殉爆
    const remainingInRoom = this.enemies.filter(o => o.alive && o.roomIndex === e.roomIndex).length
      + this.parachutes.filter(pc => pc.roomIndex === e.roomIndex).length;
    if (e.cfg.isBoss) {
      this.slowMoTimer = 0.85;
      this.slowMoScale = 0.28;
      this.bossDeathFxTimer = 0.80;
      this.bossDeathPos = { x: e.x, z: e.z };
    } else if (room?.isCombatRoom && remainingInRoom === 0) {
      this.slowMoTimer = 0.25;
      this.slowMoScale = 0.36;
    }

    this.checkRoomClear(e.roomIndex);
  }

  damagePlayer(rawDamage, killerName, weaponName, sourceX = null, sourceZ = null) {
    if (this.phase !== 'playing' || this.player.action === 'DEAD') return;
    if (this.player.action === 'ROLLING') {
      if ((this.player.rollDuration - this.player.rollTimer) <= this.tuningValues.rollIFrames) return;
    }
    if (this.ownedUpgrades.has('LuckyPan') && this.player.luckyPanCd <= 0) {
      this.player.luckyPanCd = 7.0;
      this.audio.playPlayerHurt(true);
      this.vfx.play('block', { position: [this.player.x, 1.1, this.player.z], count: 16 });
      this.spawnDamageNumber(this.player.x, 2.0, this.player.z, '格挡', 'armor');
      this.showRadioToast('防弹护板抵挡攻击', 1.4);
      return;
    }

    const diff = DIFFICULTIES[this.difficultyId];
    let dmg = Math.max(1, Math.round(rawDamage * diff.playerTakenDamageMult));
    const shownDmg = dmg;
    if (this.player.armor > 0) {
      const absorbed = Math.min(this.player.armor, dmg);
      this.player.armor -= absorbed; dmg -= absorbed;
    }
    this.player.hp = Math.max(0, this.player.hp - dmg);
    this.player.hitFlash = 0.08;
    if (sourceX !== null && sourceZ !== null) {
      const ang = Math.atan2(sourceZ - this.player.z, sourceX - this.player.x);
      this.damageArcs.push({ angle: ang, life: 0.55, maxLife: 0.55 });
    } else {
      this.damageArcs.push({ angle: Math.random() * Math.PI * 2, life: 0.45, maxLife: 0.45 });
    }
    this.spawnDamageNumber(this.player.x, 2.0, this.player.z, `-${shownDmg}`, 'player');
    this.audio.playPlayerHurt(false);
    if (this.postfx) this.postfx.triggerImpact(0.68);
    this.triggerShake(0.24, -2.0);

    const lowVig = document.getElementById('lowhp-vignette');
    if (lowVig) lowVig.classList.toggle('active', this.player.hp > 0 && this.player.hp / this.player.maxHp <= 0.35);

    if (this.player.hp <= 0) {
      // 0.65s 慢动作倒地过渡至战报
      this.player.action = 'DEAD';
      this.mouseDownL = false;
      this.slowMoTimer = 0.65;
      this.slowMoScale = 0.32;
      this.pendingDefeatTimer = 0.65;
      this.pendingDefeatInfo = { killerName, weaponName };
    }
  }

  spawnPickup(kind, x, z, roomIndex, weaponId = null) {
    const mesh = buildPickupMesh(kind, weaponId, this.assets);
    mesh.position.set(x, 0.22, z);
    this.dynamicGroup.add(mesh);

    this.pickups.push({
      kind,
      weaponId,
      x,
      z,
      roomIndex,
      collected: false,
      magnetDelay: kind === 'ammo',
      mesh,
      bobPhase: this.combatRng() * Math.PI * 2,
    });
  }

  collectPickup(p) {
    if (p.collected) return;
    p.collected = true;
    this.dynamicGroup.remove(p.mesh);

    if (p.kind === 'ammo') {
      const mult = this.ownedUpgrades.has('Looter') ? 2.5 : 1.0;
      const capMult = this.ownedUpgrades.has('Backpack') ? 2.5 : 1.0;
      for (let i = 0; i <= 2; i++) {
        const s = this.player.slots[i];
        if (!s) continue;
        const cfg = WEAPONS[s.id];
        if (!cfg) continue;
        const add = Math.ceil(cfg.mag * (cfg.magsInUniversal || 1) * mult * 0.55);
        s.reserve = Math.min(Math.round(cfg.maxReserve * capMult), s.reserve + add);
      }
      this.audio.playPickup('ammo');
    } else if (p.kind === 'chips') {
      const gain = typeof p.weaponId === 'number' && p.weaponId > 0 ? p.weaponId : 6;
      this.player.chips = (this.player.chips || 0) + gain;
      this.audio.playChipPickup();
      this.spawnDamageNumber(this.player.x, 1.95, this.player.z, `+${gain} 筹码`, 'crit');
      this.bus?.emit('chips:change', { chips: this.player.chips, delta: gain });
    } else if (p.kind === 'adrenaline') {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + ADRENALINE_SPEC.healAmount);
      this.player.adrenalineTimer = Math.max(this.player.adrenalineTimer || 0, ADRENALINE_SPEC.duration);
      this.audio.playAdrenaline();
      this.showRadioToast('肾上腺素 · 移速换弹激增', 1.7);
      this.spawnDamageNumber(this.player.x, 2.05, this.player.z, `+${ADRENALINE_SPEC.healAmount} 激昂`, 'shield');
    } else if (p.kind === 'bandage' || p.kind === 'firstaid' || p.kind === 'medkit') {
      const frac = p.kind === 'medkit' ? 1.0 : p.kind === 'firstaid' ? 0.5 : 0.25;
      const mult = this.ownedUpgrades.has('MedicalTraining') ? 1.75 : 1.0;
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + Math.round(this.player.maxHp * frac * mult));
      this.audio.playPickup('heal');
    } else if (p.kind === 'weapon' && p.weaponId) {
      const cfg = WEAPONS[p.weaponId];
      if (!cfg) return;
      const magCap = this.ownedUpgrades.has('ExtMagazine') ? cfg.extMag : cfg.mag;
      const capMult = this.ownedUpgrades.has('Backpack') ? 2.5 : 1.0;

      // 修复重复拾取同型号武器占用双主槽 Bug：自动转为补满弹匣 + 大量备弹
      const existingIdx = this.player.slots.findIndex((s, i) => i <= 2 && s && s.id === cfg.id);
      if (existingIdx >= 0) {
        const s = this.player.slots[existingIdx];
        s.mag = magCap;
        s.reserve = Math.min(Math.round(cfg.maxReserve * capMult), s.reserve + magCap * 3);
        this.audio.playPickup('ammo');
        this.showRadioToast(`${cfg.shortName} 弹药补满`, 1.6);
        return;
      }

      const newWeapon = { id: cfg.id, mag: magCap, reserve: Math.min(Math.round(cfg.maxReserve * capMult), magCap * 4) };
      let targetSlot = !this.player.slots[0] ? 0 : !this.player.slots[1] ? 1 : (this.player.activeSlot === 1 ? 1 : 0);
      this.player.slots[targetSlot] = newWeapon;
      this.player.activeSlot = targetSlot;
      this.player.lastGunSlot = targetSlot;
      this.player.reloading = false;
      this.player.swapTimer = 0.18;
      this.syncWeaponVisual();
      this.audio.playPickup('weapon');
      this.showRadioToast(`装备 ${cfg.name}`, 1.7);
    }
  }

  tryInteractF() {
    if (this.phase !== 'playing') return;
    // 1. 走私黑市摊位交易
    for (const st of this.marketStalls || []) {
      if (st.purchased || Math.hypot(st.worldX - this.player.x, st.worldZ - this.player.z) >= 2.65) continue;
      if (st.costChips > 0) {
        if ((this.player.chips || 0) < st.costChips) {
          this.audio.playEmptyClick();
          this.showRadioToast(`筹码不足（需 ${st.costChips}）`, 1.4);
          return;
        }
        this.player.chips -= st.costChips;
      }
      if (st.costHp > 0) {
        if (this.player.hp <= st.costHp + 5) {
          this.audio.playEmptyClick();
          this.showRadioToast('生命过低 · 无法缔约', 1.4);
          return;
        }
        this.player.hp = Math.max(5, this.player.hp - st.costHp);
      }
      st.purchased = true;
      if (st.vis?.display) st.vis.display.visible = false;
      if (st.vis?.glowMat) st.vis.glowMat.opacity = 0.18;
      if (st.vis?.ringMat) st.vis.ringMat.opacity = 0.15;
      this.audio.playMarketBuy();
      if (st.kind === 'weapon' && st.weaponId) {
        this.collectPickup({ kind: 'weapon', weaponId: st.weaponId, collected: false, mesh: new THREE.Object3D() });
      } else if (st.kind === 'supply') {
        this.player.grenadeCount = GRENADE_SPEC.maxCarried;
        this.collectPickup({ kind: 'ammo', collected: false, mesh: new THREE.Object3D() });
        this.collectPickup({ kind: 'adrenaline', collected: false, mesh: new THREE.Object3D() });
        this.showRadioToast('黑市补给箱已交付', 1.7);
      } else if (st.kind === 'blood_matrix') {
        this.pendingUpgradeOffers = (this.pendingUpgradeOffers || 0) + 1;
        this.showRadioToast('黑市血契 · 矩阵模块解锁', 1.8);
      }
      this.bus?.emit('market:buy', { stallId: st.id, kind: st.kind, chipsLeft: this.player.chips });
      this.updateHUD();
      return;
    }

    // 2. 限时救援信标启动
    for (const rb of this.rescueBeacons || []) {
      if (rb.active || rb.completed || Math.hypot(rb.worldX - this.player.x, rb.worldZ - this.player.z) >= 2.8) continue;
      rb.active = true;
      rb.remaining = rb.duration;
      rb.wave1Sent = true;
      this.audio.playRescueBeep();
      this.audio.setCombatActive(true);
      this.showRadioToast('求救信标启动 · 守住 15 秒', 2.2);
      for (const w of rb.wave1 || []) this.spawnParachuteDrop(w.type, w.worldX, w.worldZ, rb.roomIndex);
      this.bus?.emit('rescue:start', { id: rb.id, duration: rb.duration });
      return;
    }

    for (const lb of this.lootboxes) {
      if (!lb.opened && Math.hypot(lb.x - this.player.x, lb.z - this.player.z) < 2.6) {
        lb.opened = true;
        if (lb.lid) lb.lid.rotation.x = -1.2;
        if (lb.beaconMat) lb.beaconMat.color.setHex(0x34d399);
        const wid = DROP_RIFLE_IDS[Math.floor(this.combatRng() * DROP_RIFLE_IDS.length)];
        this.spawnPickup('weapon', lb.x + 0.65, lb.z + 0.45, lb.roomIndex, wid);
        this.spawnPickup('firstaid', lb.x - 0.65, lb.z + 0.45, lb.roomIndex);
        this.audio.playCrateOpen();
        // 整备区首箱提供 1 次初始战术模块激活机会，让玩家开局即体验连线规划
        if (this.zoneIndex === 0 && lb.roomIndex === 0 && !this.earlyCrateOfferUsed) {
          this.earlyCrateOfferUsed = true;
          this.pendingUpgradeOffers = (this.pendingUpgradeOffers || 0) + 1;
        }
        return;
      }
    }
    let best = null, bestD = 2.6;
    for (const p of this.pickups) {
      if (p.collected || p.kind !== 'weapon') continue;
      const d = Math.hypot(p.x - this.player.x, p.z - this.player.z);
      if (d < bestD) { bestD = d; best = p; }
    }
    if (best) this.collectPickup(best);
  }

  enterRoom(roomIdx) {
    if (!this.layout || roomIdx < 0 || roomIdx >= this.layout.rooms.length) return;
    const room = this.layout.rooms[roomIdx];
    this.activeRoomIndex = roomIdx;
    room.explored = true;
    this.bus?.emit('room:enter', { roomIndex: roomIdx, isEventRoom: Boolean(room.isEventRoom), eventType: room.eventType || null });
    if (room.isEventRoom && !room._toastShown) {
      room._toastShown = true;
      this.showRadioToast(room.eventType === 'market' ? '走私黑市 · 筹码交易' : '海难信标 · 按 F 坚守救援', 2.0);
      this.drawMinimap();
      this.updateHUD();
      return;
    }
    if (roomIdx > 0 && !this.onboardDismissed) {
      this.onboardDismissed = true;
      document.getElementById('onboard-hint')?.classList.add('hidden');
    }
    if (room.state !== 'UNVISITED') return;

    const aliveInRoom = this.enemies.filter(e => e.alive && e.roomIndex === roomIdx);
    if (aliveInRoom.length === 0) { room.state = 'CLEARED'; return; }

    // 绝对防卡门保险：若闸门即将锁闭，确保玩家已完整跨入房间内部，绝不把玩家反锁在门外
    if (room.gateIn && this.player.z >= room.gateIn.worldZ - 0.95) {
      this.player.z = room.gateIn.worldZ - 1.25;
    }

    room.state = 'LOCKED';
    if (room.gateIn) room.gateIn.locked = true;
    if (room.gateOut) room.gateOut.locked = true;
    this.syncGateVisuals();
    this.audio.setCombatActive(true);
    this.audio.playRadioAlert();

    aliveInRoom.forEach((e, idx) => {
      e.aiState = e.cfg.isBoss ? 3 : 2;
      e.aggro = 1.0;
      e.alertDelay = e.cfg.isBoss ? 0.25 : (0.25 + idx * 0.14 + this.combatRng() * 0.18);
      e.alertShowTimer = 0.95;
      e.lastSeenX = this.player.x;
      e.lastSeenZ = this.player.z;
      e.hasLastSeen = true;
    });
    if (room.isBossRoom) {
      this.audio.playBossHorn();
      this.triggerShake(0.24, 1.8);
      this.showBanner('铁锚统领现身', '深水船坞封锁启动', 2.0);
    }
    this.updateHUD();
    this.drawMinimap();
  }

  syncGateVisuals() {
    for (const gm of this.gateMeshes) gm.barrier.visible = gm.gate.locked;
  }

  checkRoomClear(roomIdx) {
    if (!this.layout) return;
    const room = this.layout.rooms[roomIdx];
    if (!room || room.state === 'CLEARED') return;
    if (this.enemies.some(e => e.alive && e.roomIndex === roomIdx)) return;
    if (this.parachutes.some(pc => pc.roomIndex === roomIdx)) return;

    room.state = 'CLEARED';
    this.runStats.roomsCleared++;
    if (room.isCombatRoom) this.player.chips = (this.player.chips || 0) + 15;
    if (room.gateIn) room.gateIn.locked = false;
    if (room.gateOut) room.gateOut.locked = false;
    this.syncGateVisuals();
    this.audio.playRoomClear();
    this.audio.setCombatActive(false);
    this.bus?.emit('room:clear', { roomIndex: roomIdx, roomsCleared: this.runStats.roomsCleared, chips: this.player.chips });

    for (const p of this.pickups) {
      if (!p.collected && (p.kind === 'ammo' || p.kind === 'chips') && p.roomIndex === roomIdx) p.magnetDelay = false;
    }

    if (room.isBossRoom) {
      this.bossZoneActive = false;
      if (this.bossZoneRing) { this.dynamicGroup.remove(this.bossZoneRing); this.bossZoneRing = null; }
      this.pendingVictoryTimer = 0.85;
      return;
    }

    if (this.layout.rooms.every(r => r.isEventRoom || r.state === 'CLEARED') && this.layout.exitPortal) {
      this.layout.exitPortal.active = true;
      if (this.exitMesh) {
        this.exitMesh.glowMat.opacity = 0.92;
        if (this.exitMesh.beaconMat) this.exitMesh.beaconMat.color.setRGB(0.35, 2.4, 1.1);
      }
      this.showRadioToast('撤离闸口已开启', 2.4);
    }

    this.showBanner('区域肃清', '', 1.25);
    if (room.isCombatRoom) {
      if (this.phase === 'playing') this.openUpgradeModal();
      else this.pendingUpgradeOffers = (this.pendingUpgradeOffers || 0) + 1;
    }
  }

  openUpgradeModal() {
    const unowned = this.bingoBoard.filter(c => !c.owned);
    if (unowned.length === 0) return;
    this.phase = 'upgrade';
    this.mouseDownL = false;
    this.hideLiveOverlays();
    document.body.classList.remove('playing-cursor');

    const pool = [...unowned];
    const picks = [];
    while (picks.length < 3 && pool.length > 0) {
      picks.push(pool.splice(Math.floor(this.combatRng() * pool.length), 1)[0]);
    }
    this.pendingCandidates = picks;
    this.pendingBonusMode = false;
    this.renderBingoModal();
    document.getElementById('upgrade-modal').classList.remove('hidden');
  }

  wouldCompleteLine(cell) {
    const rowCells = [0, 1, 2, 3].map(c => this.bingoBoard[cell.row * 4 + c]);
    const colCells = [0, 1, 2, 3].map(r => this.bingoBoard[r * 4 + cell.col]);
    const rowReady = !this.completedLines.has(`H${cell.row}`) && rowCells.every(x => x.owned || x.id === cell.id);
    const colReady = !this.completedLines.has(`V${cell.col}`) && colCells.every(x => x.owned || x.id === cell.id);
    const lineIds = new Set();
    if (rowReady) rowCells.forEach(x => lineIds.add(x.id));
    if (colReady) colCells.forEach(x => lineIds.add(x.id));
    return { triggers: rowReady || colReady, lineIds };
  }

  renderBingoModal() {
    const gridEl = document.getElementById('bingo-grid');
    const choicesEl = document.getElementById('upgrade-choices');
    const bonusEl = document.getElementById('bonus-choices');
    const boardWrap = document.getElementById('bingo-board-wrap');

    document.getElementById('bingo-counter').textContent = `已激活连线 ${this.completedLines.size}`;

    if (this.pendingBonusMode) {
      document.getElementById('bingo-title').textContent = '连线激能';
      document.getElementById('bingo-kicker').textContent = '整行或整列贯通 · 择一解锁';
      boardWrap.classList.add('hidden');
      bonusEl.classList.remove('hidden');
      bonusEl.innerHTML = '';
      this.pendingBonusChoices.forEach((b, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-card bonus';
        btn.innerHTML = `
          <div class="choice-top">
            <span class="choice-head-l">${getUpgradeIcon(b.id)}<span>${b.title}</span></span>
            <kbd>${idx + 1}</kbd>
          </div>
          <div class="choice-desc">${b.desc}</div>
        `;
        btn.addEventListener('mouseenter', () => this.audio.playUiHover());
        btn.addEventListener('click', () => this.selectBingoBonus(idx));
        bonusEl.appendChild(btn);
      });
      return;
    }

    document.getElementById('bingo-title').textContent = '战术矩阵';
    document.getElementById('bingo-kicker').textContent = '按 1 / 2 / 3 择一激活 · 连成一线解锁激能';
    boardWrap.classList.remove('hidden');
    bonusEl.classList.add('hidden');

    gridEl.innerHTML = '';
    const cellDomMap = new Map();
    const candMap = new Map(this.pendingCandidates.map((c, i) => [c.id, i + 1]));
    const clearPreview = () => {
      for (const el of cellDomMap.values()) el.classList.remove('preview-target', 'preview-line');
    };
    const highlightCandidate = (cell) => {
      clearPreview();
      this.audio.playUiHover();
      cellDomMap.get(cell.id)?.classList.add('preview-target');
      const preview = this.wouldCompleteLine(cell);
      if (preview.triggers) {
        for (const id of preview.lineIds) cellDomMap.get(id)?.classList.add('preview-line');
      }
    };
    for (const cell of this.bingoBoard) {
      const div = document.createElement('div');
      const cIdx = candMap.get(cell.id);
      div.className = `bcell${cell.owned ? ' owned' : ''}${cell.inBingoLine ? ' bingo-line' : ''}${cIdx ? ' candidate' : ''}`;
      div.innerHTML = `${cIdx ? `<span class="cand-idx">${cIdx}</span>` : ''}${getUpgradeIcon(cell.id)}<span class="bcell-name">${cell.title}</span>`;
      if (cIdx) {
        div.addEventListener('mouseenter', () => highlightCandidate(cell));
        div.addEventListener('mouseleave', clearPreview);
        div.addEventListener('click', () => this.selectBaseUpgrade(cIdx - 1));
      }
      gridEl.appendChild(div);
      cellDomMap.set(cell.id, div);
    }

    choicesEl.innerHTML = '';
    this.pendingCandidates.forEach((c, idx) => {
      const preview = this.wouldCompleteLine(c);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice-card';
      btn.innerHTML = `
        <div class="choice-top">
          <span class="choice-head-l">${getUpgradeIcon(c.id)}<span>${c.title}</span></span>
          <span style="display:inline-flex;align-items:center;gap:6px;">
            ${preview.triggers ? '<span class="choice-tag">即将连线</span>' : ''}
            <kbd>${idx + 1}</kbd>
          </span>
        </div>
        <div class="choice-desc">${c.desc}</div>
      `;
      btn.addEventListener('mouseenter', () => highlightCandidate(c));
      btn.addEventListener('mouseleave', clearPreview);
      btn.addEventListener('click', () => this.selectBaseUpgrade(idx));
      choicesEl.appendChild(btn);
    });
  }

  renderPauseBuild() {
    const mEl = document.getElementById('pause-matrix');
    const bEl = document.getElementById('pause-bonuses');
    if (!mEl || !bEl) return;
    mEl.innerHTML = this.bingoBoard.map(cell => `
      <div class="pm-cell${cell.inBingoLine ? ' line' : cell.owned ? ' owned' : ''}">
        ${getUpgradeIcon(cell.id)}
        <span>${cell.title}</span>
      </div>
    `).join('');
    const unlockedBonuses = BINGO_BONUSES.filter(b => this.ownedUpgrades.has(b.id));
    bEl.innerHTML = unlockedBonuses.length
      ? unlockedBonuses.map(b => `<span class="bonus-chip">${getUpgradeIcon(b.id)}<span>${b.title}</span></span>`).join('')
      : '<span style="font-size:12px;color:var(--muted);">整行或整列贯通后自动解锁连线激能</span>';
  }

  selectBaseUpgrade(choiceIdx) {
    if (this.phase !== 'upgrade' || this.pendingBonusMode) return;
    const cell = this.pendingCandidates[choiceIdx];
    if (!cell) return;

    cell.owned = true;
    this.ownedUpgrades.add(cell.id);
    this.applyImmediateUpgradeEffect(cell.id);
    this.audio.playPickup('weapon');

    const newlyCompleted = this.detectNewBingoLines();
    if (newlyCompleted.length > 0) {
      this.audio.playBingo();
      this.save.missions.bingoMaster = (this.save.missions.bingoMaster || 0) + newlyCompleted.length;
      this.persistSave();

      const availBonus = BINGO_BONUSES.filter(b => !this.ownedUpgrades.has(b.id));
      if (availBonus.length > 0) {
        const pool = [...availBonus];
        const bPicks = [];
        while (bPicks.length < 3 && pool.length > 0) {
          bPicks.push(pool.splice(Math.floor(this.combatRng() * pool.length), 1)[0]);
        }
        this.pendingBonusMode = true;
        this.pendingBonusChoices = bPicks;
        this.renderBingoModal();
        return;
      }
    }
    this.closeUpgradeModal();
  }

  selectBingoBonus(idx) {
    if (this.phase !== 'upgrade' || !this.pendingBonusMode) return;
    const b = this.pendingBonusChoices[idx];
    if (!b) return;
    this.ownedUpgrades.add(b.id);
    this.audio.playBingo();
    this.showRadioToast(`激能激活 · ${b.title}`, 2.2);
    this.closeUpgradeModal();
  }

  closeUpgradeModal() {
    document.activeElement?.blur?.();
    document.getElementById('upgrade-modal').classList.add('hidden');
    this.phase = 'playing';
    document.body.classList.add('playing-cursor');
    this.updateHUD();
  }

  applyImmediateUpgradeEffect(id) {
    if (id === 'Vest') {
      this.player.armor = Math.min(this.player.maxArmor, Math.max(this.player.armor, 65));
    } else if (id === 'ExtMagazine') {
      for (let i = 0; i <= 2; i++) {
        const s = this.player.slots[i];
        if (s && WEAPONS[s.id]) s.mag = WEAPONS[s.id].extMag;
      }
    } else if (id === 'Backpack') {
      for (let i = 0; i <= 2; i++) {
        const s = this.player.slots[i];
        if (s && WEAPONS[s.id]) s.reserve = Math.min(Math.round(WEAPONS[s.id].maxReserve * 2.5), s.reserve + WEAPONS[s.id].mag * 2);
      }
    }
  }

  detectNewBingoLines() {
    const newly = [];
    for (let r = 0; r < 4; r++) {
      const key = `H${r}`;
      if (this.completedLines.has(key)) continue;
      const cells = [0, 1, 2, 3].map(c => this.bingoBoard[r * 4 + c]);
      if (cells.every(x => x && x.owned)) {
        this.completedLines.add(key);
        cells.forEach(x => { x.inBingoLine = true; });
        newly.push(key);
      }
    }
    for (let c = 0; c < 4; c++) {
      const key = `V${c}`;
      if (this.completedLines.has(key)) continue;
      const cells = [0, 1, 2, 3].map(r => this.bingoBoard[r * 4 + c]);
      if (cells.every(x => x && x.owned)) {
        this.completedLines.add(key);
        cells.forEach(x => { x.inBingoLine = true; });
        newly.push(key);
      }
    }
    return newly;
  }

  triggerVictory() {
    if (this.phase === 'victory') return;
    this.phase = 'victory';
    this.result = 'win';
    this.mouseDownL = false;
    this.hideLiveOverlays();
    document.getElementById('pause-modal')?.classList.add('hidden');
    document.getElementById('upgrade-modal')?.classList.add('hidden');
    document.getElementById('lowhp-vignette')?.classList.remove('active');
    document.body.classList.remove('playing-cursor');
    this.audio.setCombatActive(false);
    this.audio.playVictory();

    let isNewRecord = false;
    const diff = DIFFICULTIES[this.difficultyId];
    this.save.missions.firstClear = Math.max(1, this.save.missions.firstClear || 0);
    if (this.difficultyId === 'hard') this.save.missions.hardClear = Math.max(1, this.save.missions.hardClear || 0);
    if (diff.tracksSpeedrun) {
      const prev = this.save.bestTime[this.difficultyId];
      if (prev === null || this.elapsedSec < prev) {
        this.save.bestTime[this.difficultyId] = Number(this.elapsedSec.toFixed(2));
        isNewRecord = true;
      }
    }
    this.persistSave();
    this.showEndModal(true, isNewRecord);
  }

  triggerDefeat(killerName = '走私武装', weaponName = '火力压制') {
    if (this.phase === 'gameover') return;
    this.phase = 'gameover';
    this.player.action = 'DEAD';
    this.result = 'lose';
    this.mouseDownL = false;
    this.pendingDefeatTimer = 0;
    this.runStats.killer = killerName;
    this.runStats.killerWeapon = weaponName;
    this.hideLiveOverlays();
    document.getElementById('pause-modal')?.classList.add('hidden');
    document.getElementById('upgrade-modal')?.classList.add('hidden');
    document.getElementById('lowhp-vignette')?.classList.remove('active');
    document.body.classList.remove('playing-cursor');
    this.audio.setCombatActive(false);
    this.audio.playDefeat();
    this.showEndModal(false, false);
  }

  showEndModal(won, isNewRecord) {
    document.getElementById('end-kicker').textContent = won ? '行动完成' : '行动中止';
    document.getElementById('end-title').textContent = won ? '港口肃清' : '突击受挫';
    document.getElementById('end-killer').textContent = won
      ? `${DIFFICULTIES[this.difficultyId].label}难度 · 全四区突破`
      : `致命来源：${this.runStats.killer} · ${this.runStats.killerWeapon}`;

    const acc = this.runStats.shotsFired > 0
      ? `${Math.min(100, Math.round((this.runStats.shotsHit / this.runStats.shotsFired) * 100))}%`
      : '--';

    document.getElementById('end-stats').innerHTML = `
      <div class="stat-tile"><small>耗时</small><strong>${formatTime(this.elapsedSec)}</strong></div>
      <div class="stat-tile"><small>击杀</small><strong>${this.runStats.kills}</strong></div>
      <div class="stat-tile"><small>命中率</small><strong>${acc}</strong></div>
      <div class="stat-tile"><small>暴击</small><strong>${this.runStats.crits}</strong></div>
      <div class="stat-tile"><small>总伤害</small><strong>${this.runStats.totalDamage}</strong></div>
      <div class="stat-tile"><small>连线激能</small><strong>${this.completedLines.size}</strong></div>
    `;

    const perksEl = document.getElementById('end-perks');
    if (perksEl) {
      const allPerks = [...BASE_UPGRADES, ...BINGO_BONUSES].filter(u => this.ownedUpgrades.has(u.id));
      perksEl.innerHTML = allPerks.map(u => `<span class="bonus-chip">${getUpgradeIcon(u.id)}<span>${u.title}</span></span>`).join('');
    }

    document.getElementById('end-record-badge').classList.toggle('hidden', !isNewRecord);
    document.getElementById('btn-end-zone-retry').classList.toggle('hidden', won || !DIFFICULTIES[this.difficultyId].allowZoneRetry);
    document.getElementById('end-modal').classList.remove('hidden');
  }

  returnToMenu() {
    this.phase = 'title';
    this.result = null;
    this.mouseDownL = false;
    this.pendingUpgradeOffers = 0;
    this.slowMoTimer = 0;
    this.slowMoScale = 1.0;
    this.pendingVictoryTimer = 0;
    this.pendingDefeatTimer = 0;
    this.hideLiveOverlays();
    document.getElementById('lowhp-vignette')?.classList.remove('active');
    this.player.hitFlash = 0;
    this.player.deathProgress = 0;
    for (const m of this.playerVisual.mats) {
      m.emissive.setHex(m.userData?.baseEmissiveHex ?? 0x000000);
      m.emissiveIntensity = m.userData?.baseEmissiveIntensity ?? 0;
    }
    this.playerVisual.bodyPivot.rotation.set(0, 0, 0);
    this.playerVisual.bodyPivot.position.set(0, 0, 0);
    this.playerVisual.bodyPivot.scale.set(1, 1, 1);
    this.playerVisual.setWeaponModel(WEAPONS[this.starterId]?.modelType || 'pistol');
    this.audio.setBossMode(false);
    this.audio.setCombatActive(false);
    document.body.classList.remove('playing-cursor');
    document.getElementById('hud-root').classList.add('hidden');
    document.getElementById('pause-modal').classList.add('hidden');
    document.getElementById('end-modal').classList.add('hidden');
    document.getElementById('upgrade-modal').classList.add('hidden');
    document.getElementById('card').classList.remove('hidden');
    this.buildTitleDiorama();
    this.refreshTitleUI();
  }

  stepSimulation(dt) {
    this.tick++;

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) document.getElementById('banner').classList.add('hidden');
    }
    if (this.radioToastTimer > 0) {
      this.radioToastTimer -= dt;
      if (this.radioToastTimer <= 0) document.getElementById('radio-toast')?.classList.add('hidden');
    }
    if (this.multiKillTimer > 0) {
      this.multiKillTimer -= dt;
      if (this.multiKillTimer <= 0) this.multiKillCount = 0;
    }

    // 慢动作终结与 Boss 连锁殉爆 / 战败倒地演出
    let simDt = dt;
    if (this.slowMoTimer > 0) {
      this.slowMoTimer -= dt;
      simDt = dt * this.slowMoScale;
      if (this.slowMoTimer <= 0) this.slowMoScale = 1.0;
    }
    if (this.bossDeathFxTimer > 0) {
      this.bossDeathFxTimer -= dt;
      if (this.bossDeathPos && this.tick % 9 === 0) {
        const bx = this.bossDeathPos.x + (this.combatRng() - 0.5) * 3.8;
        const bz = this.bossDeathPos.z + (this.combatRng() - 0.5) * 3.8;
        this.vfx.play('sparks', { position: [bx, 1.1, bz], count: 16 });
        this.vfx.play('ring', { position: [bx, 0.5, bz], count: 1 });
        this.audio.playExplosion(false);
        this.triggerShake(0.20, 1.5);
      }
    }
    if (this.pendingVictoryTimer > 0) {
      this.pendingVictoryTimer -= dt;
      if (this.pendingVictoryTimer <= 0) {
        this.triggerVictory();
        return;
      }
    }
    if (this.pendingDefeatTimer > 0) {
      this.player.deathProgress = Math.min(1, (this.player.deathProgress || 0) + dt * 2.0);
      this.pendingDefeatTimer -= dt;
      if (this.pendingDefeatTimer <= 0) {
        const info = this.pendingDefeatInfo || {};
        this.triggerDefeat(info.killerName || '走私武装', info.weaponName || '火力压制');
        return;
      }
    }

    if (this.chopper && this.chopperFlyTimer > 0) {
      this.chopperFlyTimer -= dt;
      this.chopper.mainRotor.rotation.y += dt * 30;
      this.chopper.root.position.x -= dt * 5.2;
      this.chopper.root.position.y += dt * 2.2;
      this.chopper.root.position.z -= dt * 4.5;
      if (this.chopperFlyTimer <= 0) {
        this.dynamicGroup.remove(this.chopper.root);
        this.chopper = null;
      }
    }

    if (this.phase === 'gameover') {
      this.player.deathProgress = Math.min(1, (this.player.deathProgress || 0) + dt * 2.2);
      return;
    }
    if (this.phase !== 'playing') return;

    if (this.pendingUpgradeOffers > 0) {
      this.pendingUpgradeOffers--;
      this.openUpgradeModal();
      return;
    }

    this.elapsedSec += dt;
    this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - dt);
    for (let i = this.damageArcs.length - 1; i >= 0; i--) {
      this.damageArcs[i].life -= dt;
      if (this.damageArcs[i].life <= 0) this.damageArcs.splice(i, 1);
    }
    if (this.hitstopTimer > 0) { this.hitstopTimer -= dt; return; }

    this.updatePlayer(simDt);
    this.updateParachutes(simDt);
    this.updateEnemies(simDt);
    this.updateProjectiles(simDt);
    this.updateGrenades(simDt);
    this.updateDamageFields(simDt);
    this.updateExplosionFx(simDt);
    this.updateSmokeClouds(simDt);
    this.updateEventRooms(simDt);
    this.updatePickups(simDt);
    this.updateShells(simDt);
    this.updateBossLockdownZone(simDt);
    this.updateCamera(dt);
  }

  updateEventRooms(dt) {
    const t = performance.now() * 0.001;
    for (const st of this.marketStalls || []) {
      if (!st.purchased && st.vis?.display) {
        st.vis.display.rotation.y += dt * 1.45;
        st.vis.display.position.y = 1.16 + Math.sin(t * 3.0 + st.worldX) * 0.07;
      }
    }
    let activeRescue = null;
    for (const rb of this.rescueBeacons || []) {
      if (rb.vis?.orb) {
        rb.vis.orb.position.y = 2.18 + Math.sin(t * 4.2) * 0.08;
        rb.vis.ring.rotation.z += dt * (rb.active ? 3.2 : 1.0);
        const pulse = rb.active ? (0.95 + Math.sin(t * 10) * 0.14) : 1.0;
        rb.vis.ring.scale.setScalar(pulse);
      }
      if (!rb.active || rb.completed) continue;
      activeRescue = rb;
      rb.remaining = Math.max(0, rb.remaining - dt);
      if (!rb.wave2Sent && rb.remaining <= rb.duration * 0.5) {
        rb.wave2Sent = true;
        this.audio.playParachuteWind();
        this.showRadioToast('第二波拦截伞兵抵达', 1.8);
        for (const w of rb.wave2 || []) this.spawnParachuteDrop(w.type, w.worldX, w.worldZ, rb.roomIndex);
      }
      if (rb.remaining <= 0) {
        rb.active = false;
        rb.completed = true;
        if (rb.vis?.orbMat) rb.vis.orbMat.color.setRGB(0.4, 2.5, 1.1);
        if (rb.vis?.ringMat) rb.vis.ringMat.color.setRGB(0.4, 2.5, 1.1);
        this.audio.playBingo();
        this.player.chips = (this.player.chips || 0) + 35;
        const wid = DROP_RIFLE_IDS[Math.floor(this.combatRng() * DROP_RIFLE_IDS.length)];
        this.spawnPickup('weapon', rb.worldX + 1.1, rb.worldZ + 0.6, rb.roomIndex, wid);
        this.spawnPickup('adrenaline', rb.worldX - 1.1, rb.worldZ + 0.6, rb.roomIndex);
        this.pendingUpgradeOffers = (this.pendingUpgradeOffers || 0) + 1;
        this.showBanner('救援信号送达', '+35 筹码 · 军械与矩阵模块就绪', 2.2);
        this.bus?.emit('rescue:complete', { id: rb.id, chips: this.player.chips });
      }
    }
    const rescueBar = document.getElementById('rescue-bar');
    if (rescueBar) {
      if (activeRescue) {
        rescueBar.classList.remove('hidden');
        const pct = clamp((1 - activeRescue.remaining / activeRescue.duration) * 100, 0, 100);
        const fill = document.getElementById('rescue-fill');
        const txt = document.getElementById('rescue-timer');
        if (fill) fill.style.width = `${pct}%`;
        if (txt) txt.textContent = `${activeRescue.remaining.toFixed(1)}s`;
      } else {
        rescueBar.classList.add('hidden');
      }
    }
  }

  updatePlayer(dt) {
    const p = this.player;
    p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    p.rollCooldown = Math.max(0, p.rollCooldown - dt);
    p.meleeCooldown = Math.max(0, p.meleeCooldown - dt);
    p.meleeTimer = Math.max(0, p.meleeTimer - dt);
    p.momentumTimer = Math.max(0, p.momentumTimer - dt);
    p.luckyPanCd = Math.max(0, p.luckyPanCd - dt);
    p.hitFlash = Math.max(0, p.hitFlash - dt);
    p.muzzleTimer = Math.max(0, p.muzzleTimer - dt);
    p.swapTimer = Math.max(0, (p.swapTimer || 0) - dt);
    p.adrenalineTimer = Math.max(0, (p.adrenalineTimer || 0) - dt);
    p.recoilKick = Math.max(0, (p.recoilKick || 0) - dt * 5.2);
    p.idleNoAttackSec += dt;
    if (p.action === 'DEAD') return;

    if (p.grenadeCount < GRENADE_SPEC.maxCarried) {
      p.grenadeRegenTimer -= dt;
      if (p.grenadeRegenTimer <= 0) p.grenadeCount = GRENADE_SPEC.maxCarried;
    }

    if (this.rollBuffer > 0) {
      this.rollBuffer -= dt;
      if (p.rollCooldown <= 0 && p.action === 'FREE') { this.rollBuffer = 0; this.triggerRoll(); }
    }
    if (this.meleeBuffer > 0) {
      this.meleeBuffer -= dt;
      if (p.meleeCooldown <= 0 && p.action === 'FREE') { this.meleeBuffer = 0; this.triggerMelee(false); }
    }

    if (p.reloading) {
      p.reloadElapsed += dt;
      if (p.reloadElapsed >= p.reloadDuration) this.finishReload(false);
    }

    this.updateMouseWorld();
    const aimDx = this.mouseWorld.x - p.x;
    const aimDz = this.mouseWorld.z - p.z;
    if (Math.hypot(aimDx, aimDz) > 0.1) p.yaw = Math.atan2(aimDx, aimDz);

    if (this.grenadeHolding && p.grenadeCount > 0) {
      this.grenadeCharge = Math.min(1, this.grenadeCharge + dt * 1.45);
      const isLong = this.grenadeCharge >= 0.25;
      const dist = Math.hypot(aimDx, aimDz) || 1;
      const clampDist = clamp(dist, 2.2, isLong ? 14.0 : 6.8);
      const tx = p.x + (aimDx / dist) * clampDist;
      const tz = p.z + (aimDz / dist) * clampDist;
      this.grenadeIndicator.position.set(tx, 0.09, tz);
      this.grenadeIndicator.scale.setScalar(GRENADE_SPEC.radius * 2);
      this.grenadeIndicator.visible = true;
      if (this.grenadeArcLine) {
        const posAttr = this.grenadeArcLine.geometry.attributes.position;
        const pts = posAttr.count;
        for (let i = 0; i < pts; i++) {
          const t = i / (pts - 1);
          const ax = p.x + (tx - p.x) * t;
          const az = p.z + (tz - p.z) * t;
          const ay = 1.15 * (1 - t) + 0.12 * t + Math.sin(t * Math.PI) * (isLong ? 3.5 : 2.1);
          posAttr.setXYZ(i, ax, ay, az);
        }
        posAttr.needsUpdate = true;
        this.grenadeArcLine.computeLineDistances();
        this.grenadeArcLine.visible = true;
      }
    } else {
      this.grenadeIndicator.visible = false;
      if (this.grenadeArcLine) this.grenadeArcLine.visible = false;
    }

    // 带启停重量感惯性的战术移动（5.2 m/s 基础 + 1.50x 紧实翻滚 + 肾上腺素加速）
    let speed = this.tuningValues.playerSpeed;
    if (p.momentumTimer > 0 && this.ownedUpgrades.has('Momentum')) speed *= 1.35;
    if ((p.adrenalineTimer || 0) > 0) speed *= ADRENALINE_SPEC.speedMult;

    let targetVx = 0, targetVz = 0;
    if (p.action === 'ROLLING') {
      p.rollTimer -= dt;
      const prog = clamp(1 - p.rollTimer / p.rollDuration, 0, 1);
      // 两段式翻滚速度曲线：前 62% 低姿飞扑高爆发躲弹，后 38% 接地翻起稳减速
      const rollSpeed = speed * (prog < 0.62 ? 1.65 : 0.95);
      targetVx = p.rollDirX * rollSpeed;
      targetVz = p.rollDirZ * rollSpeed;
      p.vx = targetVx;
      p.vz = targetVz;
      if (prog >= 0.66 && !p.rollLandedDust) {
        p.rollLandedDust = true;
        this.vfx.play('smoke', { position: [p.x, 0.14, p.z], count: 7 });
      }
      if (p.rollTimer <= 0) {
        p.action = 'FREE';
        if (this.ownedUpgrades.has('Momentum')) p.momentumTimer = 0.8;
      }
    } else {
      let ix = 0, iz = 0;
      if (this.keys.has('w') || this.keys.has('arrowup')) iz -= 1;
      if (this.keys.has('s') || this.keys.has('arrowdown')) iz += 1;
      if (this.keys.has('a') || this.keys.has('arrowleft')) ix -= 1;
      if (this.keys.has('d') || this.keys.has('arrowright')) ix += 1;
      const len = Math.hypot(ix, iz);
      if (len > 0.01) {
        targetVx = (ix / len) * speed;
        targetVz = (iz / len) * speed;
      }
      // 柔和而利落的加减速（~0.06s 响应，告别无重量滑冰）
      const accel = len > 0.01 ? 18 : 15;
      const alpha = Math.min(1, dt * accel);
      p.vx += (targetVx - p.vx) * alpha;
      p.vz += (targetVz - p.vz) * alpha;
      if (Math.hypot(p.vx, p.vz) > 0.4) p.walkCycle += dt * 10.5;
    }

    const moved = this.resolveCircleMove(p.x, p.z, p.vx * dt, p.vz * dt, p.radius);
    const stepLen = Math.hypot(moved.x - p.x, moved.z - p.z);
    p.x = moved.x;
    p.z = moved.z;

    if (p.action === 'FREE' && stepLen > 0.004) {
      this.footstepAccum += stepLen;
      if (this.footstepAccum >= 1.55) {
        this.footstepAccum = 0;
        this.audio.playFootstep(this.layout?.zone?.id || 'yard');
      }
    } else if (p.action === 'ROLLING' && this.tick % 4 === 0) {
      this.vfx.play('smoke', { position: [p.x, 0.12, p.z], count: 2 });
    }

    const curSpd = Math.hypot(p.vx, p.vz);
    const wCfg = this.currentWeaponCfg();
    if (wCfg) {
      if (curSpd > wCfg.moveSpreadThreshold) p.moveSpread = Math.min(wCfg.maxMoveSpread, p.moveSpread + wCfg.moveSpreadInc * dt);
      else p.moveSpread = Math.max(0, p.moveSpread - wCfg.moveSpreadDamp * dt);
      p.recoilHeat = Math.max(0, p.recoilHeat - (wCfg.recoilCooldown * 0.08) * dt);
    }

    if (this.mouseDownL && p.action === 'FREE') {
      if (wCfg && wCfg.actionType === 'AUTO') {
        p.continuousFireSec += dt;
        this.tryFirePlayer();
      }
    } else {
      p.continuousFireSec = Math.max(0, p.continuousFireSec - dt * 2.5);
      if (p.recoilHeat < 0.05) p.recoilIndex = 0;
    }

    const rIdx = this.getRoomAt(p.x, p.z);
    if (rIdx >= 0 && rIdx !== this.activeRoomIndex) {
      const targetRoom = this.layout?.rooms[rIdx];
      // 门框北侧走廊已归属目标房，越过闸门线 (-0.25m) 立即进入房间并落闸开战，彻底消除 1m 灰色死区
      if (!targetRoom?.gateIn || p.z < targetRoom.gateIn.worldZ - 0.25) {
        this.enterRoom(rIdx);
      }
    }

    if (this.layout?.exitPortal?.active && !this.zoneTransitioning) {
      const ep = this.layout.exitPortal;
      if (Math.hypot(p.x - ep.worldX, p.z - ep.worldZ) < 1.9 && this.zoneIndex + 1 < ZONES.length) {
        this.transitionToZone(this.zoneIndex + 1);
      }
    }
  }

  updateEnemies(dt) {
    const diff = DIFFICULTIES[this.difficultyId];
    const maxFireSlots = this.difficultyId === 'hard' ? 3 : 2;
    const isBlockedFn = (tx, ty) => this.isBlockedTile(tx, ty);
    const hasLOSFn = (x0, z0, x1, z1) => this.hasLineOfSight(x0, z0, x1, z1);

    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.alertShowTimer = Math.max(0, (e.alertShowTimer || 0) - dt);

      if (e.burnTimer > 0) {
        e.burnTimer -= dt;
        e.burnTick -= dt;
        if (e.burnTick <= 0) {
          e.burnTick = 0.5;
          this.damageEnemy(e, 14, false, false, 0, 0, true);
          if (!e.alive) continue;
        }
      }

      if (e.stunTimer > 0) { e.stunTimer -= dt; e.vx = 0; e.vz = 0; continue; }
      const slowMult = e.slowTimer > 0 ? 0.7 : 1.0;
      if (e.slowTimer > 0) e.slowTimer -= dt;

      const dx = this.player.x - e.x;
      const dz = this.player.z - e.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const eRoom = this.layout?.rooms[e.roomIndex];
      const inSameRoom = e.roomIndex === this.activeRoomIndex;
      const canEngage = eRoom?.state !== 'UNVISITED' || e.aiState >= 3;
      const canSee = canEngage && (inSameRoom || e.aiState >= 2) && dist <= e.cfg.sightRange && this.hasLineOfSight(e.x, e.z, this.player.x, this.player.z);

      if (canSee) {
        e.lastSeenX = this.player.x; e.lastSeenZ = this.player.z;
        e.hasLastSeen = true; e.aggro = 1.0; e.aiState = 3;
      } else if (e.aiState === 3) {
        e.aiState = 2;
      } else if (e.aiState >= 1) {
        e.aggro = Math.max(0, e.aggro - dt * 0.12);
        if (e.aggro <= 0) { e.aiState = 0; e.hasLastSeen = false; }
      }

      // 错峰唤醒反应延迟（显示头顶 "!" 并平滑转身发现玩家，杜绝进房瞬间齐射）
      if (e.alertDelay > 0) {
        e.alertDelay -= dt;
        e.vx = 0; e.vz = 0;
        e.yaw = turnToward(e.yaw, Math.atan2(dx, dz), dt * 6.5);
        continue;
      }

      if (e.aiState === 0) {
        const wp = e.waypoints[e.wpIndex % e.waypoints.length];
        const wdx = wp.x - e.x, wdz = wp.z - e.z, wd = Math.hypot(wdx, wdz);
        if (wd > 0.4) {
          const spd = e.cfg.speed * 0.45 * diff.enemyMoveSpeedMult * slowMult;
          e.vx = (wdx / wd) * spd; e.vz = (wdz / wd) * spd;
          const m = this.resolveCircleMove(e.x, e.z, e.vx * dt, e.vz * dt, e.cfg.radius);
          e.x = m.x; e.z = m.z;
          e.yaw = turnToward(e.yaw, Math.atan2(wdx, wdz), dt * 5.5);
          e.walkCycle += dt * 5.5;
        } else {
          e.vx = 0; e.vz = 0;
          e.wpWait -= dt;
          if (e.wpWait <= 0) { e.wpIndex = (e.wpIndex + 1) % e.waypoints.length; e.wpWait = 1.1; }
        }
        continue;
      }

      if (e.cfg.isBoss) {
        if (e.vis?.bossRotors?.length) {
          const spinSpd = e.bossWindupTimer > 0 || e.burstRemaining > 0 ? 18 : 4.5;
          for (const rot of e.vis.bossRotors) rot.rotation.z += dt * spinSpd;
        }
        this.updateBossAI(e, dt, dx, dz, dist, diff, slowMult, isBlockedFn);
        continue;
      }

      // 自爆无人机：网格 A* 绕过集装箱追踪 + 贴近 2.35m 时先亮红圈蓄力 0.55s 再引爆
      if (e.cfg.kamikaze) {
        e.yaw = turnToward(e.yaw, Math.atan2(dx, dz), dt * 9.0);
        if (e.armingTimer > 0) {
          e.armingTimer -= dt;
          const creep = e.cfg.speed * 0.35 * diff.enemyMoveSpeedMult * slowMult;
          const m = this.resolveCircleMove(e.x, e.z, (dx / dist) * creep * dt, (dz / dist) * creep * dt, e.cfg.radius);
          e.x = m.x; e.z = m.z;
          if (e.armingTimer <= 0) {
            e.alive = false;
            this.dynamicGroup.remove(e.vis.root);
            this.explodeAt(e.x, e.z, e.cfg.explosionRadius, e.cfg.damage, false, false, false, false);
            this.checkRoomClear(e.roomIndex);
          }
          continue;
        }
        if (dist <= 2.35) {
          e.armingTimer = 0.55;
          this.audio.playLaserLock();
          continue;
        }
        e.repathTimer -= dt;
        if (e.repathTimer <= 0) {
          e.repathTimer = 0.42;
          e.path = findGridPath(
            this.layout,
            this.worldToTileX(e.x), this.worldToTileY(e.z),
            this.worldToTileX(this.player.x), this.worldToTileY(this.player.z),
            isBlockedFn, 220
          );
        }
        let dirX = dx / dist, dirZ = dz / dist;
        if (e.path?.length > 0) {
          const nxt = e.path[0];
          const ndx = nxt.x - e.x, ndz = nxt.z - e.z, nd = Math.hypot(ndx, ndz);
          if (nd < 0.65) e.path.shift();
          else { dirX = ndx / nd; dirZ = ndz / nd; }
        }
        const spd = e.cfg.speed * diff.enemyMoveSpeedMult * slowMult;
        const sep = computeSeparationForce(e, this.enemies, 1.45);
        e.vx = dirX * spd + sep.x * 1.4;
        e.vz = dirZ * spd + sep.z * 1.4;
        const m = this.resolveCircleMove(e.x, e.z, e.vx * dt, e.vz * dt, e.cfg.radius);
        e.x = m.x; e.z = m.z;
        e.walkCycle += dt * 7.5;
        continue;
      }

      if (e.cfg.isLaserSniper) { this.updateSniperAI(e, dt, dx, dz, dist, canSee, diff, slowMult, isBlockedFn, hasLOSFn); continue; }

      // === 普通战术兵种：EQS 掩体/侧翼选点 + 8向无切角 A* 寻路 + Boids 队形分散 ===
      e.tacticalTimer -= dt;
      if (e.tacticalTimer <= 0 || !e.tacticalTarget) {
        e.tacticalTimer = 0.95 + this.combatRng() * 0.45;
        e.tacticalTarget = chooseTacticalPosition({
          layout: this.layout,
          enemy: e,
          player: this.player,
          allies: this.enemies,
          hasLOSFn,
          isBlockedFn,
          rng: this.combatRng,
        });
      }

      const goalX = e.tacticalTarget ? e.tacticalTarget.x : (canSee ? this.player.x : e.lastSeenX);
      const goalZ = e.tacticalTarget ? e.tacticalTarget.z : (canSee ? this.player.z : e.lastSeenZ);

      e.repathTimer -= dt;
      if (e.repathTimer <= 0) {
        e.repathTimer = 0.45 + this.combatRng() * 0.2;
        e.path = findGridPath(
          this.layout,
          this.worldToTileX(e.x), this.worldToTileY(e.z),
          this.worldToTileX(goalX), this.worldToTileY(goalZ),
          isBlockedFn, 260
        );
      }

      const moveSpd = e.cfg.speed * diff.enemyMoveSpeedMult * slowMult;
      let vx = 0, vz = 0;
      const goalDist = Math.hypot(goalX - e.x, goalZ - e.z);
      if (e.windupTimer > 0) {
        // 举枪瞄准前摇期间稳步微调，方便玩家辨识出枪节奏
        vx = 0; vz = 0;
      } else if (goalDist > 0.75) {
        let stepX = goalX, stepZ = goalZ;
        if (e.path?.length > 0) {
          const wp = e.path[0];
          if (Math.hypot(wp.x - e.x, wp.z - e.z) < 0.62) e.path.shift();
          if (e.path.length > 0) { stepX = e.path[0].x; stepZ = e.path[0].z; }
        }
        const sdx = stepX - e.x, sdz = stepZ - e.z, sd = Math.hypot(sdx, sdz) || 0.001;
        vx = (sdx / sd) * moveSpd;
        vz = (sdz / sd) * moveSpd;
      } else if (canSee) {
        // 占住掩体位后做小幅战术探头横移
        e.strafeTimer -= dt;
        if (e.strafeTimer <= 0) { e.strafeDir *= -1; e.strafeTimer = 1.2 + this.combatRng() * 1.2; }
        vx = (-dz / dist) * moveSpd * 0.45 * e.strafeDir;
        vz = (dx / dist) * moveSpd * 0.45 * e.strafeDir;
      }

      const sep = computeSeparationForce(e, this.enemies, 1.65);
      vx += sep.x * 1.8;
      vz += sep.z * 1.8;
      e.vx = vx; e.vz = vz;

      const moved = this.resolveCircleMove(e.x, e.z, vx * dt, vz * dt, e.cfg.radius);
      e.x = moved.x; e.z = moved.z;
      const moveMag = Math.hypot(vx, vz);
      if (moveMag > 0.35) e.walkCycle += dt * 7.5;

      // 视线可达或即将开火时面向玩家，绕路期间平滑转向行进方向
      const desiredYaw = (canSee || e.windupTimer > 0) ? Math.atan2(dx, dz) : (moveMag > 0.4 ? Math.atan2(vx, vz) : e.yaw);
      e.yaw = turnToward(e.yaw, desiredYaw, dt * 8.0);

      // === 并发开火配额 + 0.35s 枪口闪光蓄力预警 ===
      if (e.windupTimer > 0) {
        e.windupTimer -= dt;
        if (e.windupTimer <= 0) {
          if (e.pendingAttackKind === 'grenade') {
            this.spawnGrenade({
              owner: 'enemy',
              killerName: e.cfg.name,
              weaponName: e.cfg.weaponName,
              startX: e.x,
              startZ: e.z,
              targetX: this.player.x + this.player.vx * 0.32,
              targetZ: this.player.z + this.player.vz * 0.32,
              flightTime: 1.05,
              damage: e.cfg.damage,
              radius: 3.4,
              spawnsFire: Boolean(e.cfg.spawnsFire),
              appliesStun: false,
            });
            e.fireCd = e.cfg.burstCooldown * diff.enemyAttackCooldownMult;
            this.fireSlots.release(e.id);
          } else {
            e.burstLeft = e.cfg.burstCount || 1;
            this.fireEnemyWeapon(e, dx, dz);
            e.burstLeft--;
            e.fireCd = e.burstLeft > 0 ? (e.cfg.fireRate / diff.enemyFireRateMult) : (e.cfg.burstCooldown * diff.enemyAttackCooldownMult);
            if (e.burstLeft <= 0) this.fireSlots.release(e.id);
          }
          e.pendingAttackKind = null;
        }
        continue;
      }

      // 连射后续发直接打出
      if (e.burstLeft > 0 && canSee) {
        e.fireCd -= dt * diff.enemyFireRateMult * slowMult;
        if (e.fireCd <= 0) {
          this.fireEnemyWeapon(e, dx, dz);
          e.burstLeft--;
          e.fireCd = e.burstLeft > 0 ? (e.cfg.fireRate / diff.enemyFireRateMult) : (e.cfg.burstCooldown * diff.enemyAttackCooldownMult);
          if (e.burstLeft <= 0) this.fireSlots.release(e.id);
        }
        continue;
      }

      const canThrowOverCover = e.cfg.throwsGrenade && dist >= 5.5 && dist <= 15.0;
      if (canSee || canThrowOverCover) {
        e.fireCd -= dt * diff.enemyFireRateMult * slowMult;
        if (e.fireCd <= 0) {
          if (this.fireSlots.requestSlot(e.id, this.elapsedSec, maxFireSlots, 1.35)) {
            e.windupTimer = 0.35;
            e.pendingAttackKind = e.cfg.throwsGrenade ? 'grenade' : 'gun';
          } else {
            // 暂未拿到开火配额，短延迟后重试（期间继续侧移包抄）
            e.fireCd = 0.35;
          }
        }
      }
    }
  }

  fireEnemyWeapon(e, dx, dz) {
    const pellets = e.cfg.pellets || 1;
    const baseAng = Math.atan2(dx, dz);
    this.audio.playShot(pellets > 1 ? 'shotgun' : 'smg', true);
    for (let i = 0; i < pellets; i++) {
      let spread = (this.combatRng() - 0.5) * 0.07;
      if (pellets > 1) spread = (((i / (pellets - 1)) - 0.5) * (e.cfg.spreadDeg || 24) * Math.PI) / 180;
      const ang = baseAng + spread;
      const spd = e.cfg.bulletSpeed || 22;
      this.spawnProjectile({
        owner: 'enemy',
        killerName: e.cfg.name,
        weaponName: e.cfg.weaponName,
        x: e.x + Math.sin(ang) * 0.85,
        z: e.z + Math.cos(ang) * 0.85,
        vx: Math.sin(ang) * spd,
        vz: Math.cos(ang) * spd,
        damage: e.cfg.damage,
        maxDist: 26,
        color: 0xff5a36,
      });
    }
  }

  updateSniperAI(e, dt, dx, dz, dist, canSee, diff, slowMult, isBlockedFn, hasLOSFn) {
    if (e.sniperPhase === 'IDLE') {
      // 狙击手若被掩体遮挡或离玩家太近，通过 EQS+A* 自动转场至远端高视野狙击角
      if (!canSee || dist < 9.0) {
        e.tacticalTimer -= dt;
        if (e.tacticalTimer <= 0 || !e.tacticalTarget) {
          e.tacticalTimer = 1.2;
          e.tacticalTarget = chooseTacticalPosition({
            layout: this.layout, enemy: e, player: this.player, allies: this.enemies,
            hasLOSFn, isBlockedFn, rng: this.combatRng,
          });
        }
        if (e.tacticalTarget) {
          e.repathTimer -= dt;
          if (e.repathTimer <= 0) {
            e.repathTimer = 0.55;
            e.path = findGridPath(
              this.layout,
              this.worldToTileX(e.x), this.worldToTileY(e.z),
              this.worldToTileX(e.tacticalTarget.x), this.worldToTileY(e.tacticalTarget.z),
              isBlockedFn, 220
            );
          }
          const wp = e.path?.[0] || e.tacticalTarget;
          const wdx = wp.x - e.x, wdz = wp.z - e.z, wd = Math.hypot(wdx, wdz);
          if (wd > 0.6) {
            const spd = e.cfg.speed * diff.enemyMoveSpeedMult * slowMult;
            e.vx = (wdx / wd) * spd; e.vz = (wdz / wd) * spd;
            const m = this.resolveCircleMove(e.x, e.z, e.vx * dt, e.vz * dt, e.cfg.radius);
            e.x = m.x; e.z = m.z;
            e.walkCycle += dt * 6.5;
          } else if (e.path?.length) e.path.shift();
        }
      } else {
        e.vx = 0; e.vz = 0;
      }

      e.yaw = turnToward(e.yaw, Math.atan2(dx, dz), dt * 7.0);
      e.fireCd -= dt * diff.enemyFireRateMult * slowMult;
      if (canSee && e.fireCd <= 0) {
        e.sniperPhase = 'AIM';
        e.sniperTimer = e.cfg.aimDuration;
        if (!e.sniperLaserMesh) {
          const lGeo = new THREE.BoxGeometry(0.055, 0.055, 24);
          lGeo.translate(0, 0, 12);
          e.sniperLaserMesh = new THREE.Mesh(lGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.22, 0.42), transparent: true, opacity: 0.82, toneMapped: false }));
          this.dynamicGroup.add(e.sniperLaserMesh);
        }
        if (!e.sniperDotMesh) {
          e.sniperDotMesh = new THREE.Mesh(
            new THREE.SphereGeometry(0.16, 10, 8),
            new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.25, 0.42), toneMapped: false })
          );
          this.dynamicGroup.add(e.sniperDotMesh);
        }
        e.sniperLaserMesh.visible = true;
        e.sniperDotMesh.visible = true;
      }
    } else if (e.sniperPhase === 'AIM') {
      e.vx = 0; e.vz = 0;
      e.yaw = turnToward(e.yaw, Math.atan2(dx, dz), dt * 6.0);
      e.sniperDirX = Math.sin(e.yaw); e.sniperDirZ = Math.cos(e.yaw);
      const beamLen = this.raycastWallDistance(e.x, e.z, e.sniperDirX, e.sniperDirZ, 24);
      e.sniperLaserMesh.position.set(e.x, 1.12, e.z);
      e.sniperLaserMesh.rotation.y = e.yaw;
      e.sniperLaserMesh.scale.z = Math.max(0.05, beamLen / 24);
      e.sniperLaserMesh.material.color.setHex(0xf43f5e);
      if (e.sniperDotMesh) {
        e.sniperDotMesh.position.set(e.x + e.sniperDirX * beamLen, 1.12, e.z + e.sniperDirZ * beamLen);
        e.sniperDotMesh.scale.setScalar(0.85);
      }
      e.sniperTimer -= dt;
      if (e.sniperTimer <= 0) { e.sniperPhase = 'LOCK'; e.sniperTimer = e.cfg.lockDuration; this.audio.playLaserLock(); }
    } else if (e.sniperPhase === 'LOCK') {
      e.vx = 0; e.vz = 0;
      const beamLen = this.raycastWallDistance(e.x, e.z, e.sniperDirX, e.sniperDirZ, 24);
      e.sniperLaserMesh.position.set(e.x, 1.12, e.z);
      e.sniperLaserMesh.scale.z = Math.max(0.05, beamLen / 24);
      const flash = Math.floor(this.tick / 3) % 2 === 0;
      e.sniperLaserMesh.material.color.setHex(flash ? 0xffffff : 0xff1e42);
      if (e.sniperDotMesh) {
        e.sniperDotMesh.position.set(e.x + e.sniperDirX * beamLen, 1.12, e.z + e.sniperDirZ * beamLen);
        e.sniperDotMesh.scale.setScalar(flash ? 1.45 : 0.95);
      }
      e.sniperTimer -= dt;
      if (e.sniperTimer <= 0) {
        e.sniperPhase = 'IDLE';
        e.sniperLaserMesh.visible = false;
        if (e.sniperDotMesh) e.sniperDotMesh.visible = false;
        e.fireCd = e.cfg.burstCooldown * diff.enemyAttackCooldownMult;
        this.audio.playShot('sniper', true);
        this.spawnProjectile({
          owner: 'enemy',
          killerName: e.cfg.name,
          weaponName: e.cfg.weaponName,
          x: e.x + e.sniperDirX * 0.9,
          z: e.z + e.sniperDirZ * 0.9,
          vx: e.sniperDirX * e.cfg.bulletSpeed,
          vz: e.sniperDirZ * e.cfg.bulletSpeed,
          damage: e.cfg.damage,
          maxDist: 32,
          color: 0xff2a55,
        });
      }
    }
  }

  updateBossAI(boss, dt, dx, dz, dist, diff, slowMult, isBlockedFn) {
    boss.yaw = turnToward(boss.yaw, Math.atan2(dx, dz), dt * 5.8);
    if (boss.bossDashTimer > 0) {
      boss.bossDashTimer -= dt;
      boss.vx = boss.bossDashVx; boss.vz = boss.bossDashVz;
      const m = this.resolveCircleMove(boss.x, boss.z, boss.bossDashVx * dt, boss.bossDashVz * dt, boss.cfg.radius);
      boss.x = m.x; boss.z = m.z;
      if (dist < boss.cfg.radius + this.player.radius + 0.45) {
        this.damagePlayer(45, boss.cfg.name, '铁锚重装冲锋');
        boss.bossDashTimer = 0;
      }
      return;
    }

    // Boss 同样使用网格 A* 绕过泊位四角集装箱推进，不再卡在掩体后原地踏步
    const spd = boss.cfg.speed * (boss.bossPhase === 2 ? 1.2 : 1.0) * diff.enemyMoveSpeedMult * slowMult;
    if (dist > 7.2 && boss.bossWindupTimer <= 0) {
      boss.repathTimer -= dt;
      if (boss.repathTimer <= 0) {
        boss.repathTimer = 0.45;
        boss.path = findGridPath(
          this.layout,
          this.worldToTileX(boss.x), this.worldToTileY(boss.z),
          this.worldToTileX(this.player.x), this.worldToTileY(this.player.z),
          isBlockedFn, 280
        );
      }
      let dirX = dx / dist, dirZ = dz / dist;
      if (boss.path?.length > 0) {
        const wp = boss.path[0];
        const wdx = wp.x - boss.x, wdz = wp.z - boss.z, wd = Math.hypot(wdx, wdz);
        if (wd < 0.85) boss.path.shift();
        else { dirX = wdx / wd; dirZ = wdz / wd; }
      }
      boss.vx = dirX * spd; boss.vz = dirZ * spd;
      const m = this.resolveCircleMove(boss.x, boss.z, boss.vx * dt, boss.vz * dt, boss.cfg.radius);
      boss.x = m.x; boss.z = m.z;
      boss.walkCycle += dt * 5.5;
    } else {
      boss.vx = 0; boss.vz = 0;
    }

    // Boss 招式 0.45s 枪口闪光前摇 + 冲锋地面红轨预告
    if (boss.bossWindupTimer > 0) {
      boss.bossWindupTimer -= dt;
      boss.windupTimer = boss.bossWindupTimer;
      if (this.bossDashLine) {
        if (boss.bossPendingPattern === 3) {
          this.bossDashLine.visible = true;
          this.bossDashLine.position.set(boss.x, 0.08, boss.z);
          this.bossDashLine.rotation.set(-Math.PI / 2, 0, Math.atan2(dx, dz) - Math.PI);
          this.bossDashLine.scale.set(1, 7.2, 1);
          this.bossDashLine.material.opacity = 0.38 + Math.sin(performance.now() * 0.03) * 0.22;
        } else {
          this.bossDashLine.visible = false;
        }
      }
      if (boss.bossWindupTimer > 0) return;

      if (this.bossDashLine) this.bossDashLine.visible = false;
      const pattern = boss.bossPendingPattern;
      boss.bossPendingPattern = -1;
      if (pattern === 0) {
        const count = boss.bossPhase === 2 ? 11 : 8;
        const arc = boss.bossPhase === 2 ? 1.15 : 0.85;
        const baseAng = Math.atan2(dx, dz);
        this.audio.playShot('lmg', true);
        for (let i = 0; i < count; i++) {
          const ang = baseAng + ((i / (count - 1)) - 0.5) * arc;
          this.spawnProjectile({
            owner: 'enemy',
            killerName: boss.cfg.name,
            weaponName: '双联重机炮',
            x: boss.x + Math.sin(ang) * 1.4,
            z: boss.z + Math.cos(ang) * 1.4,
            vx: Math.sin(ang) * 24,
            vz: Math.cos(ang) * 24,
            damage: 22,
            maxDist: 30,
            color: 0xff4228,
          });
        }
        boss.bossAttackTimer = boss.bossPhase === 2 ? 1.35 : 1.75;
      } else if (pattern === 1) {
        const count = boss.bossPhase === 2 ? 4 : 3;
        for (let i = 0; i < count; i++) {
          this.spawnGrenade({
            owner: 'enemy',
            killerName: boss.cfg.name,
            weaponName: boss.bossPhase === 2 ? '港湾迫击炮齐射' : '三连破片雷',
            startX: boss.x,
            startZ: boss.z,
            targetX: this.player.x + (this.combatRng() - 0.5) * 6.5,
            targetZ: this.player.z + (this.combatRng() - 0.5) * 6.5,
            flightTime: 1.05 + i * 0.18,
            damage: 48,
            radius: 3.6,
            spawnsFire: boss.bossPhase === 2,
            appliesStun: false,
          });
        }
        boss.bossAttackTimer = boss.bossPhase === 2 ? 2.1 : 2.5;
      } else if (pattern === 2) {
        boss.bossSummoned = true;
        this.audio.playParachuteWind();
        this.showRadioToast('铁锚统领呼叫空降增援', 2.2);
        const room = this.layout.rooms[boss.roomIndex];
        const rx = room.worldCx;
        const rz = this.layout.toWorldZ(room.y0 + 3);
        this.spawnParachuteDrop('raider', rx - 4, rz, boss.roomIndex);
        this.spawnParachuteDrop('drone', rx + 4, rz, boss.roomIndex);
        boss.bossAttackTimer = 1.7;
      } else {
        boss.bossDashTimer = 0.62;
        boss.bossDashVx = (dx / dist) * 11.2;
        boss.bossDashVz = (dz / dist) * 11.2;
        this.audio.playMelee(true);
        boss.bossAttackTimer = 1.9;
      }
      return;
    }

    boss.bossAttackTimer -= dt * diff.enemyFireRateMult * slowMult;
    if (boss.bossAttackTimer > 0) return;

    const rawPat = boss.bossAttackIdx++ % 3;
    if (rawPat === 2 && boss.bossPhase === 1 && !boss.bossSummoned && this.enemies.filter(x => x.alive).length <= 2) {
      boss.bossPendingPattern = 2;
    } else if (rawPat === 2) {
      boss.bossPendingPattern = 3;
    } else {
      boss.bossPendingPattern = rawPat;
    }
    boss.bossWindupTimer = 0.45;
    boss.windupTimer = 0.45;
    this.audio.playLaserLock();
  }

  updateBossLockdownZone(dt) {
    if (!this.bossZoneActive || !this.bossZoneRing) return;
    this.bossZoneRadius = Math.max(6.5, this.bossZoneRadius - dt * 0.32);
    this.bossZoneRing.scale.setScalar(this.bossZoneRadius);
    const d = Math.hypot(this.player.x - this.bossZoneCenter.x, this.player.z - this.bossZoneCenter.z);
    if (d > this.bossZoneRadius) {
      this.bossZoneTick -= dt;
      if (this.bossZoneTick <= 0) {
        this.bossZoneTick = 1.0;
        this.damagePlayer(10, '港口红色警戒封锁圈', '激光警戒区');
      }
    }
  }

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      const stepDist = Math.hypot(pr.vx * dt, pr.vz * dt);
      const subSteps = Math.max(1, Math.ceil(stepDist / 0.55)); // 防 125 m/s 高速狙击弹穿墙
      let remove = false;

      for (let s = 0; s < subSteps && !remove; s++) {
        pr.x += (pr.vx * dt) / subSteps;
        pr.z += (pr.vz * dt) / subSteps;
        pr.traveled += stepDist / subSteps;

        if (this.isBlockedTile(this.worldToTileX(pr.x), this.worldToTileY(pr.z)) || pr.traveled >= pr.maxDist) {
          this.vfx.play('sparks', { position: [pr.x, 1.0, pr.z], count: 4 });
          remove = true;
          break;
        }

        if (pr.owner === 'player') {
          for (const b of this.barrels) {
            if (!b.alive) continue;
            if (Math.hypot(pr.x - b.x, pr.z - b.z) <= b.radius + 0.28) {
              b.hp -= pr.damage;
              this.vfx.play('sparks', { position: [pr.x, 0.9, pr.z], count: 6 });
              if (b.hp <= 0) this.explodeBarrel(b);
              remove = true;
              break;
            }
          }
          if (remove) break;

          for (const dc of this.destructibles) {
            if (!dc.alive) continue;
            if (Math.hypot(pr.x - dc.x, pr.z - dc.z) <= dc.radius + 0.25) {
              dc.hp -= pr.damage;
              this.vfx.play('smoke', { position: [pr.x, 0.7, pr.z], count: 4 });
              if (dc.hp <= 0) this.breakDestructible(dc);
              remove = true;
              break;
            }
          }
          if (remove) break;

          for (const e of this.enemies) {
            if (!e.alive || pr.hitIds.has(e.id)) continue;
            if (Math.hypot(pr.x - e.x, pr.z - e.z) <= e.cfg.radius + 0.26) {
              pr.hitIds.add(e.id);
              const shotDist = Math.hypot(e.x - pr.originX, e.z - pr.originZ);
              const { damage, isCrit } = computePlayerDamage({
                baseDamage: pr.damage,
                distance: shotDist,
                isFirearm: true,
                isFullAuto: pr.isFullAuto,
                continuousFireSec: pr.continuousFireSec,
                targetFullHp: e.hp >= e.maxHp && e.armor >= e.maxArmor,
                targetDebuffed: e.stunTimer > 0 || e.slowTimer > 0 || e.burnTimer > 0,
                playerHpRatio: this.player.hp / this.player.maxHp,
                tacticalRollReady: pr.tacticalRollReady,
                patienceIdleSec: pr.patienceIdleSec,
                upgrades: this.ownedUpgrades,
                rng: this.combatRng,
              });
              const spd = Math.hypot(pr.vx, pr.vz) || 1;
              this.damageEnemy(e, damage, isCrit, false, pr.vx / spd, pr.vz / spd, false);
              if (isCrit) this.hitstopTimer = Math.max(this.hitstopTimer, 0.02);
              if ((pr.pierce || 0) > 0) pr.pierce--;
              else { remove = true; break; }
            }
          }
        } else if (Math.hypot(pr.x - this.player.x, pr.z - this.player.z) <= this.player.radius + 0.24) {
          this.damagePlayer(pr.damage, pr.killerName || '走私敌兵', pr.weaponName || '枪械', pr.x - pr.vx * 0.08, pr.z - pr.vz * 0.08);
          remove = true;
          break;
        }
      }

      if (remove) {
        this.dynamicGroup.remove(pr.mesh);
        this.projectiles.splice(i, 1);
      } else {
        pr.mesh.position.set(pr.x, 1.05, pr.z);
      }
    }
  }

  updateGrenades(dt) {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.elapsed += dt;
      const t = clamp(g.elapsed / g.flightTime, 0, 1);
      g.mesh.position.set(
        g.startX + (g.targetX - g.startX) * t,
        0.35 + Math.sin(t * Math.PI) * 3.8,
        g.startZ + (g.targetZ - g.startZ) * t
      );
      g.mesh.rotation.x += dt * 10;
      g.ring.rotation.z += dt * 2.2;
      if (t >= 1) {
        this.dynamicGroup.remove(g.mesh, g.ring);
        this.grenades.splice(i, 1);
        if (g.gadgetType === 'smoke') {
          this.spawnSmokeCloud(g.targetX, g.targetZ, g.radius, TACTICAL_GADGETS.smoke.duration);
        } else if (g.gadgetType === 'flash') {
          this.detonateFlashbang(g.targetX, g.targetZ, g.radius, g.damage);
        } else {
          this.explodeAt(g.targetX, g.targetZ, g.radius, g.damage, g.owner === 'player', g.spawnsFire, g.appliesStun, false);
        }
      }
    }
  }

  updateDamageFields(dt) {
    for (let i = this.fields.length - 1; i >= 0; i--) {
      const f = this.fields[i];
      f.life -= dt;
      f.tickTimer -= dt;
      // 3D 摇曳火焰舌动态高度与闪烁，最后 0.55s 迅速熄灭且提前 0.35s 停止灼烧判定
      const flicker = 0.72 + Math.sin(this.tick * 0.32 + i * 1.7) * 0.14;
      const fadeOut = f.life < 0.55 ? clamp(f.life / 0.55, 0, 1) : 1;
      if (f.fireVis) {
        f.fireVis.baseMat.opacity = 0.80 * fadeOut;
        f.fireVis.flameMat.opacity = flicker * fadeOut;
        for (const fl of f.fireVis.flames) {
          const sy = (0.72 + Math.sin(this.tick * 0.28 + fl.phase) * 0.32) * fadeOut;
          fl.mesh.scale.set(1, Math.max(0.05, sy), 1);
          fl.mesh.rotation.y += dt * 1.4;
        }
      } else if (f.mesh.material) {
        f.mesh.material.opacity = flicker * fadeOut;
      }
      if (f.life > 0.35 && f.tickTimer <= 0) {
        f.tickTimer = f.interval;
        for (const e of this.enemies) {
          if (e.alive && Math.hypot(e.x - f.x, e.z - f.z) <= f.radius + e.cfg.radius) {
            this.damageEnemy(e, f.damagePerTick, false, false, 0, 0, true);
            e.burnTimer = Math.max(e.burnTimer, 1.5);
          }
        }
        if (Math.hypot(this.player.x - f.x, this.player.z - f.z) <= f.radius + this.player.radius) {
          this.damagePlayer(f.damagePerTick, '燃烧油污火场', '持续烈焰');
        }
      }
      if (f.life <= 0) { this.dynamicGroup.remove(f.mesh); this.fields.splice(i, 1); }
    }
  }

  updatePickups(dt) {
    let nearbyWeapon = null;
    let nearbyBox = false;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      if (p.collected) { this.pickups.splice(i, 1); continue; }
      p.bobPhase += dt * 3.2;
      p.mesh.position.y = 0.35 + Math.sin(p.bobPhase) * 0.09;
      p.mesh.rotation.y += dt * 1.6;

      const dx = this.player.x - p.x;
      const dz = this.player.z - p.z;
      const dist = Math.hypot(dx, dz) || 0.001;

      if ((p.kind === 'ammo' || p.kind === 'chips') && !p.magnetDelay) {
        p.x += (dx / dist) * 16.0 * dt;
        p.z += (dz / dist) * 16.0 * dt;
        p.mesh.position.x = p.x;
        p.mesh.position.z = p.z;
      }

      if (p.kind !== 'weapon' && dist < 1.45) this.collectPickup(p);
      else if (p.kind === 'weapon' && dist < 2.6 && !nearbyWeapon) nearbyWeapon = WEAPONS[p.weaponId] || null;
    }

    let nearbyStall = null;
    let nearbyBeacon = null;
    for (const st of this.marketStalls || []) {
      if (!st.purchased && Math.hypot(st.worldX - this.player.x, st.worldZ - this.player.z) < 2.65) {
        nearbyStall = st;
        break;
      }
    }
    if (!nearbyStall) {
      for (const rb of this.rescueBeacons || []) {
        if (!rb.active && !rb.completed && Math.hypot(rb.worldX - this.player.x, rb.worldZ - this.player.z) < 2.8) {
          nearbyBeacon = rb;
          break;
        }
      }
    }

    if (!nearbyWeapon && !nearbyStall && !nearbyBeacon) {
      for (const lb of this.lootboxes) {
        if (!lb.opened && Math.hypot(lb.x - this.player.x, lb.z - this.player.z) < 2.5) {
          nearbyBox = true;
          break;
        }
      }
    }
    const promptEl = document.getElementById('pickup-prompt');
    if (this.phase !== 'playing') {
      promptEl.classList.add('hidden');
      return;
    }
    if (nearbyStall) {
      const costText = nearbyStall.costChips > 0 ? `${nearbyStall.costChips} 筹码` : `-${nearbyStall.costHp} 生命`;
      if (nearbyStall.kind === 'weapon' && WEAPONS[nearbyStall.weaponId]) {
        const w = WEAPONS[nearbyStall.weaponId];
        const cur = this.currentWeaponCfg() || WEAPONS[this.starterId];
        const cmp = (lbl, a, b) => `<span>${lbl} <b class="${a > b ? 'up' : a < b ? 'dn' : 'eq'}">${a > b ? '▲' : a < b ? '▼' : '·'}</b></span>`;
        promptEl.innerHTML = `
          <div class="pp-head"><kbd>F</kbd><span>${w.name} · ${costText}</span></div>
          <div class="pp-cmp">${cmp('威力', w.damage * (w.pellets || 1), (cur?.damage || 40) * (cur?.pellets || 1))}${cmp('射速', 1 / w.fireRate, 1 / (cur?.fireRate || 0.2))}${cmp('弹匣', w.mag, cur?.mag || 15)}</div>
        `;
      } else if (nearbyStall.kind === 'supply') {
        promptEl.innerHTML = `<div class="pp-head"><kbd>F</kbd><span>战术补给 + 肾上腺素 · ${costText}</span></div>`;
      } else {
        promptEl.innerHTML = `<div class="pp-head"><kbd>F</kbd><span>黑市矩阵模块 · ${costText}</span></div>`;
      }
      promptEl.classList.remove('hidden');
    } else if (nearbyBeacon) {
      promptEl.innerHTML = '<div class="pp-head"><kbd>F</kbd><span>启动救援信标 · 坚守 15 秒</span></div>';
      promptEl.classList.remove('hidden');
    } else if (nearbyWeapon) {
      const heldSame = this.player.slots.some((s, i) => i <= 2 && s && s.id === nearbyWeapon.id);
      if (heldSame) {
        promptEl.innerHTML = `<div class="pp-head"><kbd>F</kbd><span>${nearbyWeapon.name} · 补充满弹</span></div>`;
      } else {
        const cur = this.currentWeaponCfg() || WEAPONS[this.starterId];
        const cmpItem = (label, a, b) => {
          const cls = a > b ? 'up' : a < b ? 'dn' : 'eq';
          const sym = a > b ? '▲' : a < b ? '▼' : '·';
          return `<span>${label} <b class="${cls}">${sym}</b></span>`;
        };
        const nDps = nearbyWeapon.damage * (nearbyWeapon.pellets || 1);
        const cDps = (cur?.damage || 40) * (cur?.pellets || 1);
        const nRpm = 1 / nearbyWeapon.fireRate;
        const cRpm = 1 / (cur?.fireRate || 0.2);
        promptEl.innerHTML = `
          <div class="pp-head"><kbd>F</kbd><span>${nearbyWeapon.name}</span></div>
          <div class="pp-cmp">
            ${cmpItem('威力', nDps, cDps)}
            ${cmpItem('射速', nRpm, cRpm)}
            ${cmpItem('弹匣', nearbyWeapon.mag, cur?.mag || 15)}
          </div>
        `;
      }
      promptEl.classList.remove('hidden');
    } else if (nearbyBox) {
      promptEl.innerHTML = '<div class="pp-head"><kbd>F</kbd><span>军械补给箱</span></div>';
      promptEl.classList.remove('hidden');
    } else {
      promptEl.classList.add('hidden');
    }
  }

  updateShells(dt) {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.life -= dt;
      s.vy -= 14 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y = Math.max(0.05, s.mesh.position.y + s.vy * dt);
      s.mesh.position.z += s.vz * dt;
      if (s.mesh.position.y <= 0.06) { s.vy *= -0.35; s.vx *= 0.65; s.vz *= 0.65; }
      s.mesh.rotation.x += dt * 8;
      if (s.life <= 0) { this.dynamicGroup.remove(s.mesh); this.shells.splice(i, 1); }
    }
  }

  updateMouseWorld() {
    const ndcX = (this.mouseScreen.x / Math.max(1, window.innerWidth)) * 2 - 1;
    const ndcY = -(this.mouseScreen.y / Math.max(1, window.innerHeight)) * 2 + 1;
    this.raycaster.setFromCamera({ x: ndcX, y: ndcY }, this.camera);
    this.raycaster.ray.intersectPlane(this.groundPlane, this.mouseWorld);
  }

  updateCamera(dt) {
    // 阻尼震屏衰减 + FOV 回弹（零 navigator.vibrate 调用）
    this.camShake = Math.max(0, this.camShake - dt * 2.8);
    this.camFovKick += (0 - this.camFovKick) * Math.min(1, dt * 12);
    const lookAhead = this.tuningValues.cameraLookAhead;
    const offX = clamp((this.mouseWorld.x - this.player.x) * lookAhead, -2.4, 2.4);
    const offZ = clamp((this.mouseWorld.z - this.player.z) * lookAhead, -2.4, 2.4);

    this.camTarget.x += ((this.player.x + offX) - this.camTarget.x) * Math.min(1, dt * 9);
    this.camTarget.z += ((this.player.z + offZ) - this.camTarget.z) * Math.min(1, dt * 9);

    const jit = this.camShake * this.camShake * 2.2;
    const shakeX = Math.cos(this.camShakeAngle + this.tick * 1.9) * jit;
    const shakeZ = Math.sin(this.camShakeAngle + this.tick * 1.9) * jit;

    const zoomIn = this.pendingDefeatTimer > 0 ? 3.2 : 0;
    const desiredPos = new THREE.Vector3(this.camTarget.x + shakeX, 16.4 - zoomIn * 0.7, this.camTarget.z + 11.4 - zoomIn * 0.45 + shakeZ);
    const desiredLook = new THREE.Vector3(this.camTarget.x, 0.5, this.camTarget.z);

    if (this.introBlend > 0) {
      this.introBlend = Math.max(0, this.introBlend - dt);
      const t = 1 - this.introBlend / 0.85;
      const ease = 1 - Math.pow(1 - t, 3);
      this.camPos.lerpVectors(this.introStartPos, desiredPos, ease);
      const look = new THREE.Vector3().lerpVectors(this.introStartLook, desiredLook, ease);
      this.camera.position.copy(this.camPos);
      this.camera.fov = 42 + this.camFovKick;
      this.camera.updateProjectionMatrix();
      this.camera.lookAt(look);
    } else {
      this.camPos.copy(desiredPos);
      this.camera.position.copy(this.camPos);
      this.camera.fov = 42 + this.camFovKick;
      this.camera.updateProjectionMatrix();
      this.camera.lookAt(desiredLook);
    }

    this.sunLight.position.set(this.player.x + 26, 22, this.player.z + 20);
    this.sunLight.target.position.set(this.player.x, 0, this.player.z);
    this.sunLight.target.updateMatrixWorld();
    this.updateTallOccluderFade(dt);
  }

  // M1 高掩体镜头射线防遮挡：玩家贴近西侧/前景双层集装箱或货架时平滑半透明，绝不丢失角色视野
  updateTallOccluderFade(dt) {
    if (!this.tallOccluders?.length || !this.player || !this.camera) return;
    const cx = this.camera.position.x;
    const cy = this.camera.position.y;
    const cz = this.camera.position.z;
    const px = this.player.x;
    const py = 1.05;
    const pz = this.player.z;
    const dx = px - cx;
    const dy = py - cy;
    const dz = pz - cz;

    const hitSegmentBox = (minX, maxX, minY, maxY, minZ, maxZ) => {
      let tmin = 0.0;
      let tmax = 1.0;
      const axes = [
        [cx, dx, minX, maxX],
        [cy, dy, minY, maxY],
        [cz, dz, minZ, maxZ],
      ];
      for (const [o, d, bmin, bmax] of axes) {
        if (Math.abs(d) < 1e-6) {
          if (o < bmin || o > bmax) return false;
        } else {
          let t1 = (bmin - o) / d;
          let t2 = (bmax - o) / d;
          if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
          tmin = Math.max(tmin, t1);
          tmax = Math.min(tmax, t2);
          if (tmin > tmax) return false;
        }
      }
      return tmax >= 0.05 && tmin <= 0.99;
    };

    const rate = Math.min(1, dt * 10);
    for (const occ of this.tallOccluders) {
      const occluding =
        this.phase === 'playing' &&
        hitSegmentBox(
          occ.cx - occ.hx - 0.55,
          occ.cx + occ.hx + 0.55,
          0.1,
          occ.topY + 0.35,
          occ.cz - occ.hz - 0.55,
          occ.cz + occ.hz + 0.55
        );
      const targetOp = occluding ? 0.28 : 1.0;
      occ.opacity += (targetOp - occ.opacity) * rate;
      if (Math.abs(occ.opacity - targetOp) < 0.01) occ.opacity = targetOp;
      const isFaded = occ.opacity < 0.97;
      for (const mat of occ.mats) {
        if (mat.opacity !== occ.opacity || mat.transparent !== isFaded) {
          mat.transparent = isFaded;
          mat.opacity = occ.opacity;
          mat.depthWrite = !isFaded;
          mat.needsUpdate = true;
        }
      }
    }
  }

  updateDynamicLightsAndAtmosphere(dt) {
    const t = performance.now() * 0.001;
    const focusX = this.phase === 'title' ? this.player.x : this.camTarget.x;
    const focusZ = this.phase === 'title' ? this.player.z : this.camTarget.z;
    if (this.lampLightsPos.length > 0 && this.sodiumLights.length > 0) {
      const sorted = this.lampLightsPos
        .map(pos => ({ pos, d2: (pos[0] - focusX) ** 2 + (pos[2] - focusZ) ** 2 }))
        .sort((a, b) => a.d2 - b.d2);
      for (let i = 0; i < this.sodiumLights.length; i++) {
        const slot = this.sodiumLights[i];
        if (i < sorted.length) {
          const [lx, ly, lz] = sorted[i].pos;
          slot.light.position.set(lx, ly, lz);
          slot.light.intensity = 17.5 + Math.sin(t * 4.2 + slot.phase) * 1.1;
        } else {
          slot.light.intensity = 0;
        }
      }
    }

    if (this.combatFlashLight) {
      if (this.combatFlashTimer > 0) {
        this.combatFlashTimer = Math.max(0, this.combatFlashTimer - dt);
        const k = this.combatFlashTimer / Math.max(0.01, this.combatFlashMax);
        this.combatFlashLight.intensity = this.combatFlashPeak * k * k;
      } else {
        this.combatFlashLight.intensity = 0;
        this.combatFlashPeak = 0;
      }
    }

    if (this.motePoints) {
      const attr = this.motePoints.geometry.attributes.position;
      const arr = attr.array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] += dt * 0.65;
        arr[i + 1] += Math.sin(t * 0.9 + i) * dt * 0.14;
        arr[i + 2] += dt * 0.35;
        if (arr[i] - focusX > 22) arr[i] -= 44;
        if (arr[i] - focusX < -22) arr[i] += 44;
        if (arr[i + 2] - focusZ > 22) arr[i + 2] -= 44;
        if (arr[i + 2] - focusZ < -22) arr[i + 2] += 44;
      }
      attr.needsUpdate = true;
    }

    // 动态海港环境生命力（浮标随波摇曳 + 海鸥盘旋 + 炼油塔航空红灯 + 撤离门旋转灯塔）
    for (const b of this.buoys || []) {
      b.root.position.y = b.baseY + Math.sin(t * 2.1 + b.phase) * 0.14;
      b.root.rotation.z = Math.sin(t * 1.6 + b.phase) * 0.11;
      b.root.rotation.x = Math.cos(t * 1.3 + b.phase) * 0.08;
      if (b.lightMat) {
        const blink = Math.sin(t * 3.2 + b.phase) > 0.25 ? 1 : 0.18;
        b.lightMat.color.setRGB(2.6 * blink, 1.4 * blink, 0.4 * blink);
      }
    }
    for (const r of this.refineries || []) {
      const pulse = Math.sin(t * 2.6) > 0 ? 1 : 0.22;
      r.beaconMat.color.setRGB(2.8 * pulse, 0.3 * pulse, 0.25 * pulse);
    }
    if (this.gulls?.birds) {
      for (const bd of this.gulls.birds) {
        bd.angle += dt * bd.speed;
        const gx = Math.cos(bd.angle) * bd.radius;
        const gz = Math.sin(bd.angle) * bd.radius;
        bd.group.position.set(gx, bd.height + Math.sin(t * 1.4 + bd.angle) * 0.45, gz);
        bd.group.rotation.y = -bd.angle;
        const flap = Math.sin(t * 6.5 + bd.angle * 2) * 0.28;
        bd.wL.rotation.z = flap;
        bd.wR.rotation.z = -flap;
      }
    }
    if (this.exitMesh?.beaconArm) {
      const active = Boolean(this.layout?.exitPortal?.active);
      this.exitMesh.beaconArm.rotation.y += dt * (active ? 4.5 : 1.2);
      if (this.exitMesh.chevrons) {
        this.exitMesh.chevrons.forEach((ch, idx) => {
          ch.visible = active;
          if (active) ch.scale.setScalar(0.85 + Math.sin(t * 5 - idx * 0.9) * 0.22);
        });
      }
    }

    if (this.postfx) {
      this.postfx.bloomStrength = this.tuningValues.bloomStrength ?? 0.82;
      this.postfx.exposure = this.tuningValues.exposure ?? 1.22;
    }
  }

  syncVisuals(dt) {
    if (this.water?.userData?.update) this.water.userData.update(dt);
    this.vfx.update(dt, this.camera);

    // 标题页将突击队员置于画面右侧 65% 黄金构图处，斜望东北方向展现黄昏码头、叉车、集装箱、碧海与远景货轮
    if (this.phase === 'title') {
      const t = performance.now() * 0.00028;
      this.playerVisual.root.position.set(this.player.x, 0, this.player.z);
      this.playerVisual.root.rotation.y = 0.42 + Math.sin(t) * 0.45;
      this.playerVisual.updateAnim?.(dt, { speed: 0, action: 'FREE', aimYaw: this.playerVisual.root.rotation.y });
      this.camera.position.set(
        this.player.x - 5.2 + Math.sin(t) * 1.1,
        4.85,
        this.player.z + 6.4 + Math.cos(t) * 0.8
      );
      this.camera.lookAt(this.player.x - 0.6, 1.15, this.player.z - 0.8);
      this.sunLight.position.set(this.player.x + 26, 22, this.player.z + 20);
      this.sunLight.target.position.set(this.player.x, 0, this.player.z);
      this.sunLight.target.updateMatrixWorld();
      this.updateDynamicLightsAndAtmosphere(dt);
      return;
    }

    this.updateDynamicLightsAndAtmosphere(dt);

    const p = this.player;
    const pv = this.playerVisual;
    pv.root.position.set(p.x, p.y, p.z);
    pv.root.rotation.y = p.yaw;

    const pSpeed = Math.hypot(p.vx, p.vz);
    const rollProgress = p.action === 'ROLLING' ? clamp(1 - p.rollTimer / p.rollDuration, 0, 1) : 0;
    pv.updateAnim?.(dt, {
      speed: pSpeed,
      action: p.action,
      isDead: p.action === 'DEAD',
      deathProgress: p.deathProgress || 0,
      rollProgress,
      rollYaw: p.rollYaw ?? p.yaw,
      aimYaw: p.yaw,
      meleeTimer: p.meleeTimer,
      meleeSign: p.meleeSwingSign,
      reloading: p.reloading,
      reloadProgress: p.reloading ? clamp(p.reloadElapsed / Math.max(0.01, p.reloadDuration), 0, 1) : 0,
      recoilKick: p.recoilKick || 0,
      swapTimer: p.swapTimer || 0,
      walkCycle: p.walkCycle,
      muzzleTimer: p.muzzleTimer,
      hitFlash: p.hitFlash,
    });
    pv.panHaloMat.opacity = this.ownedUpgrades.has('LuckyPan') && p.luckyPanCd <= 0 ? 0.58 : 0;
    if (pv.footArcMat) {
      pv.footArcMat.opacity = p.reloading ? 0.45 : 0;
      if (pv.footArc && p.reloading) pv.footArc.rotation.z += dt * 4.5;
    }

    // 敌兵骨骼动画、头顶警觉 "!"、枪口蓄力闪光 & 房间+视距三角形预算剔除
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const visibleRoom =
        e.roomIndex === this.activeRoomIndex ||
        (Math.abs(e.roomIndex - this.activeRoomIndex) === 1 && Math.abs(e.z - p.z) < 22);
      e.vis.root.visible = visibleRoom;
      if (!visibleRoom) continue;

      e.vis.root.position.set(e.x, 0, e.z);
      e.vis.root.rotation.y = e.yaw;
      e.vis.updateAnim?.(dt, {
        speed: Math.hypot(e.vx || 0, e.vz || 0),
        action: 'FREE',
        walkCycle: e.walkCycle,
        hitFlash: e.hitFlash,
        burnTimer: e.burnTimer,
        arming: (e.armingTimer || 0) > 0,
      });

      if (e.vis.alertSprite && e.vis.alertMat) {
        if ((e.alertShowTimer || 0) > 0) {
          e.vis.alertSprite.visible = true;
          e.vis.alertMat.opacity = clamp(e.alertShowTimer / 0.25, 0, 1);
          const pop = 0.68 + Math.sin(clamp(1 - e.alertShowTimer / 0.95, 0, 1) * Math.PI) * 0.24;
          e.vis.alertSprite.scale.set(pop, pop, 1);
        } else {
          e.vis.alertSprite.visible = false;
        }
      }

      if (e.vis.telegraphMat && e.vis.telegraphGlint) {
        if ((e.windupTimer || 0) > 0) {
          const pulse = 0.7 + Math.sin(performance.now() * 0.04) * 0.3;
          e.vis.telegraphMat.opacity = 0.95 * pulse;
          e.vis.telegraphGlint.scale.setScalar((e.cfg.isBoss ? 0.44 : 0.24) * (0.85 + pulse * 0.45));
        } else {
          e.vis.telegraphMat.opacity = 0;
        }
      }

      if (e.vis.hpBg) {
        // 普通敌兵仅受伤后显现血条 + 白色扣血延迟残影 + 独立护甲蓝条
        const injured = e.hp < e.maxHp || e.armor < e.maxArmor;
        e.vis.hpBg.visible = Boolean(e.cfg.isBoss || injured);
        if (e.vis.hpBg.visible) {
          e.vis.hpBg.quaternion.copy(e.vis.root.quaternion).invert().multiply(this.camera.quaternion);
          e.hpLag = Math.max(e.hp, (e.hpLag ?? e.hp) - dt * e.maxHp * 0.65);
          e.vis.hpFg.scale.x = Math.max(0.001, clamp(e.hp / e.maxHp, 0, 1));
          if (e.vis.hpLag) e.vis.hpLag.scale.x = Math.max(0.001, clamp(e.hpLag / e.maxHp, 0, 1));
          if (e.vis.armorFg) {
            e.vis.armorFg.visible = e.armor > 0;
            if (e.armor > 0) e.vis.armorFg.scale.x = Math.max(0.001, clamp(e.armor / Math.max(1, e.maxArmor), 0, 1));
          }
        }
      }
    }

    // 击退倒地尸体演出更新
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const c = this.corpses[i];
      c.elapsed += dt;
      const prog = clamp(c.elapsed / 0.38, 0, 1);
      const slideDecay = Math.max(0, 1 - c.elapsed * 3.5);
      c.x += c.vx * slideDecay * dt;
      c.z += c.vz * slideDecay * dt;
      c.vis.root.position.set(c.x, 0, c.z);
      c.vis.updateAnim?.(dt, { isDead: true, deathProgress: prog });
      if (c.elapsed >= c.life) {
        this.dynamicGroup.remove(c.vis.root);
        this.corpses.splice(i, 1);
      }
    }

    // 飘浮伤害数字更新
    for (let i = this.damageNumbers.length - 1; i >= 0; i--) {
      const dn = this.damageNumbers[i];
      dn.life -= dt;
      dn.y += dn.vy * dt;
      dn.vy *= Math.max(0, 1 - dt * 2.4);
      if (dn.life <= 0) this.damageNumbers.splice(i, 1);
    }
  }

  drawCrosshair() {
    const ctx = this.crossCtx;
    const cw = this.crossCanvas.width;
    const ch = this.crossCanvas.height;
    ctx.clearRect(0, 0, cw, ch);
    if (this.phase !== 'playing') return;

    // 1. 世界空间投影飘浮伤害数字（白色普攻 / 金色暴击! / 冰蓝破甲 / 猩红玩家受击）
    if (this.damageNumbers.length > 0) {
      const tmp = new THREE.Vector3();
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const dn of this.damageNumbers) {
        tmp.set(dn.x, dn.y, dn.z).project(this.camera);
        if (tmp.z < -1 || tmp.z > 1) continue;
        const sx = (tmp.x * 0.5 + 0.5) * cw;
        const sy = (-tmp.y * 0.5 + 0.5) * ch;
        const alpha = clamp(dn.life / Math.min(0.28, dn.maxLife), 0, 1);
        ctx.globalAlpha = alpha;
        ctx.font = dn.kind === 'crit' ? '900 18px system-ui, sans-serif' : '700 14px system-ui, sans-serif';
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(8, 12, 18, 0.92)';
        ctx.strokeText(dn.text, sx, sy);
        ctx.fillStyle =
          dn.kind === 'crit' ? '#fbbf24'
          : dn.kind === 'armor' ? '#7dd3fc'
          : dn.kind === 'shield' ? '#cbd5e1'
          : dn.kind === 'player' ? '#ff5a5f'
          : '#f8fafc';
        ctx.fillText(dn.text, sx, sy);
      }
      ctx.restore();
    }

    // 2. 受击方位猩红定向弧指示
    if (this.damageArcs.length > 0) {
      const cx = cw * 0.5;
      const cy = ch * 0.5;
      const rad = Math.min(cw, ch) * 0.24;
      ctx.save();
      for (const da of this.damageArcs) {
        const a = clamp(da.life / da.maxLife, 0, 1);
        ctx.strokeStyle = `rgba(235, 52, 52, ${a * 0.88})`;
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(cx, cy, rad, da.angle - 0.34, da.angle + 0.34);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3. 双层高对比动态准星 + 准星外圈圆弧换弹仪（视线零离开战局）
    const x = this.mouseScreen.x;
    const y = this.mouseScreen.y;
    const wCfg = this.currentWeaponCfg();
    const spread = wCfg
      ? (wCfg.baseSpread + (this.ownedUpgrades.has('RunAndGun') ? 0 : this.player.moveSpread) + this.player.recoilHeat * 4.5)
      : 4;
    const gap = clamp(6 + spread * 1.4, 7, 34);

    ctx.save();
    // 黑色外轮廓保证亮地面与爆炸光效下依然锐利可读
    ctx.strokeStyle = 'rgba(8, 12, 18, 0.85)';
    ctx.lineWidth = 4.0;
    ctx.beginPath();
    ctx.moveTo(x - gap - 9, y); ctx.lineTo(x - gap, y);
    ctx.moveTo(x + gap, y); ctx.lineTo(x + gap + 9, y);
    ctx.moveTo(x, y - gap - 9); ctx.lineTo(x, y - gap);
    ctx.moveTo(x, y + gap); ctx.lineTo(x, y + gap + 9);
    ctx.stroke();

    ctx.strokeStyle = this.player.reloading ? '#ffd166' : '#f4f0e6';
    ctx.lineWidth = 1.9;
    ctx.stroke();

    // 紧贴准星的圆弧即时换弹仪（金色甜蜜区 + [R] 图标）
    if (this.player.reloading && wCfg) {
      const rArc = 24;
      const startA = -Math.PI * 0.5;
      const prog = clamp(this.player.reloadElapsed / Math.max(0.01, this.player.reloadDuration), 0, 1);
      const sw0 = startA + wCfg.activeReloadStart * Math.PI * 2;
      const sw1 = startA + wCfg.activeReloadEnd * Math.PI * 2;

      ctx.strokeStyle = 'rgba(10, 15, 22, 0.72)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(x, y, rArc, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = this.player.activeReloadTried ? 'rgba(148,163,184,0.45)' : 'rgba(255, 209, 102, 0.92)';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.arc(x, y, rArc, sw0, sw1);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(x, y, rArc, startA, startA + prog * Math.PI * 2);
      ctx.stroke();

      if (!this.player.activeReloadTried) {
        ctx.font = '800 10px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffd166';
        ctx.fillText('R', x, y + rArc + 12);
      }
    }

    if (this.hitMarkerTimer > 0) {
      const a = clamp(this.hitMarkerTimer / 0.14, 0, 1);
      ctx.strokeStyle = this.hitMarkerKill ? `rgba(255, 92, 72, ${a})` : `rgba(251, 191, 36, ${a})`;
      ctx.lineWidth = this.hitMarkerKill ? 2.5 : 2.0;
      const r0 = 5, r1 = this.hitMarkerKill ? 13 : 10;
      ctx.beginPath();
      ctx.moveTo(x - r1, y - r1); ctx.lineTo(x - r0, y - r0);
      ctx.moveTo(x + r1, y - r1); ctx.lineTo(x + r0, y - r0);
      ctx.moveTo(x - r1, y + r1); ctx.lineTo(x - r0, y + r0);
      ctx.moveTo(x + r1, y + r1); ctx.lineTo(x + r0, y + r0);
      ctx.stroke();
    }

    ctx.fillStyle = '#f2a922';
    ctx.beginPath();
    ctx.arc(x, y, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawMinimap() {
    if (!this.layout || this.phase === 'title') return;
    const ctx = this.minimapCtx;
    const mw = this.minimapCanvas.width;
    const mh = this.minimapCanvas.height;
    ctx.fillStyle = '#080d14';
    ctx.fillRect(0, 0, mw, mh);

    const { grid, roomOwner, rooms, bounds, exitPortal } = this.layout;
    const spanX = Math.max(1, bounds.maxTx - bounds.minTx + 1);
    const spanY = Math.max(1, bounds.maxTy - bounds.minTy + 1);
    const scale = Math.min((mw - 14) / spanX, (mh - 14) / spanY);
    const ox = (mw - spanX * scale) * 0.5;
    const oy = (mh - spanY * scale) * 0.5;

    // 战争迷雾：未探房间仅显极淡轮廓，进入后才点亮地板、掩体与敌军信号
    for (let y = bounds.minTy; y <= bounds.maxTy; y++) {
      for (let x = bounds.minTx; x <= bounds.maxTx; x++) {
        const v = grid[y][x];
        if (v === 0) continue;
        const ownerIdx = roomOwner?.[y]?.[x] ?? -1;
        const ownerRoom = ownerIdx >= 0 ? rooms[ownerIdx] : null;
        const explored = ownerRoom ? Boolean(ownerRoom.explored) : (v === 3 || v === 2);

        if (!explored && ownerRoom) {
          ctx.fillStyle = 'rgba(42, 54, 68, 0.24)';
        } else if (v === 1) {
          ctx.fillStyle = ownerRoom?.state === 'CLEARED' ? '#2c4a46' : '#3b4a5c';
        } else if (v === 3) {
          ctx.fillStyle = '#f2a922';
        } else if (v === 4) {
          ctx.fillStyle = '#8b4e34';
        } else {
          ctx.fillStyle = '#5c6b7c';
        }
        ctx.fillRect(ox + (x - bounds.minTx) * scale, oy + (y - bounds.minTy) * scale, Math.ceil(scale), Math.ceil(scale));
      }
    }

    if (exitPortal) {
      const lastRoom = rooms.find(r => !r.isEventRoom && !r.gateOut) || rooms[rooms.length - 1];
      if (exitPortal.active || lastRoom?.explored) {
        ctx.fillStyle = exitPortal.active ? '#34d399' : '#7f8c9a';
        ctx.fillRect(ox + (exitPortal.tx - bounds.minTx) * scale - 2, oy + (exitPortal.ty - bounds.minTy) * scale - 2, 6, 6);
      }
    }

    // 雷达标注已侦察或相邻的黑市房（琥珀菱形）与救援信标房（青蓝十字）
    const hubExplored = Boolean(rooms[1]?.explored);
    for (const r of rooms) {
      if (!r.isEventRoom) continue;
      if (!r.explored && !hubExplored) continue;
      const rx = ox + (r.cx - bounds.minTx) * scale;
      const ry = oy + (r.cy - bounds.minTy) * scale;
      if (r.eventType === 'market') {
        ctx.fillStyle = '#f2a922';
        ctx.beginPath();
        ctx.moveTo(rx, ry - 4.2);
        ctx.lineTo(rx + 4.2, ry);
        ctx.lineTo(rx, ry + 4.2);
        ctx.lineTo(rx - 4.2, ry);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(rx - 3.8, ry);
        ctx.lineTo(rx + 3.8, ry);
        ctx.moveTo(rx, ry - 3.8);
        ctx.lineTo(rx, ry + 3.8);
        ctx.stroke();
      }
    }

    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (!rooms[e.roomIndex]?.explored) continue;
      const ex = (e.x + this.layout.originX) / TILE_SIZE - bounds.minTx;
      const ey = (e.z + this.layout.originZ) / TILE_SIZE - bounds.minTy;
      ctx.fillStyle = e.cfg.isBoss ? '#f2a922' : '#e04646';
      ctx.beginPath();
      ctx.arc(ox + ex * scale, oy + ey * scale, e.cfg.isBoss ? 4.4 : 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    const px = (this.player.x + this.layout.originX) / TILE_SIZE - bounds.minTx;
    const py = (this.player.z + this.layout.originZ) / TILE_SIZE - bounds.minTy;
    ctx.fillStyle = '#f2ede3';
    ctx.beginPath();
    ctx.arc(ox + px * scale, oy + py * scale, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  updateHUD() {
    if (this.phase === 'title') return;
    const p = this.player;
    const hpPct = clamp((p.hp / p.maxHp) * 100, 0, 100);
    this.hpLagDisplay = Math.max(hpPct, this.hpLagDisplay - 1.6);
    document.getElementById('hp-fill').style.width = `${hpPct}%`;
    const hpLagEl = document.getElementById('hp-lag');
    if (hpLagEl) hpLagEl.style.width = `${this.hpLagDisplay}%`;
    document.getElementById('hp-text').textContent = `${Math.ceil(p.hp)}`;

    const arPct = clamp((p.armor / p.maxArmor) * 100, 0, 100);
    document.getElementById('armor-fill').style.width = `${arPct}%`;
    document.getElementById('armor-text').textContent = `${Math.ceil(p.armor)}`;
    document.getElementById('armor-row')?.classList.toggle('hidden', p.armor <= 0);

    // 图形化冷却徽章（翻滚充能条 + 防弹护板充能条 + 连线星标）
    const rollMax = this.ownedUpgrades.has('ShoulderPads') ? this.tuningValues.rollCooldown * 0.5 : this.tuningValues.rollCooldown;
    const rollPct = p.rollCooldown > 0 ? clamp((1 - p.rollCooldown / Math.max(0.1, rollMax)) * 100, 0, 100) : 100;
    const chipRoll = document.getElementById('chip-roll');
    if (chipRoll) chipRoll.classList.toggle('cd', p.rollCooldown > 0);
    const rollBar = document.getElementById('chip-roll-bar');
    if (rollBar) rollBar.style.width = `${rollPct}%`;

    const chipPan = document.getElementById('chip-pan');
    if (chipPan) {
      if (this.ownedUpgrades.has('LuckyPan')) {
        chipPan.classList.remove('hidden');
        chipPan.classList.toggle('cd', p.luckyPanCd > 0);
        const panBar = document.getElementById('chip-pan-bar');
        if (panBar) panBar.style.width = `${p.luckyPanCd > 0 ? clamp((1 - p.luckyPanCd / 7.0) * 100, 0, 100) : 100}%`;
      } else {
        chipPan.classList.add('hidden');
      }
    }

    const bingoNum = document.getElementById('chip-bingo-num');
    if (bingoNum) bingoNum.textContent = String(this.completedLines.size);

    const buffs = [];
    if (p.tacticalRollReady && this.ownedUpgrades.has('TacticalRoll')) buffs.push('翻滚增伤');
    if (this.ownedUpgrades.has('Patience') && p.idleNoAttackSec >= 2.8) buffs.push('屏息必暴');
    const buffEl = document.getElementById('chip-buffs');
    if (buffEl) {
      if (buffs.length) { buffEl.textContent = buffs.join(' · '); buffEl.classList.remove('hidden'); }
      else buffEl.classList.add('hidden');
    }

    if (this.layout) {
      document.getElementById('hud-zone').textContent = this.layout.zone.name;
      const dotsSig = `${this.zoneIndex}|${this.activeRoomIndex}|${this.layout.rooms.map(r => r.state).join(',')}`;
      if (this._lastRoomDotsSig !== dotsSig) {
        this._lastRoomDotsSig = dotsSig;
        const dotsEl = document.getElementById('hud-room-dots');
        if (dotsEl) {
          dotsEl.innerHTML = this.layout.rooms.map((r, idx) => {
            const cls = r.state === 'CLEARED' ? 'cleared' : idx === this.activeRoomIndex ? 'active' : '';
            return `<i class="rdot ${cls}"></i>`;
          }).join('');
        }
      }
    }
    document.getElementById('hud-timer').textContent = formatTime(this.elapsedSec);

    const boss = this.enemies.find(e => e.alive && e.cfg.isBoss);
    const bossWrap = document.getElementById('boss-bar-wrap');
    if (boss) {
      bossWrap.classList.remove('hidden');
      const bPct = clamp((boss.hp / boss.maxHp) * 100, 0, 100);
      this.bossHpLagDisplay = Math.max(bPct, this.bossHpLagDisplay - 1.2);
      document.getElementById('boss-name').textContent = boss.cfg.name;
      document.getElementById('boss-phase-tag').textContent = boss.bossPhase === 2 ? '警戒缩圈' : '一阶段';
      document.getElementById('boss-hp-fill').style.width = `${bPct}%`;
      const bLag = document.getElementById('boss-hp-lag');
      if (bLag) bLag.style.width = `${this.bossHpLagDisplay}%`;
      document.getElementById('boss-armor-fill').style.width = `${clamp((boss.armor / Math.max(1, boss.maxArmor)) * 100, 0, 100)}%`;
    } else {
      bossWrap.classList.add('hidden');
      this.bossHpLagDisplay = 100;
    }

    const nadeEl = document.getElementById('hud-nade-count');
    if (nadeEl) nadeEl.textContent = String(p.grenadeCount);

    const slot = this.currentSlotObj();
    const ammoEl = document.getElementById('weapon-ammo');
    const ammoIcoEl = document.getElementById('hud-ammo-icon');
    if (slot) {
      if (slot.id === 'MELEE') {
        document.getElementById('weapon-name').textContent = MELEE_SPEC.name;
        ammoEl.textContent = '∞';
        ammoEl.classList.remove('low');
        if (ammoIcoEl) ammoIcoEl.innerHTML = AMMO_ICONS.melee;
      } else if (slot.id === 'GRENADE') {
        document.getElementById('weapon-name').textContent = GRENADE_SPEC.name;
        ammoEl.textContent = `${p.grenadeCount} / ${GRENADE_SPEC.maxCarried}`;
        ammoEl.classList.toggle('low', p.grenadeCount <= 0);
        if (ammoIcoEl) ammoIcoEl.innerHTML = AMMO_ICONS.grenade;
      } else {
        const cfg = WEAPONS[slot.id];
        document.getElementById('weapon-name').textContent = cfg?.name || slot.id;
        ammoEl.textContent = `${slot.mag} / ${slot.reserve}`;
        const cap = this.ownedUpgrades.has('ExtMagazine') ? (cfg?.extMag || 1) : (cfg?.mag || 1);
        ammoEl.classList.toggle('low', cap >= 4 && slot.mag / cap <= 0.25);
        if (ammoIcoEl) ammoIcoEl.innerHTML = AMMO_ICONS[cfg?.ammoType] || AMMO_ICONS.smg;
      }
    }

    const slotSig = `${p.activeSlot}|${p.grenadeCount}|${p.slots.map(s => (s ? s.id : '-')).join(',')}`;
    if (this._lastSlotSig !== slotSig) {
      this._lastSlotSig = slotSig;
      const bar = document.getElementById('slots-bar');
      bar.innerHTML = '';
      for (let i = 0; i < 5; i++) {
        const s = p.slots[i];
        const div = document.createElement('button');
        div.type = 'button';
        div.className = `slot-item${p.activeSlot === i ? ' active' : ''}${!s ? ' empty' : ''}`;
        const svg = getWeaponSilhouette(s?.id, i);
        let tag = '';
        if (s) {
          if (s.id === 'MELEE') tag = '撬棍';
          else if (s.id === 'GRENADE') tag = `×${p.grenadeCount}`;
          else tag = WEAPONS[s.id]?.shortName || '';
        }
        div.innerHTML = `<span class="slot-key">${i + 1}</span>${svg}${tag ? `<span class="slot-tag">${tag}</span>` : ''}`;
        if (s) div.addEventListener('click', () => this.switchSlot(i));
        bar.appendChild(div);
      }
    }

    const exploredHostiles = this.enemies.filter(e => e.alive && this.layout?.rooms[e.roomIndex]?.explored).length;
    const metaEl = document.getElementById('minimap-meta');
    if (metaEl) {
      metaEl.innerHTML = exploredHostiles > 0
        ? `<span class="radar-badge hostile">${ICON_SKULL} ${exploredHostiles}</span><span>${this.layout?.zone?.sub || ''}</span>`
        : `<span class="radar-badge clear">✓ 肃清</span><span>${this.layout?.zone?.sub || ''}</span>`;
    }
  }

  refreshTitleUI() {
    const nBest = this.save.bestTime.normal !== null ? formatTime(this.save.bestTime.normal) : '--:--';
    const hBest = this.save.bestTime.hard !== null ? formatTime(this.save.bestTime.hard) : '--:--';
    const recEl = document.getElementById('best-record');
    if (recEl) recEl.textContent = this.save.bestTime.hard !== null ? `标准 ${nBest} · 老兵 ${hBest}` : nBest;

    const stripEl = document.getElementById('missions-strip');
    if (stripEl) {
      stripEl.innerHTML = MISSIONS.map(m => {
        const val = Math.min(m.target, this.save.missions[m.id] || 0);
        const done = val >= m.target;
        return `<span class="mission-pill${done ? ' done' : ''}">${done ? '✓ ' : ''}${m.label} ${val}/${m.target}</span>`;
      }).join('');
    }
  }

  buildStarterCards() {
    const wrap = document.getElementById('starter-picker');
    if (!wrap) return;
    const starters = ['BasicSawedOff', 'BasicPistol', 'BasicCrossbow'];
    wrap.innerHTML = starters.map(id => {
      const w = WEAPONS[id];
      const active = id === this.starterId ? ' active' : '';
      return `
        <button type="button" class="starter-card${active}" data-starter="${id}">
          <span class="sc-ico">${getWeaponSilhouette(id, 2)}</span>
          <span class="sc-body">
            <span class="sc-top"><span class="sc-name">${w.name}</span><span class="sc-tag">${w.tagline}</span></span>
            <span class="sc-bars">${renderStatBars(w.stats)}</span>
          </span>
        </button>
      `;
    }).join('');
    wrap.querySelectorAll('.starter-card').forEach(btn => {
      btn.addEventListener('mouseenter', () => this.audio.playUiHover());
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUiClick();
        wrap.querySelectorAll('.starter-card').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.starterId = btn.dataset.starter;
        this.playerVisual.setWeaponModel(WEAPONS[this.starterId]?.modelType || 'pistol');
      });
    });
  }

  bindUI() {
    this.buildStarterCards();

    document.getElementById('start').addEventListener('click', () => this.startNewRun());
    document.getElementById('btn-custom-seed')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiClick();
      document.getElementById('seed-popover')?.classList.toggle('hidden');
      document.getElementById('btn-custom-seed')?.classList.toggle('active');
    });
    document.getElementById('btn-rand-seed')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiClick();
      const s = 10000 + Math.floor(Math.random() * 89999);
      document.getElementById('seed-input').value = String(s);
      this.seed = s;
      this.buildTitleDiorama();
    });

    document.querySelectorAll('#diff-picker .diff-btn').forEach(btn => {
      btn.addEventListener('mouseenter', () => this.audio.playUiHover());
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUiClick();
        document.querySelectorAll('#diff-picker .diff-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.difficultyId = btn.dataset.diff;
      });
    });

    document.querySelectorAll('#skin-picker .skin-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUiClick();
        document.querySelectorAll('#skin-picker .skin-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.skinId = btn.dataset.skin;
        this.playerVisual.applySkin(this.skinId);
      });
    });

    document.getElementById('mute').addEventListener('click', e => {
      e.currentTarget.blur();
      this.audio.unlock();
      this.audio.setMuted(!this.audio.muted);
      document.getElementById('mute').innerHTML = this.audio.muted ? ICON_SOUND_OFF : ICON_SOUND_ON;
    });

    // 暂停面板三标签切换（设置 / 矩阵 / 按键）
    const switchPauseTab = (tabName) => {
      document.querySelectorAll('.ptab').forEach(b => b.classList.toggle('active', b.dataset.ptab === tabName));
      document.getElementById('ptab-settings')?.classList.toggle('hidden', tabName !== 'settings');
      document.getElementById('ptab-build')?.classList.toggle('hidden', tabName !== 'build');
      document.getElementById('ptab-keys')?.classList.toggle('hidden', tabName !== 'keys');
      if (tabName === 'build') this.renderPauseBuild();
    };
    document.querySelectorAll('.ptab').forEach(btn => {
      btn.addEventListener('click', () => {
        this.audio.playUiClick();
        switchPauseTab(btn.dataset.ptab);
      });
    });

    // 实时同步音量 / BGM / SFX / 震屏设置
    const volEl = document.getElementById('opt-vol');
    const volVal = document.getElementById('opt-vol-val');
    const bgmEl = document.getElementById('opt-bgm');
    const sfxEl = document.getElementById('opt-sfx');
    const shakeEl = document.getElementById('opt-shake');
    if (volEl && volVal) {
      volEl.value = String(this.settings.volume);
      volVal.textContent = `${this.settings.volume}%`;
      volEl.addEventListener('input', () => {
        this.settings.volume = Number(volEl.value);
        volVal.textContent = `${this.settings.volume}%`;
        this.audio.setMasterVolume(this.settings.volume / 100);
        this.persistSettings();
      });
    }
    if (bgmEl) {
      bgmEl.checked = this.settings.bgm;
      bgmEl.addEventListener('change', () => {
        this.settings.bgm = bgmEl.checked;
        this.audio.setBgmEnabled(this.settings.bgm);
        this.persistSettings();
      });
    }
    if (sfxEl) {
      sfxEl.checked = this.settings.sfx;
      sfxEl.addEventListener('change', () => {
        this.settings.sfx = sfxEl.checked;
        this.audio.setSfxEnabled(this.settings.sfx);
        this.persistSettings();
      });
    }
    if (shakeEl) {
      shakeEl.checked = this.settings.screenShake;
      shakeEl.addEventListener('change', () => {
        this.settings.screenShake = shakeEl.checked;
        this.persistSettings();
      });
    }

    const togglePause = (openTab = 'settings') => {
      document.activeElement?.blur?.();
      if (this.phase === 'playing') {
        this.phase = 'paused';
        this.mouseDownL = false;
        this.hideLiveOverlays();
        document.body.classList.remove('playing-cursor');
        switchPauseTab(openTab);
        document.getElementById('pause-modal').classList.remove('hidden');
      } else if (this.phase === 'paused') {
        this.phase = 'playing';
        document.body.classList.add('playing-cursor');
        document.getElementById('pause-modal').classList.add('hidden');
        document.querySelectorAll('.icon-btn').forEach(b => b.blur());
      }
    };

    document.getElementById('btn-pause').addEventListener('click', e => { e.currentTarget.blur(); togglePause('settings'); });
    document.getElementById('btn-help').addEventListener('click', e => { e.currentTarget.blur(); togglePause('keys'); });
    document.getElementById('btn-resume').addEventListener('click', e => { e.currentTarget.blur(); togglePause('settings'); });
    document.getElementById('btn-retry-top').addEventListener('click', e => { e.currentTarget.blur(); this.startNewRun(); });
    document.getElementById('btn-pause-retry').addEventListener('click', () => this.startNewRun());
    document.getElementById('btn-pause-menu').addEventListener('click', () => this.returnToMenu());
    document.getElementById('btn-end-retry').addEventListener('click', () => this.startNewRun());
    document.getElementById('btn-end-zone-retry').addEventListener('click', () => this.retryCurrentZoneEasy());
    document.getElementById('btn-end-menu').addEventListener('click', () => this.returnToMenu());
    this._togglePause = togglePause;
  }

  switchSlot(idx) {
    if (idx < 0 || idx > 4 || !this.player.slots[idx]) return;
    if (idx === 4 && this.player.activeSlot === 4) {
      this.cycleGadget();
      return;
    }
    if (idx === this.player.activeSlot) return;
    this.player.activeSlot = idx;
    if (idx <= 2) this.player.lastGunSlot = idx;
    this.player.reloading = false;
    this.player.swapTimer = 0.18;
    this.audio.playWeaponSwap();
    this.syncWeaponVisual();
  }

  bindInputs() {
    window.addEventListener('keydown', e => {
      const k = e.key.toLowerCase();
      if (k === 'f2') { e.preventDefault(); if (this.phase !== 'title') this.startNewRun(); return; }
      if (k === 'f1') { e.preventDefault(); this._togglePause('keys'); return; }
      if (k === 'escape') { this._togglePause('settings'); return; }

      if (this.phase === 'upgrade') {
        if (k === '1' || k === '2' || k === '3') {
          const idx = Number(k) - 1;
          if (this.pendingBonusMode) this.selectBingoBonus(idx);
          else this.selectBaseUpgrade(idx);
        }
        return;
      }

      this.keys.add(k);
      if (k === ' ' || e.code === 'Space') { e.preventDefault(); this.triggerRoll(); }
      else if (k === 'r') {
        if (this.player.reloading) this.tryActiveReloadHit();
        else this.startReload();
      } else if (k === 'f') {
        this.tryInteractF();
      } else if (k === 't') {
        if (this.phase === 'playing') this.cycleGadget();
      } else if (k === 'g') {
        if (!this.grenadeHolding && this.phase === 'playing' && this.player.grenadeCount > 0) {
          this.grenadeHolding = true;
          this.grenadeCharge = 0;
          this.audio.playGrenadePin();
        }
      } else if (k >= '1' && k <= '5') {
        this.switchSlot(Number(k) - 1);
      }
    });

    window.addEventListener('keyup', e => {
      const k = e.key.toLowerCase();
      this.keys.delete(k);
      if (k === 'g' && this.grenadeHolding) {
        const isLong = this.grenadeCharge >= 0.25;
        this.grenadeHolding = false;
        this.grenadeCharge = 0;
        this.throwGrenade(isLong);
      }
    });

    window.addEventListener('mousemove', e => {
      this.mouseScreen.x = e.clientX;
      this.mouseScreen.y = e.clientY;
    });

    window.addEventListener('mousedown', e => {
      if (this.phase !== 'playing') return;
      if (e.target.closest('button')) return;
      this.audio.unlock();
      if (e.button === 0) {
        this.mouseDownL = true;
        this.tryFirePlayer();
      } else if (e.button === 2) {
        const s = this.currentSlotObj();
        if (s && s.id === 'MELEE') this.triggerMelee(true);
        else if (s && s.id === 'GRENADE') this.throwGrenade(false);
        else this.triggerMelee(false);
      }
    });

    window.addEventListener('mouseup', e => { if (e.button === 0) this.mouseDownL = false; });
    window.addEventListener('contextmenu', e => e.preventDefault());

    window.addEventListener('wheel', e => {
      if (this.phase !== 'playing') return;
      const dir = e.deltaY > 0 ? 1 : -1;
      for (let step = 1; step <= 5; step++) {
        const cand = (this.player.activeSlot + dir * step + 5) % 5;
        if (this.player.slots[cand]) { this.switchSlot(cand); break; }
      }
    }, { passive: true });

    const setBackgroundPaused = (paused) => {
      this.hiddenPaused = Boolean(paused);
      if (this.hiddenPaused) {
        this.mouseDownL = false;
        this.keys.clear();
        if (this.audio?.ctx && this.audio.ctx.state === 'running') {
          this.audio.ctx.suspend().catch(() => {});
        }
      } else {
        this.lastFrameTime = performance.now();
        if (this.audio?.ctx && this.audio.ctx.state === 'suspended' && !this.audio.muted) {
          this.audio.ctx.resume().catch(() => {});
        }
      }
    };
    document.addEventListener('visibilitychange', () => setBackgroundPaused(document.hidden));
    window.addEventListener('blur', () => setBackgroundPaused(true));
    window.addEventListener('focus', () => setBackgroundPaused(false));
  }

  frame(now) {
    const rawDt = Math.min((now - this.lastFrameTime) / 1000, 1 / 30);
    this.lastFrameTime = now;
    if (this.hiddenPaused) {
      requestAnimationFrame(t => this.frame(t));
      return;
    }
    if (rawDt > 0) this.fps = this.fps * 0.9 + (1 / rawDt) * 0.1;

    this.accum += rawDt;
    while (this.accum >= this.fixedDt) {
      this.stepSimulation(this.fixedDt);
      this.accum -= this.fixedDt;
    }

    this.syncVisuals(rawDt);
    if (this.postfx && this.postfx.enabled) this.postfx.render(this.scene, this.camera, rawDt);
    else this.renderer.render(this.scene, this.camera);
    this.drawCrosshair();
    this.hudFrame = (this.hudFrame || 0) + 1;
    if (this.hudFrame % 2 === 0) {
      this.drawMinimap();
      this.updateHUD();
    }

    requestAnimationFrame(t => this.frame(t));
  }

  exposeAgentHook() {
    window.__omGame = {
      getState: () => ({
        selfId: 'player-1',
        players: {
          'player-1': {
            connected: true,
            x: Number(this.player.x.toFixed(2)),
            y: Number(this.player.y.toFixed(2)),
            z: Number(this.player.z.toFixed(2)),
          },
        },
        phase: this.phase,
        paused: this.phase === 'paused' || Boolean(this.hiddenPaused),
        result: this.result,
        zone: this.zoneIndex + 1,
        roomIndex: this.activeRoomIndex,
        hp: Math.ceil(this.player.hp),
        maxHp: this.player.maxHp,
        armor: Math.ceil(this.player.armor),
        weapon: this.currentSlotObj()?.id || null,
        ammo: this.currentSlotObj()?.mag ?? null,
        reserve: this.currentSlotObj()?.reserve ?? null,
        enemiesAlive: this.enemies.filter(e => e.alive).length,
        roomsCleared: this.runStats.roomsCleared,
        bingoLines: this.completedLines.size,
        chips: this.player.chips || 0,
        activeGadget: this.player.activeGadget || 'frag',
        adrenalineActive: (this.player.adrenalineTimer || 0) > 0,
        tallOccludersCount: this.tallOccluders?.length || 0,
        tallOccludersFaded: (this.tallOccluders || []).filter(o => o.opacity < 0.7).length,
        eventRooms: (this.layout?.rooms || []).filter(r => r.isEventRoom).map(r => r.eventType),
        seed: this.seed,
        difficulty: this.difficultyId,
        elapsedSec: Number(this.elapsedSec.toFixed(2)),
      }),
      getStats: () => ({
        fps: Math.round(this.fps),
        drawCalls: this.postfx?.lastSceneCalls || this.renderer.info.render.calls,
        triangles: this.postfx?.lastSceneTriangles || this.renderer.info.render.triangles,
        entities: this.enemies.filter(e => e.alive).length + this.projectiles.length + this.pickups.length + this.barrels.filter(b => b.alive).length,
        tick: this.tick,
      }),
      tuning: {
        get: () => ({ ...this.tuningValues }),
        set: patch => {
          if (!patch || typeof patch !== 'object') return this.tuningValues;
          for (const [k, v] of Object.entries(patch)) {
            if (k in this.tuningValues && typeof v === 'number' && Number.isFinite(v)) {
              this.tuningValues[k] = v;
            }
          }
          return { ...this.tuningValues };
        },
      },
      sendAction: action => {
        if (!action || typeof action !== 'object') return { ok: false };
        const t = action.type || action.name;
        if (t === 'start') { this.startNewRun(); return { ok: true, phase: this.phase }; }
        if (t === 'roll') { this.triggerRoll(); return { ok: true }; }
        if (t === 'melee') { this.triggerMelee(Boolean(action.lunge)); return { ok: true }; }
        if (t === 'fire') { this.tryFirePlayer(); return { ok: true }; }
        if (t === 'reload') { this.startReload(); return { ok: true }; }
        if (t === 'throwGrenade') { this.throwGrenade(action.long !== false, null, null, action.gadget || null); return { ok: true, gadget: action.gadget || this.player.activeGadget }; }
        if (t === 'cycleGadget') { const next = this.cycleGadget(); return { ok: true, activeGadget: next }; }
        if (t === 'teleportToEventRoom') {
          const evRoom = (this.layout?.rooms || []).find(r => r.isEventRoom);
          if (!evRoom) return { ok: false, error: 'no_event_room' };
          this.player.x = evRoom.worldCx;
          this.player.z = evRoom.worldCz + 1.4;
          this.enterRoom(evRoom.index);
          return { ok: true, roomIndex: evRoom.index, eventType: evRoom.eventType };
        }
        if (t === 'pickup') { this.tryInteractF(); return { ok: true }; }
        if (t === 'switchSlot') { this.switchSlot(Number(action.slot)); return { ok: true }; }
        if (t === 'pickUpgrade') { this.selectBaseUpgrade(Number(action.index) || 0); return { ok: true, phase: this.phase }; }
        if (t === 'pickBingoBonus') { this.selectBingoBonus(Number(action.index) || 0); return { ok: true, phase: this.phase }; }
        if (t === 'advanceToRoom') {
          if (this.chopper) {
            this.dynamicGroup.remove(this.chopper.root);
            this.chopper = null;
            this.chopperFlyTimer = 0;
          }
          const targetRoom = this.layout?.rooms[Math.min(1, (this.layout?.rooms.length || 1) - 1)];
          if (targetRoom) {
            this.player.x = targetRoom.worldCx;
            this.player.z = this.layout.toWorldZ(targetRoom.y0 + targetRoom.h - 2);
            this.enterRoom(targetRoom.index);
          }
          return { ok: true, roomIndex: this.activeRoomIndex };
        }
        if (t === 'clearCurrentRoom') {
          const room = this.layout?.rooms[this.activeRoomIndex];
          if (room) room.reinforcementsTriggered = true;
          for (let i = this.parachutes.length - 1; i >= 0; i--) {
            if (this.parachutes[i].roomIndex === this.activeRoomIndex) {
              this.dynamicGroup.remove(this.parachutes[i].canopy, this.parachutes[i].shadowRing);
              this.parachutes.splice(i, 1);
            }
          }
          const targets = this.enemies.filter(e => e.alive && e.roomIndex === this.activeRoomIndex);
          targets.forEach(e => this.killEnemy(e));
          return { ok: true, phase: this.phase };
        }
        if (t === 'jumpToZone') {
          const zIdx = clamp(Number(action.zone) || 0, 0, ZONES.length - 1);
          this.loadZone(zIdx, false);
          const targetRoom = this.layout.rooms[Math.min(1, this.layout.rooms.length - 1)];
          if (targetRoom) {
            this.player.x = targetRoom.worldCx;
            this.player.z = this.layout.toWorldZ(targetRoom.y0 + targetRoom.h - 2);
            this.enterRoom(targetRoom.index);
          }
          return { ok: true, zone: this.zoneIndex + 1, roomIndex: this.activeRoomIndex };
        }
        if (t === 'jumpToBoss') {
          this.loadZone(ZONES.length - 1, false);
          const bossRoom = this.layout.rooms[this.layout.rooms.length - 1];
          this.player.x = bossRoom.worldCx;
          this.player.z = this.layout.toWorldZ(bossRoom.y0 + bossRoom.h - 3);
          this.enterRoom(bossRoom.index);
          return { ok: true, zone: this.zoneIndex + 1, phase: this.phase };
        }
        if (t === 'triggerWin') { this.triggerVictory(); return { ok: true, phase: this.phase, result: this.result }; }
        if (t === 'triggerLoss') { this.triggerDefeat('铁锚统领', '港湾迫击炮'); return { ok: true, phase: this.phase, result: this.result }; }
        if (t === 'restart') { this.startNewRun(); return { ok: true, phase: this.phase }; }
        return { ok: false, error: 'unknown_action' };
      },
      runSelfTests: () => {
        const g1 = generateZoneLayout(0, 77777);
        const g2 = generateZoneLayout(0, 77777);
        const sameSeed =
          g1.rooms.length === g2.rooms.length &&
          g1.spawn.tx === g2.spawn.tx &&
          g1.rooms[1].containers.length === g2.rooms[1].containers.length;

        let allReachable = true;
        for (let z = 0; z < ZONES.length; z++) {
          const lay = generateZoneLayout(z, 48291);
          if (!lay.verified.allRoomsReachable || !lay.verified.allGatesReachable || !lay.verified.exitReachable) {
            allReachable = false;
          }
        }

        const weaponsOk =
          Object.values(WEAPONS).length === 16 &&
          DROP_RIFLE_IDS.length === 13 &&
          RECOIL_IMPULSES_27.length === 27 &&
          Object.values(WEAPONS).every(w => w.damage > 0 && w.fireRate > 0 && w.mag > 0 && w.muzzleSpeed >= (w.explosiveRadius ? 35 : 60));

        const up = new Set(['PointBlank', 'FirstBlood', 'LastStand', 'Exploiter', 'Sharpshooter']);
        const dmgRes = computePlayerDamage({
          baseDamage: 100,
          distance: 0,
          isFirearm: true,
          isFullAuto: false,
          continuousFireSec: 0,
          targetFullHp: true,
          targetDebuffed: true,
          playerHpRatio: 0.2,
          tacticalRollReady: false,
          patienceIdleSec: 0,
          upgrades: up,
          rng: () => 0.99,
        });

        const diffOk =
          DIFFICULTIES.easy.playerTakenDamageMult < DIFFICULTIES.normal.playerTakenDamageMult &&
          DIFFICULTIES.normal.playerTakenDamageMult < DIFFICULTIES.hard.playerTakenDamageMult &&
          DIFFICULTIES.hard.medkitDropScale === 0;

        // 确认弹速与玩家移速比例合理（步枪弹速 >= 玩家移速 10 倍，敌弹 >= 4 倍）
        const speedRatioOk =
          WEAPONS.AK74M.muzzleSpeed >= this.tuningValues.playerSpeed * 10 &&
          ENEMY_TYPES.sailor.bulletSpeed >= this.tuningValues.playerSpeed * 4;

        // 确认网格 A* 寻路严格绕开实心掩体格（无穿墙/无切角）
        const testLay = generateZoneLayout(0, 48291);
        const r1 = testLay.rooms[1];
        const astarPath = findGridPath(
          testLay,
          r1.x0 + 1, r1.y0 + r1.h - 2,
          r1.x0 + r1.w - 2, r1.y0 + 1,
          (tx, ty) => {
            const v = testLay.grid[ty]?.[tx];
            return v === undefined || v === 0 || v === 2 || v === 4;
          },
          320
        );
        const astarOk = astarPath.length > 0 && astarPath.every(pt => testLay.grid[pt.ty][pt.tx] === 1 || testLay.grid[pt.ty][pt.tx] === 3);

        // 确认并发开火配额上限生效
        const fc = new FireSlotCoordinator();
        const f1 = fc.requestSlot('a', 10, 2, 1.0);
        const f2 = fc.requestSlot('b', 10, 2, 1.0);
        const f3 = fc.requestSlot('c', 10, 2, 1.0);
        const fireSlotOk = f1 && f2 && !f3;

        // 确认三大常规战区拥有独立地标掩体与多拓扑空间结构（L形油库折弯 + 宽幅货仓）
        const z0Lay = generateZoneLayout(0, 48291);
        const z1Lay = generateZoneLayout(1, 48291);
        const z2Lay = generateZoneLayout(2, 48291);
        const z0Kinds = new Set(z0Lay.rooms.flatMap(r => r.containers.map(c => c.kind)));
        const z1Kinds = new Set(z1Lay.rooms.flatMap(r => r.containers.map(c => c.kind)));
        const z2Kinds = new Set(z2Lay.rooms.flatMap(r => r.containers.map(c => c.kind)));
        const biomesDistinct = z0Kinds.has('container_double') && z1Kinds.has('fuel_tank') && z2Kinds.has('warehouse_rack');
        const multiTopologyOk = Math.abs(z1Lay.rooms[1].cx - z1Lay.rooms[0].cx) >= 5 && z2Lay.rooms[1].w >= 15;
        const fogOfWarOk = z0Lay.rooms[0].explored === true && z0Lay.rooms[1].explored === false;

        // 校验重复拾取同型号武器转弹药而非占双槽
        const savedSlots = this.player.slots.map(s => (s ? { ...s } : null));
        const savedActive = this.player.activeSlot;
        this.player.slots[0] = { id: 'AK74M', mag: 5, reserve: 10 };
        this.player.slots[1] = null;
        this.collectPickup({ kind: 'weapon', weaponId: 'AK74M', collected: false, mesh: new THREE.Object3D() });
        const expectedCap = this.ownedUpgrades.has('ExtMagazine') ? WEAPONS.AK74M.extMag : WEAPONS.AK74M.mag;
        const dupWeaponConvertsAmmo = this.player.slots[0].mag === expectedCap && this.player.slots[0].reserve > 10 && this.player.slots[1] === null;
        this.player.slots = savedSlots;
        this.player.activeSlot = savedActive;

        // 校验新兵重战快照回滚结构存在 + 校验站立在门南侧绝不会提前落闸反锁玩家 + 门北零死区归属
        const retrySnapOk = this.zoneStartSnapshot === null || typeof this.zoneStartSnapshot.elapsedSec === 'number';
        const z0Room1 = z0Lay.rooms[1];
        const gateInZ = z0Room1?.gateIn?.worldZ ?? 0;
        const gateSafetyOk = Boolean(z0Room1?.gateIn && z0Lay.toWorldZ(z0Room1.y0 + z0Room1.h - 2) < gateInZ - 0.95);
        const gateNorthTileOwner = z0Room1?.gateIn ? z0Lay.roomOwner[z0Room1.gateIn.ty - 1]?.[z0Room1.gateIn.tx] : -1;
        const gateInstantZeroDeadzone = gateNorthTileOwner === 1;

        // M1 EventBus 订阅与派发自测
        let busReceived = 0;
        const unsub = this.bus.on('selftest:ping', p => { if (p?.v === 42) busReceived++; });
        this.bus.emit('selftest:ping', { v: 42 });
        unsub();
        this.bus.emit('selftest:ping', { v: 42 });
        const eventBusOk = busReceived === 1;

        // M2 4 类战术副具切换 + 烟雾弹阻断敌方 LOS 自测
        const savedGadget = this.player.activeGadget;
        const seenGadgets = new Set([this.player.activeGadget]);
        for (let gi = 0; gi < 4; gi++) seenGadgets.add(this.cycleGadget(true));
        this.player.activeGadget = savedGadget;
        const savedSmokes = [...this.smokeClouds];
        this.smokeClouds.push({ x: this.player.x, z: this.player.z - 2, radius: 4.5, life: 5.0 });
        const smokeBlocksLos = this.hasLineOfSight(this.player.x, this.player.z, this.player.x, this.player.z - 6) === false;
        this.smokeClouds = savedSmokes;
        const gadgetsOk = seenGadgets.size === 4 && smokeBlocksLos;

        // M2 黑市房 & 救援房生成与连通性校验
        const z0Market = z0Lay.rooms.find(r => r.isEventRoom && r.eventType === 'market');
        const z1Rescue = z1Lay.rooms.find(r => r.isEventRoom && r.eventType === 'rescue');
        const eventRoomsOk = Boolean(
          z0Market && z0Market.marketStalls?.length === 3 &&
          z1Rescue && z1Rescue.rescueEvent && z1Rescue.rescueEvent.duration === 15.0 &&
          z0Lay.verified.allRoomsReachable && z1Lay.verified.allRoomsReachable
        );

        // M1 高掩体镜头遮挡淡出登记校验 + 黑市筹码字段校验
        const tallOccludersOk = (this.tallOccluders?.length || 0) >= 1;
        const chipsOk = typeof this.player.chips === 'number' && this.player.chips >= 0;

        return {
          seed_determinism: sameSeed,
          timer_format: formatTime(120) === '02:00.00' && formatTime(119.999) === '01:59.99',
          all_zones_floodfill_connected: allReachable,
          weapon_data_integrity: weaponsOk,
          damage_pipeline_curves: Boolean(dmgRes.isCrit && dmgRes.damage === 1266),
          difficulty_presets: diffOk,
          ballistics_speed_ratio: speedRatioOk,
          astar_avoids_containers: astarOk,
          fire_slot_budget: fireSlotOk,
          distinct_biome_obstacles: biomesDistinct,
          multi_topology_zones: multiTopologyOk,
          minimap_fog_of_war: fogOfWarOk,
          duplicate_weapon_converts_ammo: dupWeaponConvertsAmmo,
          easy_zone_retry_snapshot: retrySnapOk,
          gate_never_traps_player_outside: gateSafetyOk,
          gate_instant_entry_zero_deadzone: gateInstantZeroDeadzone,
          event_bus_pubsub: eventBusOk,
          gadgets_4_cycle_and_smoke_los: gadgetsOk,
          event_rooms_generated_and_reachable: eventRoomsOk,
          tall_cover_occlusion_registered: tallOccludersOk,
          chips_economy_initialized: chipsOk,
        };
      },
    };
  }
}
