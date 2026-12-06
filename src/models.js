// 写实工业海港 3D 模型与动画工厂（49节骨骼战术士兵 + 原版5段式贴地翻滚 + CC0写实港口道具 + 货轮/叉车/货仓/油罐建筑）
import * as THREE from '../vendor/three.module.min.js';
import {
  MaterialPreset,
  createMaterial,
  createRoundedBox,
  createContactShadow,
} from '../vendor/VisualKit.js';
import { COMMANDO_SKINS, ENEMY_TYPES, WEAPONS } from './data.js';

const SHARED_GEO = {
  sphere: new THREE.SphereGeometry(1, 12, 10),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 12),
  cone: new THREE.ConeGeometry(1, 1, 12),
  ring: new THREE.RingGeometry(0.84, 1.0, 48),
  box: new THREE.BoxGeometry(1, 1, 1),
};

// 复用的 IK 临时数学对象（零逐帧 GC 分配）
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vPole = new THREE.Vector3();
const _vBend = new THREE.Vector3();
const _vElbow = new THREE.Vector3();
const _vCur = new THREE.Vector3();
const _vDes = new THREE.Vector3();
const _qWorld = new THREE.Quaternion();
const _qParent = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qAxis = new THREE.Quaternion();
const _wTarget = new THREE.Vector3();
const _wPole = new THREE.Vector3();
const _chestPos = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);

// 精确 2 节解析手臂 IK（余弦定理求肘部 + 四元数增量对齐上臂/前臂，彻底消除武器悬空感）
function solveTwoBoneIK(upperBone, lowerBone, endBone, targetWorld, poleWorld) {
  if (!upperBone || !lowerBone || !endBone) return;
  upperBone.updateMatrixWorld(true);
  upperBone.getWorldPosition(_pA);
  lowerBone.getWorldPosition(_pB);
  endBone.getWorldPosition(_pC);

  const l1 = _pA.distanceTo(_pB);
  const l2 = _pB.distanceTo(_pC);
  if (l1 < 0.001 || l2 < 0.001) return;

  _vDir.subVectors(targetWorld, _pA);
  const rawDist = _vDir.length();
  if (rawDist < 0.0005) return;
  const minD = Math.abs(l1 - l2) + 0.015;
  const maxD = (l1 + l2) * 0.992;
  const d = Math.max(minD, Math.min(maxD, rawDist));
  _vDir.divideScalar(rawDist); // 单位化方向 u

  // 肘部在 u 上的投影距离与垂直张开高度
  const proj = (l1 * l1 + d * d - l2 * l2) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - proj * proj));

  // 极向量正交化，确保肘关节始终朝向外下方自然弯曲
  _vPole.subVectors(poleWorld, _pA);
  const dot = _vPole.dot(_vDir);
  _vBend.copy(_vPole).addScaledVector(_vDir, -dot);
  if (_vBend.lengthSq() < 1e-6) {
    _vBend.set(0, -1, 0).addScaledVector(_vDir, _vDir.y);
  }
  _vBend.normalize();

  _vElbow.copy(_pA).addScaledVector(_vDir, proj).addScaledVector(_vBend, h);

  // 第 1 步：旋转上臂，使前臂关节精确落到 _vElbow
  _vCur.subVectors(_pB, _pA).normalize();
  _vDes.subVectors(_vElbow, _pA).normalize();
  _qDelta.setFromUnitVectors(_vCur, _vDes);
  upperBone.getWorldQuaternion(_qWorld);
  _qWorld.premultiply(_qDelta);
  upperBone.parent.getWorldQuaternion(_qParent).invert();
  upperBone.quaternion.copy(_qParent).multiply(_qWorld);
  upperBone.updateMatrixWorld(true);

  // 第 2 步：旋转前臂，使手掌关节精确握在 targetWorld 上
  lowerBone.getWorldPosition(_pB);
  endBone.getWorldPosition(_pC);
  _vCur.subVectors(_pC, _pB).normalize();
  _vDes.subVectors(targetWorld, _pB).normalize();
  _qDelta.setFromUnitVectors(_vCur, _vDes);
  lowerBone.getWorldQuaternion(_qWorld);
  _qWorld.premultiply(_qDelta);
  lowerBone.parent.getWorldQuaternion(_qParent).invert();
  lowerBone.quaternion.copy(_qParent).multiply(_qWorld);
  lowerBone.updateMatrixWorld(true);
}

// 武器专属双手握持参数（枪托抵肩位置、右手握把坐标、左手护木/辅助托枪坐标、枪口火光位置）
const WEAPON_GRIP_SPECS = {
  pistol: {
    mount: [-0.04, 1.27, 0.25],
    rightGrip: [0.0, -0.04, 0.06],
    leftGrip: [0.045, -0.05, 0.08],
    muzzleZ: 0.48,
    bladeAngle: -0.14,
  },
  sawedoff: {
    mount: [-0.11, 1.23, 0.14],
    rightGrip: [0.0, -0.03, 0.06],
    leftGrip: [0.02, -0.02, 0.34],
    muzzleZ: 0.72,
    bladeAngle: -0.32,
  },
  shotgun: {
    mount: [-0.11, 1.23, 0.13],
    rightGrip: [0.0, -0.03, 0.06],
    leftGrip: [0.02, -0.02, 0.36],
    muzzleZ: 1.02,
    bladeAngle: -0.34,
  },
  crossbow: {
    mount: [-0.10, 1.23, 0.14],
    rightGrip: [0.0, -0.02, 0.08],
    leftGrip: [0.02, -0.01, 0.35],
    muzzleZ: 0.88,
    bladeAngle: -0.30,
  },
  smg: {
    mount: [-0.10, 1.24, 0.16],
    rightGrip: [0.0, -0.04, 0.06],
    leftGrip: [0.02, -0.03, 0.31],
    muzzleZ: 0.68,
    bladeAngle: -0.28,
  },
  rifle: {
    mount: [-0.11, 1.23, 0.13],
    rightGrip: [0.0, -0.04, 0.06],
    leftGrip: [0.02, -0.01, 0.36],
    muzzleZ: 1.02,
    bladeAngle: -0.34,
  },
  sniper: {
    mount: [-0.11, 1.23, 0.13],
    rightGrip: [0.0, -0.03, 0.06],
    leftGrip: [0.02, -0.01, 0.37],
    muzzleZ: 1.24,
    bladeAngle: -0.34,
  },
  dmr: {
    mount: [-0.11, 1.23, 0.13],
    rightGrip: [0.0, -0.03, 0.06],
    leftGrip: [0.02, -0.01, 0.36],
    muzzleZ: 1.12,
    bladeAngle: -0.34,
  },
  launcher: {
    mount: [-0.11, 1.21, 0.14],
    rightGrip: [0.0, -0.03, 0.06],
    leftGrip: [0.03, -0.02, 0.34],
    muzzleZ: 0.86,
    bladeAngle: -0.32,
  },
  lmg: {
    mount: [-0.12, 1.19, 0.14],
    rightGrip: [0.0, -0.04, 0.06],
    leftGrip: [0.04, -0.02, 0.36],
    muzzleZ: 1.14,
    bladeAngle: -0.34,
  },
  crowbar: {
    mount: [-0.18, 1.15, 0.18],
    rightGrip: [0.0, 0.0, 0.04],
    leftGrip: null, // 单手持撬棍，左手保持自然格斗防卫姿
    muzzleZ: 0.6,
    bladeAngle: -0.18,
  },
};

function enableShadows(obj, cast = true, receive = true) {
  obj.traverse(child => {
    if (child.isMesh && !child.userData?.noShadow) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
  return obj;
}

function matteMat(color, bump = null) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.88,
    metalness: 0.06,
    bumpMap: bump || null,
    bumpScale: bump ? 0.03 : 0,
  });
}

function brushedMetalMat(color, roughness = 0.38, metalness = 0.72) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

const GLB_WEAPON_CONFIG = {
  pistol: { key: 'weapon_pistol', length: 0.44, rearOffset: -0.02, yOffset: 0.05 },
  sawedoff: { key: 'weapon_sawedoff', length: 0.74, rearOffset: -0.08, yOffset: 0.05 },
  shotgun: { key: 'weapon_shotgun', length: 1.08, rearOffset: -0.14, yOffset: 0.05 },
  smg: { key: 'weapon_smg', length: 0.72, rearOffset: -0.10, yOffset: 0.04 },
  rifle: { key: 'weapon_rifle', length: 1.08, rearOffset: -0.16, yOffset: 0.04 },
  dmr: { key: 'weapon_dmr', length: 1.18, rearOffset: -0.16, yOffset: 0.04 },
  sniper: { key: 'weapon_sniper', length: 1.32, rearOffset: -0.16, yOffset: 0.05 },
  lmg: { key: 'weapon_lmg', length: 1.20, rearOffset: -0.16, yOffset: 0.04 },
  launcher: { key: 'weapon_launcher', length: 0.88, rearOffset: -0.12, yOffset: 0.04 },
};

// === 1. 可清晰辨认的 16 枪多部件 3D 实模武器（主角/掉落/Boss 优先 CC0 GLB 精模 + 程序化保底）===
export function buildWeaponMesh(modelType = 'rifle', assetBank = null, opts = {}) {
  if (modelType === 'crowbar' && assetBank?.hasModel('crowbar')) {
    const cb = assetBank.cloneProp('crowbar', 0.86, {
      tintHex: 0xff6252,
      colorBoost: 1.9,
      minRoughness: 0.44,
      maxMetalness: 0.55,
    });
    if (cb) {
      // cloneProp 已将底部置于 y=0、延伸至 +0.86；绕 X 旋转 90° 后沿 +Z 延伸 [0, 0.86]，略后退 -0.08 使手柄稳稳穿握在右手掌心
      cb.rotation.x = Math.PI * 0.5;
      cb.scale.set(1.55, 1.0, 1.55);
      cb.position.set(0, 0.0, -0.08);
      return cb;
    }
  }

  const glbSpec = GLB_WEAPON_CONFIG[modelType];
  if (opts.useGlb !== false && glbSpec && assetBank?.hasModel(glbSpec.key)) {
    const glbWeapon = assetBank.cloneWeapon(glbSpec.key, glbSpec.length, {
      rearOffset: glbSpec.rearOffset,
      yOffset: glbSpec.yOffset,
      tintHex: opts.tintHex ?? null,
      tintStrength: opts.tintHex != null ? 0.42 : 0,
      colorBoost: 1.24,
    });
    if (glbWeapon) return glbWeapon;
  }

  const g = new THREE.Group();
  const darkMetal = brushedMetalMat(0x262d36, 0.35, 0.80);
  const gunSteel = brushedMetalMat(0x5d6a78, 0.40, 0.74);
  const polymer = matteMat(0x2e343c);
  const accent = brushedMetalMat(0xd4922c, 0.40, 0.62);
  const wood = createMaterial(MaterialPreset.WOOD, { color: 0x7b4724, roughness: 0.84 });

  if (modelType === 'pistol') {
    const slide = createRoundedBox({ width: 0.09, height: 0.11, depth: 0.42, radius: 0.015, material: darkMetal });
    slide.position.set(0, 0.06, 0.20);
    const barrel = new THREE.Mesh(SHARED_GEO.cyl, gunSteel);
    barrel.scale.set(0.028, 0.14, 0.028);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.07, 0.43);
    const grip = createRoundedBox({ width: 0.075, height: 0.19, depth: 0.11, radius: 0.015, material: polymer });
    grip.position.set(0, -0.05, 0.06);
    grip.rotation.x = 0.22;
    g.add(slide, barrel, grip);
  } else if (modelType === 'sawedoff' || modelType === 'shotgun') {
    const isFull = modelType === 'shotgun';
    const len = isFull ? 0.96 : 0.62;
    const receiver = createRoundedBox({ width: 0.11, height: 0.13, depth: 0.34, radius: 0.018, material: darkMetal });
    receiver.position.set(0, 0.05, 0.22);
    const barrel = new THREE.Mesh(SHARED_GEO.cyl, gunSteel);
    barrel.scale.set(0.036, len * 0.75, 0.036);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.08, 0.25 + len * 0.38);
    const magTube = new THREE.Mesh(SHARED_GEO.cyl, darkMetal);
    magTube.scale.set(0.03, len * 0.65, 0.03);
    magTube.rotation.x = Math.PI / 2;
    magTube.position.set(0, 0.01, 0.25 + len * 0.32);
    const pump = createRoundedBox({ width: 0.13, height: 0.09, depth: 0.24, radius: 0.02, material: wood });
    pump.position.set(0, 0.0, isFull ? 0.42 : 0.36);
    const stock = createRoundedBox({ width: 0.09, height: 0.14, depth: isFull ? 0.32 : 0.18, radius: 0.02, material: wood });
    stock.position.set(0, -0.01, isFull ? -0.08 : 0.0);
    stock.rotation.x = 0.15;
    const grip = createRoundedBox({ width: 0.07, height: 0.16, depth: 0.09, radius: 0.014, material: wood });
    grip.position.set(0, -0.05, 0.07);
    grip.rotation.x = 0.28;
    g.add(receiver, barrel, magTube, pump, stock, grip);
  } else if (modelType === 'crossbow') {
    const stock = createRoundedBox({ width: 0.10, height: 0.11, depth: 0.86, radius: 0.02, material: polymer });
    stock.position.set(0, 0.04, 0.34);
    const limbL = createRoundedBox({ width: 0.46, height: 0.05, depth: 0.09, radius: 0.015, material: accent });
    limbL.position.set(-0.22, 0.06, 0.62); limbL.rotation.y = 0.28;
    const limbR = createRoundedBox({ width: 0.46, height: 0.05, depth: 0.09, radius: 0.015, material: accent });
    limbR.position.set(0.22, 0.06, 0.62); limbR.rotation.y = -0.28;
    const bolt = new THREE.Mesh(SHARED_GEO.cyl, brushedMetalMat(0x7dd3fc, 0.25, 0.85));
    bolt.scale.set(0.018, 0.62, 0.018); bolt.rotation.x = Math.PI / 2; bolt.position.set(0, 0.10, 0.56);
    g.add(stock, limbL, limbR, bolt);
  } else if (modelType === 'sniper') {
    const receiver = createRoundedBox({ width: 0.10, height: 0.13, depth: 0.58, radius: 0.018, material: darkMetal });
    receiver.position.set(0, 0.05, 0.28);
    const barrel = new THREE.Mesh(SHARED_GEO.cyl, gunSteel);
    barrel.scale.set(0.028, 0.72, 0.028); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.07, 0.88);
    const stock = createRoundedBox({ width: 0.09, height: 0.14, depth: 0.34, radius: 0.018, material: matteMat(0x475242) });
    stock.position.set(0, 0.02, -0.10);
    const grip = createRoundedBox({ width: 0.068, height: 0.17, depth: 0.09, radius: 0.014, material: polymer });
    grip.position.set(0, -0.05, 0.06); grip.rotation.x = 0.24;
    const scope = new THREE.Mesh(SHARED_GEO.cyl, darkMetal);
    scope.scale.set(0.048, 0.42, 0.048); scope.rotation.x = Math.PI / 2; scope.position.set(0, 0.17, 0.32);
    const bipodL = createRoundedBox({ width: 0.025, height: 0.20, depth: 0.025, radius: 0.005, material: darkMetal });
    bipodL.position.set(-0.06, -0.08, 0.72); bipodL.rotation.z = 0.25;
    const bipodR = bipodL.clone(); bipodR.position.x = 0.06; bipodR.rotation.z = -0.25;
    g.add(receiver, barrel, stock, grip, scope, bipodL, bipodR);
  } else if (modelType === 'lmg') {
    const body = createRoundedBox({ width: 0.16, height: 0.16, depth: 0.74, radius: 0.02, material: darkMetal });
    body.position.set(0, 0.06, 0.34);
    const barrel = new THREE.Mesh(SHARED_GEO.cyl, gunSteel);
    barrel.scale.set(0.038, 0.52, 0.038); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.07, 0.88);
    const boxMag = createRoundedBox({ width: 0.22, height: 0.22, depth: 0.20, radius: 0.02, material: matteMat(0x495b42) });
    boxMag.position.set(0, -0.10, 0.34);
    const grip = createRoundedBox({ width: 0.075, height: 0.18, depth: 0.10, radius: 0.015, material: polymer });
    grip.position.set(0, -0.05, 0.06); grip.rotation.x = 0.22;
    const stock = createRoundedBox({ width: 0.12, height: 0.14, depth: 0.28, radius: 0.02, material: polymer });
    stock.position.set(0, 0.03, -0.12);
    g.add(body, barrel, boxMag, grip, stock);
  } else if (modelType === 'smg') {
    const body = createRoundedBox({ width: 0.10, height: 0.14, depth: 0.44, radius: 0.018, material: darkMetal });
    body.position.set(0, 0.05, 0.22);
    const supp = new THREE.Mesh(SHARED_GEO.cyl, gunSteel);
    supp.scale.set(0.034, 0.24, 0.034); supp.rotation.x = Math.PI / 2; supp.position.set(0, 0.06, 0.54);
    const grip = createRoundedBox({ width: 0.065, height: 0.18, depth: 0.085, radius: 0.014, material: polymer });
    grip.position.set(0, -0.06, 0.06); grip.rotation.x = 0.18;
    const mag = createRoundedBox({ width: 0.055, height: 0.26, depth: 0.08, radius: 0.012, material: polymer });
    mag.position.set(0, -0.13, 0.24); mag.rotation.x = -0.12;
    const holo = createRoundedBox({ width: 0.065, height: 0.065, depth: 0.10, radius: 0.01, material: accent });
    holo.position.set(0, 0.15, 0.22);
    g.add(body, supp, grip, mag, holo);
  } else if (modelType === 'launcher') {
    const barrel = new THREE.Mesh(SHARED_GEO.cyl, gunSteel);
    barrel.scale.set(0.068, 0.56, 0.068); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.07, 0.54);
    const receiver = createRoundedBox({ width: 0.13, height: 0.14, depth: 0.28, radius: 0.02, material: darkMetal });
    receiver.position.set(0, 0.05, 0.22);
    const stock = createRoundedBox({ width: 0.10, height: 0.14, depth: 0.30, radius: 0.02, material: wood });
    stock.position.set(0, 0.0, -0.08);
    const grip = createRoundedBox({ width: 0.075, height: 0.16, depth: 0.09, radius: 0.015, material: wood });
    grip.position.set(0, -0.05, 0.07); grip.rotation.x = 0.24;
    const sight = createRoundedBox({ width: 0.05, height: 0.12, depth: 0.03, radius: 0.008, material: accent });
    sight.position.set(0, 0.16, 0.46);
    g.add(barrel, receiver, stock, grip, sight);
  } else if (modelType === 'dmr') {
    const receiver = createRoundedBox({ width: 0.10, height: 0.13, depth: 0.56, radius: 0.018, material: darkMetal });
    receiver.position.set(0, 0.05, 0.26);
    const barrel = new THREE.Mesh(SHARED_GEO.cyl, gunSteel);
    barrel.scale.set(0.032, 0.56, 0.032); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.07, 0.78);
    const stock = createRoundedBox({ width: 0.09, height: 0.13, depth: 0.32, radius: 0.018, material: polymer });
    stock.position.set(0, 0.02, -0.10);
    const grip = createRoundedBox({ width: 0.068, height: 0.17, depth: 0.09, radius: 0.014, material: polymer });
    grip.position.set(0, -0.05, 0.06); grip.rotation.x = 0.24;
    const scope = new THREE.Mesh(SHARED_GEO.cyl, darkMetal);
    scope.scale.set(0.042, 0.34, 0.042); scope.rotation.x = Math.PI / 2; scope.position.set(0, 0.16, 0.28);
    const mag = createRoundedBox({ width: 0.065, height: 0.22, depth: 0.09, radius: 0.012, material: polymer });
    mag.position.set(0, -0.11, 0.32);
    g.add(receiver, barrel, stock, grip, scope, mag);
  } else if (modelType === 'crowbar') {
    const bar = createRoundedBox({ width: 0.06, height: 0.06, depth: 0.82, radius: 0.014, material: brushedMetalMat(0xb8382c, 0.42, 0.65) });
    bar.position.set(0, 0.02, 0.36);
    const hook = createRoundedBox({ width: 0.22, height: 0.055, depth: 0.10, radius: 0.014, material: gunSteel });
    hook.position.set(0.08, 0.02, 0.74);
    g.add(bar, hook);
  } else {
    // AK-74M 突击步枪
    const receiver = createRoundedBox({ width: 0.11, height: 0.14, depth: 0.50, radius: 0.018, material: darkMetal });
    receiver.position.set(0, 0.05, 0.22);
    const handguard = createRoundedBox({ width: 0.115, height: 0.11, depth: 0.28, radius: 0.018, material: wood });
    handguard.position.set(0, 0.05, 0.48);
    const barrel = new THREE.Mesh(SHARED_GEO.cyl, gunSteel);
    barrel.scale.set(0.026, 0.38, 0.026); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.06, 0.76);
    const grip = createRoundedBox({ width: 0.068, height: 0.18, depth: 0.09, radius: 0.014, material: polymer });
    grip.position.set(0, -0.06, 0.06); grip.rotation.x = 0.26;
    const mag = createRoundedBox({ width: 0.07, height: 0.26, depth: 0.10, radius: 0.014, material: wood });
    mag.position.set(0, -0.13, 0.32); mag.rotation.x = 0.28;
    const stock = createRoundedBox({ width: 0.09, height: 0.14, depth: 0.30, radius: 0.018, material: wood });
    stock.position.set(0, 0.01, -0.13);
    const holo = createRoundedBox({ width: 0.07, height: 0.06, depth: 0.11, radius: 0.01, material: gunSteel });
    holo.position.set(0, 0.15, 0.22);
    g.add(receiver, handguard, barrel, grip, mag, stock, holo);
  }
  return enableShadows(g, true, false);
}

// === 2. 统一骨骼动画 + 双臂 2 节解析 IK 实握持枪 + 原版 5 段贴地翻滚控制器 ===
function createRiggedAnimDriver(rig, {
  root,
  rollPivot,
  weaponMount,
  muzzleMat,
  slashMesh,
  slashMat,
  hScale = 1.0,
  hasFrontShield = false,
  getWeaponType = () => 'rifle',
  isBoss = false,
}) {
  let currentClip = 'Idle';
  let animBlend = 0;

  function fadeTo(name, duration = 0.12) {
    if (!rig || currentClip === name || !rig.actions[name]) return;
    const prev = rig.actions[currentClip];
    const next = rig.actions[name];
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (prev) prev.crossFadeTo(next, duration, false);
    currentClip = name;
  }

  // 原版 POBG 5 段贴地翻滚曲线（14帧 28fps 0.5s：下蹲 → 贴地前扑 → 蜷缩滚地 → 落地起身）
  function applyTacticalRollPose(p, rollYaw, aimYaw) {
    const relYaw = rollYaw - aimYaw;
    rollPivot.rotation.y = relYaw;

    if (p < 0.14) {
      const t = p / 0.14;
      rollPivot.position.y = 0;
      rollPivot.scale.set(1 + t * 0.10, 1 - t * 0.26, 1 + t * 0.10);
      rollPivot.rotation.x = t * 0.55;
      rollPivot.position.z = t * 0.12;
    } else if (p < 0.32) {
      const t = (p - 0.14) / 0.18;
      rollPivot.position.y = Math.sin(t * Math.PI * 0.5) * 0.14;
      rollPivot.scale.set(1.06, 0.74 - t * 0.08, 1.12);
      rollPivot.rotation.x = 0.55 + t * 0.95;
      rollPivot.position.z = 0.12 + t * 0.16;
    } else if (p < 0.74) {
      const t = (p - 0.32) / 0.42;
      const tuckAngle = 1.50 + t * (Math.PI * 1.48);
      rollPivot.position.y = 0.38 - Math.sin(t * Math.PI) * 0.10;
      rollPivot.scale.set(1.02, 0.62, 0.76);
      rollPivot.rotation.x = tuckAngle;
      rollPivot.position.z = 0.10 * (1 - t);
    } else {
      const t = (p - 0.74) / 0.26;
      const ease = 1 - Math.pow(1 - t, 2);
      rollPivot.position.y = 0.38 * (1 - ease);
      rollPivot.scale.set(1.02 - 0.02 * ease, 0.62 + 0.38 * ease, 0.76 + 0.24 * ease);
      rollPivot.rotation.x = (1.50 + Math.PI * 1.48) + (Math.PI * 2 - (1.50 + Math.PI * 1.48)) * ease;
      rollPivot.position.z = 0;
    }
  }

  return function updateVisual(dt, st) {
    if (rig?.mixer) {
      if (st.isDead) {
        rig.mixer.timeScale = 0;
      } else if (st.action === 'ROLLING') {
        fadeTo('Run', 0.06);
        rig.mixer.timeScale = 0.35;
      } else if (st.speed > 3.2) {
        fadeTo('Run', 0.12);
        rig.mixer.timeScale = Math.max(0.85, Math.min(1.45, st.speed / 5.0));
      } else if (st.speed > 0.35) {
        fadeTo('Walk', 0.14);
        rig.mixer.timeScale = Math.max(0.75, Math.min(1.4, st.speed / 2.6));
      } else {
        fadeTo('Idle', 0.16);
        rig.mixer.timeScale = 1.0;
      }
      rig.mixer.update(dt);
    }

    // 死亡倒地动画（顺着受击方向扑倒在码头地面）
    if (st.isDead) {
      const dp = Math.min(1, st.deathProgress || 0);
      const ease = 1 - Math.pow(1 - dp, 3);
      rollPivot.rotation.set(-ease * (Math.PI * 0.48), 0, ease * 0.22);
      rollPivot.position.set(0, 0.12 * ease, -0.35 * ease);
      rollPivot.scale.set(1, 1, 1);
      return;
    }

    const wType = getWeaponType() || 'rifle';
    const gripSpec = WEAPON_GRIP_SPECS[wType] || WEAPON_GRIP_SPECS.rifle;
    const isRolling = st.action === 'ROLLING';

    // 翻滚 vs 正常姿态（含受击微仰、奔跑微前倾）
    if (isRolling) {
      applyTacticalRollPose(st.rollProgress || 0, st.rollYaw || 0, st.aimYaw || 0);
    } else {
      rollPivot.rotation.y = 0;
      rollPivot.scale.set(1, 1, 1);
      const flinch = (st.hitFlash || 0) > 0 ? -0.16 * (st.hitFlash / 0.08) : 0;
      const runLean = Math.min(0.08, (st.speed || 0) * 0.012);
      rollPivot.rotation.x = runLean + flinch;
      rollPivot.rotation.z = 0;
      rollPivot.position.set(0, 0, 0);
    }

    // 1. 胸膛微侧战术持枪姿态（右肩微后、左肩微前 + 颈部反向补偿保持头盔直视准星；dt>0 时 mixer 已写入当帧姿态，零累积漂移）
    const bones = rig?.bones;
    if (!isRolling && bones?.Spine2 && dt > 0) {
      const blade = hasFrontShield ? -0.14 : (gripSpec.bladeAngle ?? -0.30);
      _qAxis.setFromAxisAngle(_upAxis, blade);
      bones.Spine2.quaternion.multiply(_qAxis);
      if (bones.Neck) {
        _qAxis.setFromAxisAngle(_upAxis, -blade * 0.92);
        bones.Neck.quaternion.multiply(_qAxis);
      }
    }

    // 读取胸骨当前动态起伏，使枪械严格随角色呼吸与奔跑同步，彻底消灭“飘浮感”
    let chestBobY = 0;
    if (bones?.Spine2) {
      root.updateMatrixWorld(true);
      bones.Spine2.getWorldPosition(_chestPos);
      rollPivot.worldToLocal(_chestPos);
      chestBobY = Math.max(-0.08, Math.min(0.08, (_chestPos.y - 1.26 * hScale) * 0.55));
    }

    // 2. 更新枪械抵肩/挥砍/换弹/翻滚收枪位置
    const [mx, my, mz] = gripSpec.mount;
    const weaponScale = isBoss ? 1.55 : hScale;
    if (weaponMount) {
      if (isRolling) {
        // 翻滚时将武器紧收在胸前斜挎，避免浮空伸出体外
        weaponMount.position.set(-0.08 * hScale, 1.06 * hScale, 0.14 * hScale);
        weaponMount.rotation.set(0.35, 0.85, -0.55);
      } else if ((st.meleeTimer || 0) > 0) {
        const mp = 1 - st.meleeTimer / 0.24;
        const swing = (-1.35 + mp * 2.75) * (st.meleeSign || 1);
        const reach = Math.sin(mp * Math.PI);
        weaponMount.rotation.set(0.18, swing, 0.25);
        weaponMount.position.set(
          (-0.18 + Math.sin(swing) * 0.18) * hScale,
          (1.18 + chestBobY) * hScale,
          (0.22 + reach * 0.24) * hScale
        );
      } else if (st.reloading) {
        const rp = st.reloadProgress || 0;
        const dip = Math.sin(rp * Math.PI);
        weaponMount.rotation.set(-0.38 * dip, 0.34 * dip, -0.36 * dip);
        weaponMount.position.set(
          (mx + 0.04 * dip) * hScale,
          (my - 0.03 * dip) * hScale + chestBobY,
          (mz + 0.04 * dip) * hScale
        );
      } else {
        const kick = Math.min(0.12, (st.recoilKick || 0) * 0.11);
        const swapDip = (st.swapTimer || 0) > 0 ? Math.sin((st.swapTimer / 0.18) * Math.PI) : 0;
        const sideSway = (st.speed || 0) > 0.4 ? Math.sin(st.walkCycle || 0) * 0.015 : 0;
        const aimX = hasFrontShield ? -0.18 : mx;
        const aimY = hasFrontShield ? 1.24 : my;
        const aimZ = hasFrontShield ? 0.22 : mz;
        weaponMount.rotation.set(-kick * 1.15 - swapDip * 0.45, swapDip * 0.35, 0);
        weaponMount.position.set(
          (aimX + sideSway) * hScale,
          (aimY - swapDip * 0.16) * hScale + chestBobY,
          (aimZ - kick - swapDip * 0.08) * hScale
        );
      }
    }

    // 3. 双臂 2 节解析 IK：把右手掌精准锁死在握把上、左手掌精准锁死在护木/辅助托枪/防爆盾握柄上！
    if (bones && weaponMount && !isRolling) {
      root.updateMatrixWorld(true);

      // 右手精确握住枪械握把（随射击后座、换弹倾斜、撬棍挥砍实时联动）
      const [rgx, rgy, rgz] = gripSpec.rightGrip;
      _wTarget.set(rgx * weaponScale, rgy * weaponScale, rgz * weaponScale);
      weaponMount.localToWorld(_wTarget);
      _wPole.set(-0.62 * hScale, 0.72 * hScale, -0.38 * hScale);
      rollPivot.localToWorld(_wPole);
      solveTwoBoneIK(bones.RightArm, bones.RightForeArm, bones.RightHand, _wTarget, _wPole);

      // 左手精确抓握：防爆盾握柄 / 换弹腰间取弹匣动作 / 枪械前护木 / 单手撬棍防卫姿
      if (hasFrontShield) {
        _wTarget.set(0.24 * hScale, 1.14 * hScale, 0.28 * hScale);
        rollPivot.localToWorld(_wTarget);
      } else if (st.reloading) {
        const rp = st.reloadProgress || 0;
        if (rp < 0.45) {
          // 下探至腰间战术弹匣袋抓取新弹匣
          const t = Math.sin((rp / 0.45) * Math.PI * 0.5);
          _wTarget.set((0.12 * t + 0.02 * (1 - t)) * hScale, (1.20 - 0.30 * t) * hScale, (0.34 - 0.20 * t) * hScale);
          rollPivot.localToWorld(_wTarget);
        } else {
          // 将新弹匣稳稳推入枪身弹匣井
          const t = Math.min(1, (rp - 0.45) / 0.42);
          _wTarget.set(0.02 * weaponScale, (-0.12 + 0.09 * t) * weaponScale, 0.24 * weaponScale);
          weaponMount.localToWorld(_wTarget);
        }
      } else if ((st.meleeTimer || 0) > 0 || !gripSpec.leftGrip) {
        _wTarget.set(0.22 * hScale, 1.18 * hScale, 0.22 * hScale);
        rollPivot.localToWorld(_wTarget);
      } else {
        const [lgx, lgy, lgz] = gripSpec.leftGrip;
        _wTarget.set(lgx * weaponScale, lgy * weaponScale, lgz * weaponScale);
        weaponMount.localToWorld(_wTarget);
      }
      _wPole.set(0.62 * hScale, 0.70 * hScale, -0.22 * hScale);
      rollPivot.localToWorld(_wPole);
      solveTwoBoneIK(bones.LeftArm, bones.LeftForeArm, bones.LeftHand, _wTarget, _wPole);

      // 手指自然弯曲抓握（告别摊开手掌）
      const fingerCurl = 0.82;
      if (bones.RightHandIndex1) bones.RightHandIndex1.rotation.x = fingerCurl;
      if (bones.RightHandMiddle1) bones.RightHandMiddle1.rotation.x = fingerCurl * 1.15;
      if (bones.RightHandRing1) bones.RightHandRing1.rotation.x = fingerCurl * 1.2;
      if (bones.RightHandPinky1) bones.RightHandPinky1.rotation.x = fingerCurl * 1.2;
      if (bones.LeftHandIndex1) bones.LeftHandIndex1.rotation.x = fingerCurl;
      if (bones.LeftHandMiddle1) bones.LeftHandMiddle1.rotation.x = fingerCurl * 1.1;
      if (bones.LeftHandRing1) bones.LeftHandRing1.rotation.x = fingerCurl * 1.15;
    }

    // 近战挥砍刀光拖尾
    if (slashMesh && slashMat) {
      if ((st.meleeTimer || 0) > 0) {
        const mp = 1 - st.meleeTimer / 0.24;
        slashMesh.visible = true;
        slashMesh.rotation.z = (-1.1 + mp * 2.2) * (st.meleeSign || 1);
        slashMat.opacity = Math.sin(mp * Math.PI) * 0.85;
      } else {
        slashMesh.visible = false;
      }
    }

    if (muzzleMat) {
      const showMuzzle = (st.muzzleTimer || 0) > 0;
      muzzleMat.opacity = showMuzzle ? 0.94 : 0;
      if (showMuzzle && muzzleMat.userData?.flashGroup) {
        muzzleMat.userData.flashGroup.visible = true;
        muzzleMat.userData.flashGroup.rotation.z += 1.7;
      } else if (muzzleMat.userData?.flashGroup) {
        muzzleMat.userData.flashGroup.visible = false;
      }
    }

    // 温和受击闪烁（保留军工涂装基础自亮，避免发黑或过白）
    if (rig?.bodyMats) {
      const hf = (st.hitFlash || 0) > 0;
      const burning = (st.burnTimer || 0) > 0;
      for (const m of rig.bodyMats) {
        if (hf) {
          m.emissive.setHex(0xffe0b2);
          m.emissiveIntensity = 0.42;
        } else if (burning) {
          m.emissive.setHex(0xd9551e);
          m.emissiveIntensity = 0.35;
        } else {
          m.emissive.setHex(m.userData?.baseEmissiveHex ?? 0x000000);
          m.emissiveIntensity = m.userData?.baseEmissiveIntensity ?? 0;
        }
      }
    }
    animBlend += dt;
    return animBlend;
  };
}

// === 3. 玩家海事突击队员（真实 49 节骨骼士兵 + 手持实模枪械 + 近战挥砍刀光 + 翻滚/换弹脚下弧）===
export function buildCommandoActor(skinId = 'navy', assetBank = null) {
  const skin = COMMANDO_SKINS[skinId] || COMMANDO_SKINS.navy;
  const root = new THREE.Group();
  const rollPivot = new THREE.Group();
  root.add(rollPivot);

  const shadow = createContactShadow({ radius: 0.72, opacity: 0.42 });
  shadow.userData.noShadow = true;
  root.add(shadow);

  const rig = assetBank?.cloneSoldier({
    tintHex: skin.primary,
    visorHex: skin.visor,
    visorEmissive: 1.5,
    targetHeight: 1.84,
  });

  let packMat = null;
  let trimMat = null;
  if (rig) {
    rollPivot.add(rig.model);
    // 给士兵背部加战术通讯包与识别灯条（增强俯视角玩家辨识度）
    packMat = brushedMetalMat(skin.pack, 0.56, 0.44);
    trimMat = new THREE.MeshStandardMaterial({
      color: skin.trim,
      emissive: skin.trim,
      emissiveIntensity: 1.15,
      roughness: 0.34,
      metalness: 0.4,
    });
    const pack = createRoundedBox({ width: 0.34, height: 0.40, depth: 0.16, radius: 0.03, material: packMat });
    pack.position.set(0, 1.24, -0.22);
    const beacon = createRoundedBox({ width: 0.22, height: 0.055, depth: 0.04, radius: 0.01, material: trimMat });
    beacon.position.set(0, 1.38, -0.31);
    const antenna = new THREE.Mesh(SHARED_GEO.cyl, brushedMetalMat(0x28323d, 0.4, 0.7));
    antenna.scale.set(0.014, 0.48, 0.014);
    antenna.position.set(-0.12, 1.62, -0.26);
    enableShadows(pack, true, false);
    rollPivot.add(pack, beacon, antenna);
  } else {
    // 极端离线兜底
    const body = createRoundedBox({ width: 0.56, height: 1.72, depth: 0.38, radius: 0.12, material: matteMat(skin.primary) });
    body.position.y = 0.86;
    rollPivot.add(body);
  }

  // 右手战术武器挂点（Three.js 右手坐标系 +Z 朝前时右手为 -X）
  const weaponMount = new THREE.Group();
  weaponMount.position.set(-0.26, 1.14, 0.28);
  rollPivot.add(weaponMount);

  // 3D 多片十字星芒枪口火舌（彻底告别白色椭球块）
  const muzzleMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(3.4, 2.25, 0.85),
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const muzzleFlash = new THREE.Group();
  const finA = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.58, 4), muzzleMat);
  finA.rotation.x = Math.PI * 0.5;
  finA.position.z = 0.26;
  const finB = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.12), muzzleMat);
  finB.position.z = 0.08;
  const finC = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.42), muzzleMat);
  finC.position.z = 0.08;
  const finD = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.09), muzzleMat);
  finD.rotation.z = Math.PI * 0.25;
  finD.position.z = 0.06;
  muzzleFlash.add(finA, finB, finC, finD);
  muzzleFlash.traverse(c => { c.userData.noShadow = true; });
  muzzleFlash.position.set(0, 0.06, 1.02);
  muzzleFlash.visible = false;
  muzzleMat.userData = { flashGroup: muzzleFlash };
  weaponMount.add(muzzleFlash);

  // 近战撬棍挥砍扇形刀光
  const slashMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.4, 1.7, 0.65),
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const slashMesh = new THREE.Mesh(new THREE.RingGeometry(0.65, 2.05, 18, 1, -0.75, 1.5), slashMat);
  slashMesh.userData.noShadow = true;
  slashMesh.rotation.x = -Math.PI / 2;
  slashMesh.position.set(0, 0.95, 0.25);
  slashMesh.visible = false;
  root.add(slashMesh);

  // 脚下战术指示环（防弹板就绪蓝环 + 隐忍/翻滚状态微光）
  const panHaloMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.55, 1.9, 2.3),
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const panHalo = new THREE.Mesh(SHARED_GEO.ring, panHaloMat);
  panHalo.userData.noShadow = true;
  panHalo.rotation.x = -Math.PI / 2;
  panHalo.scale.setScalar(0.88);
  panHalo.position.y = 0.06;
  root.add(panHalo);

  // 脚下世界空间换弹/翻滚细环
  const footArcMat = new THREE.MeshBasicMaterial({
    color: 0xf5b041,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const footArc = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.76, 32), footArcMat);
  footArc.userData.noShadow = true;
  footArc.rotation.x = -Math.PI / 2;
  footArc.position.y = 0.05;
  root.add(footArc);

  let currentWeaponMesh = null;
  let currentWeaponType = 'pistol';
  function setWeaponModel(modelType, glbTint = null) {
    currentWeaponType = modelType || 'pistol';
    if (currentWeaponMesh) weaponMount.remove(currentWeaponMesh);
    currentWeaponMesh = buildWeaponMesh(currentWeaponType, assetBank, { useGlb: true, tintHex: glbTint });
    weaponMount.add(currentWeaponMesh);
    const spec = WEAPON_GRIP_SPECS[currentWeaponType] || WEAPON_GRIP_SPECS.rifle;
    muzzleFlash.position.set(0, 0.06, spec.muzzleZ);
  }

  function applySkin(newSkinId) {
    const s = COMMANDO_SKINS[newSkinId] || COMMANDO_SKINS.navy;
    if (rig?.bodyMats) {
      for (const m of rig.bodyMats) {
        m.color.setHex(s.primary).multiplyScalar(1.58);
        m.userData = m.userData || {};
        m.userData.baseEmissiveHex = s.primary;
        m.emissive.setHex(s.primary);
        m.emissiveIntensity = m.userData.baseEmissiveIntensity ?? 0.09;
      }
    }
    if (rig?.visorMat) {
      rig.visorMat.color.setHex(s.visor);
      rig.visorMat.emissive.setHex(s.visor);
    }
    if (packMat) packMat.color.setHex(s.pack);
    if (trimMat) {
      trimMat.color.setHex(s.trim);
      trimMat.emissive.setHex(s.trim);
    }
  }

  setWeaponModel('pistol');

  const updateAnim = createRiggedAnimDriver(rig, {
    root,
    rollPivot,
    weaponMount,
    muzzleMat,
    slashMesh,
    slashMat,
    hScale: 1.84 / 1.84,
    getWeaponType: () => currentWeaponType,
  });

  return {
    root,
    bodyPivot: rollPivot,
    weaponMount,
    muzzleFlash,
    muzzleMat,
    panHaloMat,
    footArc,
    footArcMat,
    setWeaponModel,
    applySkin,
    updateAnim,
    mats: rig?.bodyMats || [],
  };
}

// === 4. 7 类海港敌兵 + 终局外骨骼 Boss（全部实模士兵骨架 + 兵种专属装备 + 警觉"!" + 瞄准闪光预警）===
export function buildEnemyActor(typeId, assetBank = null, textures = null) {
  const cfg = ENEMY_TYPES[typeId] || ENEMY_TYPES.sailor;
  const root = new THREE.Group();
  const rollPivot = new THREE.Group();
  root.add(rollPivot);

  const shadow = createContactShadow({ radius: cfg.radius * 1.18, opacity: 0.42 });
  shadow.userData.noShadow = true;
  root.add(shadow);

  // 头顶警觉 "!" 标识（进房错峰唤醒时弹出）
  const alertMat = new THREE.SpriteMaterial({
    map: textures?.alertTex || null,
    transparent: true,
    opacity: 0,
    depthTest: false,
  });
  const alertSprite = new THREE.Sprite(alertMat);
  alertSprite.scale.set(0.72, 0.72, 1);
  alertSprite.position.set(0, cfg.isBoss ? 4.2 : 2.55, 0);
  alertSprite.visible = false;
  root.add(alertSprite);

  // 攻击前摇枪口瞄准闪光预警（0.35s 蓄力清晰可见）
  const telegraphMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(3.0, 1.85, 0.45),
    transparent: true,
    opacity: 0,
    toneMapped: false,
  });
  const telegraphGlint = new THREE.Mesh(SHARED_GEO.sphere, telegraphMat);
  telegraphGlint.userData.noShadow = true;
  telegraphGlint.scale.setScalar(0.18);
  telegraphGlint.position.set(-0.26, cfg.isBoss ? 1.85 : 1.18, cfg.isBoss ? 1.55 : 0.95);
  rollPivot.add(telegraphGlint);

  // 自爆四旋翼货港无人机
  if (cfg.kamikaze) {
    const bodyMat = brushedMetalMat(0x3a4450, 0.42, 0.72);
    const armMat = brushedMetalMat(0x232a32, 0.48, 0.76);
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0xff3b3b,
      emissive: 0xff3b3b,
      emissiveIntensity: 1.9,
      roughness: 0.25,
    });
    const hull = createRoundedBox({ width: 0.62, height: 0.26, depth: 0.72, radius: 0.08, material: bodyMat });
    hull.position.y = 1.25;
    const payload = new THREE.Mesh(SHARED_GEO.sphere, accentMat);
    payload.scale.set(0.24, 0.22, 0.24);
    payload.position.set(0, 1.08, 0);
    const rotors = [];
    const offsets = [[-0.48, -0.48], [0.48, -0.48], [-0.48, 0.48], [0.48, 0.48]];
    for (const [ox, oz] of offsets) {
      const arm = createRoundedBox({ width: 0.65, height: 0.06, depth: 0.08, radius: 0.02, material: armMat });
      arm.position.set(ox * 0.5, 1.28, oz * 0.5);
      arm.rotation.y = Math.atan2(ox, oz);
      const guard = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.025, 6, 16), armMat);
      guard.rotation.x = Math.PI / 2;
      guard.position.set(ox, 1.32, oz);
      const blade = createRoundedBox({ width: 0.40, height: 0.02, depth: 0.06, radius: 0.005, material: brushedMetalMat(0xd49428, 0.4, 0.6) });
      blade.position.set(ox, 1.34, oz);
      rollPivot.add(arm, guard, blade);
      rotors.push(blade);
    }
    rollPivot.add(hull, payload);
    enableShadows(rollPivot, true, true);

    const warnRingMat = new THREE.MeshBasicMaterial({
      map: textures?.warningRingTex || null,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const warnRing = new THREE.Mesh(new THREE.PlaneGeometry(cfg.explosionRadius * 2, cfg.explosionRadius * 2), warnRingMat);
    warnRing.userData.noShadow = true;
    warnRing.rotation.x = -Math.PI / 2;
    warnRing.position.y = 0.06;
    root.add(warnRing);

    return {
      root,
      body: rollPivot,
      alertSprite,
      alertMat,
      telegraphGlint,
      telegraphMat,
      droneRotors: rotors,
      warnRingMat,
      mats: [bodyMat, accentMat],
      updateAnim: (dt, st) => {
        for (const r of rotors) r.rotation.y += dt * 24;
        rollPivot.position.y = Math.sin((st.walkCycle || 0) * 1.4) * 0.14;
        if (st.arming) {
          warnRingMat.opacity = 0.85;
          accentMat.emissiveIntensity = 3.2;
        } else {
          warnRingMat.opacity = 0;
        }
      },
    };
  }

  // 人形敌兵与 Boss：全部使用 49 节骨骼写实士兵
  const targetH = cfg.isBoss ? 2.95 : typeId === 'heavy' ? 2.15 : 1.78;
  const rig = assetBank?.cloneSoldier({
    tintHex: cfg.color,
    visorHex: cfg.accent,
    visorEmissive: cfg.isBoss ? 2.1 : 1.65,
    targetHeight: targetH,
  });

  if (rig) {
    rollPivot.add(rig.model);
  } else {
    const fb = createRoundedBox({ width: 0.56, height: targetH, depth: 0.38, radius: 0.12, material: matteMat(cfg.color) });
    fb.position.y = targetH * 0.5;
    rollPivot.add(fb);
  }

  const weaponMount = new THREE.Group();
  const hScale = targetH / 1.82;
  weaponMount.position.set(-0.11 * hScale, 1.23 * hScale, 0.14 * hScale);
  rollPivot.add(weaponMount);
  // 枪口蓄力闪光直接挂在武器挂点枪口尖端，精准对齐枪管
  rollPivot.remove(telegraphGlint);
  weaponMount.add(telegraphGlint);

  const armorMat = brushedMetalMat(0x28313c, 0.38, 0.76);
  const accentGlowMat = new THREE.MeshStandardMaterial({
    color: cfg.accent,
    emissive: cfg.accent,
    emissiveIntensity: 1.7,
    roughness: 0.28,
  });

  let enemyGunType = 'pistol';
  let bossArmorParts = [];
  let bossRotors = [];
  if (cfg.hasFrontShield) {
    // 真实防爆盾：紧贴左前臂握柄（左手 IK 实握盾背把手，右手持枪从右侧探出）
    const shieldGroup = new THREE.Group();
    const frame = createRoundedBox({ width: 1.02, height: 1.44, depth: 0.10, radius: 0.03, material: armorMat });
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(0.66, 0.25, 0.12),
      new THREE.MeshStandardMaterial({ color: 0x64b5f6, transparent: true, opacity: 0.45, roughness: 0.12, metalness: 0.3 })
    );
    glass.position.set(0, 0.36, 0.01);
    const stripe = createRoundedBox({ width: 0.94, height: 0.11, depth: 0.12, radius: 0.01, material: accentGlowMat });
    stripe.position.set(0, 0.08, 0.01);
    shieldGroup.add(frame, glass, stripe);
    shieldGroup.position.set(0.24, 1.04, 0.38);
    enableShadows(shieldGroup, true, true);
    rollPivot.add(shieldGroup);
    enemyGunType = 'pistol';
    weaponMount.add(buildWeaponMesh('pistol', assetBank, { useGlb: false }));
  } else if (typeId === 'heavy') {
    const padL = createRoundedBox({ width: 0.34, height: 0.28, depth: 0.36, radius: 0.05, material: armorMat });
    padL.position.set(-0.48, 1.56, 0);
    const padR = padL.clone(); padR.position.x = 0.48;
    const drumPack = createRoundedBox({ width: 0.56, height: 0.56, depth: 0.28, radius: 0.05, material: brushedMetalMat(0xb86224, 0.48, 0.52) });
    drumPack.position.set(0, 1.38, -0.34);
    enableShadows(padL, true, true); enableShadows(padR, true, true); enableShadows(drumPack, true, true);
    rollPivot.add(padL, padR, drumPack);
    enemyGunType = 'shotgun';
    const sg = buildWeaponMesh('shotgun', assetBank, { useGlb: false });
    sg.scale.setScalar(1.18);
    weaponMount.add(sg);
  } else if (cfg.isBoss) {
    // 铁锚统领重型海港机甲外骨骼：CC0 机甲重甲胸壳 + 雷达圆顶头盔 + 双联旋转加特林机炮 + 可碎裂肩甲
    const torsoGlb = assetBank?.cloneBossPart('boss_torso', 1.25, { tintHex: 0x7c2d28, colorBoost: 1.18 });
    if (torsoGlb) {
      torsoGlb.position.set(0, 1.18, 0.02);
      rollPivot.add(torsoGlb);
    }
    const headGlb = assetBank?.cloneBossPart('boss_head', 0.62, { tintHex: 0x3b444f, colorBoost: 1.25 });
    if (headGlb) {
      headGlb.position.set(0, 2.38, 0.04);
      rollPivot.add(headGlb);
    }
    const podL = createRoundedBox({ width: 0.68, height: 0.72, depth: 0.78, radius: 0.06, material: armorMat });
    podL.position.set(-1.02, 2.32, -0.06);
    const podR = podL.clone(); podR.position.x = 1.02;
    const core = new THREE.Mesh(SHARED_GEO.sphere, accentGlowMat);
    core.scale.setScalar(0.34);
    core.position.set(0, 1.92, 0.54);
    const collar = createRoundedBox({ width: 1.32, height: 0.28, depth: 0.76, radius: 0.05, material: brushedMetalMat(0x8c2a24, 0.48, 0.60) });
    collar.position.set(0, 2.22, -0.04);
    enableShadows(podL, true, true); enableShadows(podR, true, true); enableShadows(collar, true, true);
    rollPivot.add(podL, podR, core, collar);
    bossArmorParts.push(podL, podR);

    enemyGunType = 'lmg';
    const gatlingGlb = assetBank?.cloneBossPart('boss_gatling', 0.92, { tintHex: 0x525d6b, colorBoost: 1.3 });
    if (gatlingGlb) {
      gatlingGlb.position.set(0, -0.34, 0.42);
      weaponMount.add(gatlingGlb);
      if (gatlingGlb.userData?.rotors?.length) bossRotors.push(...gatlingGlb.userData.rotors);
      const offhandGat = assetBank.cloneBossPart('boss_gatling', 0.72, { tintHex: 0x454f5c, colorBoost: 1.25 });
      if (offhandGat) {
        offhandGat.position.set(0.95, 1.48, 0.25);
        rollPivot.add(offhandGat);
        if (offhandGat.userData?.rotors?.length) bossRotors.push(...offhandGat.userData.rotors);
      }
    } else {
      const rotary = buildWeaponMesh('lmg', assetBank, { useGlb: true });
      rotary.scale.setScalar(1.55);
      weaponMount.add(rotary);
    }
  } else {
    enemyGunType = cfg.isLaserSniper ? 'sniper' : typeId === 'raider' ? 'smg' : typeId === 'sapper' ? 'rifle' : 'pistol';
    weaponMount.add(buildWeaponMesh(enemyGunType, assetBank, { useGlb: false }));
  }

  const gunSpec = WEAPON_GRIP_SPECS[enemyGunType] || WEAPON_GRIP_SPECS.rifle;
  telegraphGlint.position.set(0, 0.06, gunSpec.muzzleZ * (cfg.isBoss ? 1.55 : typeId === 'heavy' ? 1.18 : 1.0));

  // 精简世界血条（普通敌兵满血自动隐藏、受伤显现 + 白色延迟扣血残影 + 独立护甲蓝条）
  const barW = cfg.isBoss ? 2.4 : 0.96;
  const innerW = cfg.isBoss ? 2.32 : 0.88;
  const hpBg = new THREE.Mesh(
    new THREE.PlaneGeometry(barW, 0.12),
    new THREE.MeshBasicMaterial({ color: 0x0b1016, transparent: true, opacity: 0.86, side: THREE.DoubleSide })
  );
  hpBg.userData.noShadow = true;
  hpBg.position.set(0, cfg.isBoss ? 3.55 : targetH + 0.34, 0);
  hpBg.visible = Boolean(cfg.isBoss);

  const hpLagGeo = new THREE.PlaneGeometry(innerW, 0.075);
  hpLagGeo.translate(innerW * 0.5, 0, 0);
  const hpLag = new THREE.Mesh(hpLagGeo, new THREE.MeshBasicMaterial({ color: 0xfff3d6, side: THREE.DoubleSide }));
  hpLag.userData.noShadow = true;
  hpLag.position.set(-innerW * 0.5, 0, 0.008);

  const hpFgGeo = new THREE.PlaneGeometry(innerW, 0.075);
  hpFgGeo.translate(innerW * 0.5, 0, 0);
  const hpFg = new THREE.Mesh(hpFgGeo, new THREE.MeshBasicMaterial({ color: cfg.isBoss ? 0xe5962c : 0xe04848, side: THREE.DoubleSide }));
  hpFg.userData.noShadow = true;
  hpFg.position.set(-innerW * 0.5, 0, 0.015);
  hpBg.add(hpLag, hpFg);

  let armorFg = null;
  if ((cfg.armor || 0) > 0) {
    const arGeo = new THREE.PlaneGeometry(innerW, 0.042);
    arGeo.translate(innerW * 0.5, 0, 0);
    armorFg = new THREE.Mesh(arGeo, new THREE.MeshBasicMaterial({ color: 0x6cc2e6, side: THREE.DoubleSide }));
    armorFg.userData.noShadow = true;
    armorFg.position.set(-innerW * 0.5, 0.085, 0.015);
    hpBg.add(armorFg);
  }
  root.add(hpBg);

  const updateAnim = createRiggedAnimDriver(rig, {
    root,
    rollPivot,
    weaponMount,
    muzzleMat: null,
    hScale: targetH / 1.84,
    hasFrontShield: Boolean(cfg.hasFrontShield),
    getWeaponType: () => enemyGunType,
    isBoss: Boolean(cfg.isBoss),
  });

  return {
    root,
    body: rollPivot,
    hpBg,
    hpFg,
    hpLag,
    armorFg,
    alertSprite,
    alertMat,
    telegraphGlint,
    telegraphMat,
    bossArmorParts,
    bossRotors,
    mats: rig?.bodyMats || [],
    updateAnim,
  };
}

// === 5. 可辨认 3D 掉落物（CC0 GLB 实枪 / 弹药箱 / 急救箱 / 海港筹码 / 肾上腺素针）===
export function buildPickupMesh(kind, weaponId = null, assetBank = null) {
  const g = new THREE.Group();

  if (kind === 'weapon') {
    const wCfg = WEAPONS[weaponId];
    const gun = buildWeaponMesh(wCfg?.modelType || 'rifle', assetBank, { useGlb: true, tintHex: wCfg?.glbTint ?? null });
    gun.scale.setScalar(1.32);
    gun.position.set(0, 0.34, -0.32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.55, 1.75, 2.2),
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.52, 0.64, 28), ringMat);
    ring.userData.noShadow = true;
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    g.add(gun, ring);
    return g;
  }

  if (kind === 'chips') {
    const goldMat = brushedMetalMat(0xf2b438, 0.28, 0.85);
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, emissive: 0xd97706, emissiveIntensity: 0.55, roughness: 0.3 });
    for (let i = 0; i < 3; i++) {
      const coin = new THREE.Mesh(SHARED_GEO.cyl, i === 2 ? rimMat : goldMat);
      coin.scale.set(0.24, 0.055, 0.24);
      coin.position.set((i - 1) * 0.06, 0.08 + i * 0.06, (i % 2) * 0.04);
      g.add(coin);
    }
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.26, 0.33, 20),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.58, side: THREE.DoubleSide })
    );
    ring.userData.noShadow = true;
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    g.add(ring);
    return g;
  }

  if (kind === 'adrenaline') {
    const barrel = new THREE.Mesh(
      SHARED_GEO.cyl,
      new THREE.MeshStandardMaterial({ color: 0x38f8c4, emissive: 0x10b981, emissiveIntensity: 1.15, roughness: 0.22, metalness: 0.2 })
    );
    barrel.scale.set(0.08, 0.44, 0.08);
    barrel.rotation.z = Math.PI * 0.32;
    barrel.position.y = 0.28;
    const cap = new THREE.Mesh(SHARED_GEO.cyl, brushedMetalMat(0xe2e8f0, 0.35, 0.8));
    cap.scale.set(0.095, 0.12, 0.095);
    cap.rotation.z = Math.PI * 0.32;
    cap.position.set(-0.18, 0.39, 0);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.42, 22),
      new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
    );
    ring.userData.noShadow = true;
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    g.add(barrel, cap, ring);
    return g;
  }

  if (kind === 'ammo') {
    const box = assetBank?.cloneProp('ammo_box', 0.34, { tintHex: 0xdcb464, minRoughness: 0.62 });
    if (box) {
      box.position.y = 0.02;
      g.add(box);
    } else {
      const fb = createRoundedBox({ width: 0.42, height: 0.28, depth: 0.30, radius: 0.03, material: brushedMetalMat(0x9a7832, 0.55, 0.5) });
      fb.position.y = 0.14;
      g.add(fb);
    }
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.39, 20),
      new THREE.MeshBasicMaterial({ color: 0xe5a038, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
    );
    ring.userData.noShadow = true;
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    g.add(ring);
    return g;
  }

  // 军用白绿急救箱（带醒目红十字徽章）
  const caseMat = matteMat(kind === 'medkit' ? 0xdde5dc : kind === 'firstaid' ? 0xd2dcd0 : 0xc8d2c6);
  const crossMat = new THREE.MeshStandardMaterial({ color: 0xc92a2a, emissive: 0x7a1616, emissiveIntensity: 0.45, roughness: 0.5 });
  const body = createRoundedBox({ width: 0.52, height: 0.22, depth: 0.38, radius: 0.03, material: caseMat });
  body.position.y = 0.14;
  const crossA = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.07), crossMat);
  crossA.position.y = 0.26;
  const crossB = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.03, 0.22), crossMat);
  crossB.position.y = 0.26;
  const handle = createRoundedBox({ width: 0.18, height: 0.05, depth: 0.05, radius: 0.01, material: brushedMetalMat(0x2d3640, 0.5, 0.7) });
  handle.position.set(0, 0.14, 0.21);
  g.add(body, crossA, crossB, handle);
  return enableShadows(g, true, true);
}

// === 5B. 走私黑市摊位 & 海难救援信标 3D 交互设施 ===
export function buildMarketStall(kind = 'weapon', weaponId = null, assetBank = null) {
  const g = new THREE.Group();
  const accentHex = kind === 'weapon' ? 0xf2a922 : kind === 'supply' ? 0x34d399 : 0xf43f5e;
  const counterMat = new THREE.MeshStandardMaterial({
    color: 0x586b7e,
    emissive: 0x162230,
    emissiveIntensity: 0.35,
    roughness: 0.56,
    metalness: 0.38,
  });
  const topMat = new THREE.MeshStandardMaterial({
    color: 0x7a8fa3,
    emissive: 0x1c2836,
    emissiveIntensity: 0.28,
    roughness: 0.44,
    metalness: 0.48,
  });
  const glowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(accentHex).multiplyScalar(1.65),
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  const base = createRoundedBox({ width: 1.56, height: 0.78, depth: 0.96, radius: 0.04, material: counterMat });
  base.position.y = 0.39;
  const top = createRoundedBox({ width: 1.66, height: 0.09, depth: 1.06, radius: 0.02, material: topMat });
  top.position.y = 0.82;
  const trim = new THREE.Mesh(new THREE.BoxGeometry(1.60, 0.06, 0.06), glowMat);
  trim.position.set(0, 0.74, 0.50);

  const ring = new THREE.Mesh(new THREE.RingGeometry(0.88, 1.02, 28), glowMat.clone());
  ring.userData.noShadow = true;
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;

  const display = new THREE.Group();
  display.position.set(0, 1.16, 0);
  if (kind === 'weapon' && weaponId) {
    const wCfg = WEAPONS[weaponId];
    const gun = buildWeaponMesh(wCfg?.modelType || 'rifle', assetBank, { useGlb: true, tintHex: wCfg?.glbTint ?? null });
    gun.scale.setScalar(1.22);
    gun.position.z = -0.25;
    display.add(gun);
  } else if (kind === 'supply') {
    const syr = buildPickupMesh('adrenaline', null, assetBank);
    syr.scale.setScalar(1.3);
    display.add(syr);
  } else {
    const prism = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.28, 0),
      new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0xe11d48, emissiveIntensity: 1.35, roughness: 0.25, metalness: 0.5 })
    );
    display.add(prism);
  }

  g.add(base, top, trim, ring, display);
  enableShadows(base, true, true);
  enableShadows(top, true, true);
  return { root: g, display, glowMat, ringMat: ring.material };
}

export function buildRescueBeacon() {
  const g = new THREE.Group();
  const baseMat = brushedMetalMat(0x2a3542, 0.52, 0.62);
  const cyanMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.35, 2.0, 2.5),
    transparent: true,
    opacity: 0.86,
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  const plinth = new THREE.Mesh(SHARED_GEO.cyl, baseMat);
  plinth.scale.set(0.82, 0.34, 0.82);
  plinth.position.y = 0.17;
  const mast = new THREE.Mesh(SHARED_GEO.cyl, brushedMetalMat(0x64748b, 0.4, 0.78));
  mast.scale.set(0.11, 1.85, 0.11);
  mast.position.y = 1.15;
  const orb = new THREE.Mesh(SHARED_GEO.sphere, cyanMat);
  orb.scale.setScalar(0.24);
  orb.position.y = 2.18;
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.45, 1.66, 36), cyanMat.clone());
  ring.userData.noShadow = true;
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;

  g.add(plinth, mast, orb, ring);
  enableShadows(plinth, true, true);
  enableShadows(mast, true, false);
  return { root: g, orb, orbMat: cyanMat, ring, ringMat: ring.material };
}

// === 6. 写实 CC0 港口交互道具（油桶 / 军用补给箱 / 木货箱 / 货仓铁架 / 储气罐 / 沙袋阵）===
export function buildFuelBarrel(assetBank = null) {
  const g = new THREE.Group();
  const glb = assetBank?.cloneProp('barrel_fuel', 1.12, {
    tintHex: 0xff5a46,
    colorBoost: 2.1,
    emissiveHex: 0x721c14,
    emissiveIntensity: 0.36,
    minRoughness: 0.56,
    maxMetalness: 0.35,
  });
  if (glb) {
    g.add(glb);
    // 醒目黄黑易燃警示环
    const band = new THREE.Mesh(SHARED_GEO.cyl, brushedMetalMat(0xf2b438, 0.48, 0.35));
    band.scale.set(0.39, 0.14, 0.39);
    band.position.y = 0.66;
    g.add(band);
  } else {
    const redMat = brushedMetalMat(0xc43c32, 0.48, 0.50);
    const body = new THREE.Mesh(SHARED_GEO.cyl, redMat);
    body.scale.set(0.40, 1.12, 0.40);
    body.position.y = 0.56;
    g.add(body);
  }
  const sh = createContactShadow({ radius: 0.54, opacity: 0.38 });
  sh.userData.noShadow = true;
  g.add(sh);
  return enableShadows(g, true, true);
}

// 真实军用掀盖军械补给箱（军绿烤漆铁箱 + 加强钢角 + 双卡扣 + 柔和呼吸信标，告别“黑色发光方块”）
export function buildLootboxMesh(assetBank = null) {
  const g = new THREE.Group();
  const palletMat = matteMat(0x6b543a);
  const oliveMat = brushedMetalMat(0x475c42, 0.60, 0.36);
  const steelMat = brushedMetalMat(0x2d3640, 0.44, 0.72);
  const stripeMat = brushedMetalMat(0xd69632, 0.52, 0.35);

  const pallet = createRoundedBox({ width: 1.24, height: 0.11, depth: 0.90, radius: 0.02, material: palletMat });
  pallet.position.y = 0.055;
  const body = createRoundedBox({ width: 1.08, height: 0.56, depth: 0.76, radius: 0.03, material: oliveMat });
  body.position.y = 0.39;
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.10, 0.07, 0.78), stripeMat);
  stripe.position.y = 0.46;

  // 铰链箱盖（开启时优雅向后掀开）
  const lid = new THREE.Group();
  lid.position.set(0, 0.67, -0.38);
  const lidTop = createRoundedBox({ width: 1.12, height: 0.14, depth: 0.80, radius: 0.03, material: oliveMat });
  lidTop.position.set(0, 0.07, 0.38);
  const latchL = createRoundedBox({ width: 0.09, height: 0.16, depth: 0.06, radius: 0.01, material: steelMat });
  latchL.position.set(-0.32, 0.0, 0.78);
  const latchR = latchL.clone();
  latchR.position.x = 0.32;
  const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.5, 0.45), toneMapped: false });
  const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.05), beaconMat);
  beacon.userData.noShadow = true;
  beacon.position.set(0, 0.14, 0.77);
  lid.add(lidTop, latchL, latchR, beacon);

  const sh = createContactShadow({ radius: 0.78, opacity: 0.38 });
  sh.userData.noShadow = true;
  g.add(pallet, body, stripe, lid, sh);
  enableShadows(g, true, true);
  return { root: g, lid, beacon, beaconMat };
}

// 写实港口掩体木箱堆（CC0 wooden_crate.glb + 自然原木提亮校准）
export function buildWoodenCrateObstacle(wMeters, dMeters, assetBank, textures) {
  const g = new THREE.Group();
  const crateOpts = { tintHex: 0xf4d6aa, colorBoost: 1.9, minRoughness: 0.80, maxMetalness: 0.08 };
  const glb = assetBank?.cloneProp('wooden_crate', 1.15, crateOpts);
  if (glb) {
    glb.position.set(-wMeters * 0.22, 0, 0);
    glb.rotation.y = 0.08;
    const glb2 = assetBank.cloneProp('wooden_crate', 1.02, crateOpts);
    glb2.position.set(wMeters * 0.22, 0, 0.08);
    glb2.rotation.y = Math.PI * 0.5 - 0.06;
    const top = assetBank.cloneProp('wooden_crate', 0.86, crateOpts);
    top.position.set(-0.08, 1.08, -0.05);
    top.rotation.y = 0.32;
    g.add(glb, glb2, top);
  } else {
    const mat = new THREE.MeshStandardMaterial({
      map: textures.woodCrateTex,
      bumpMap: textures.woodCrateBump,
      bumpScale: 0.04,
      roughness: 0.86,
      metalness: 0.04,
    });
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(wMeters * 0.88, 1.35, dMeters * 0.88), mat);
    b1.position.y = 0.675;
    g.add(b1);
  }
  return enableShadows(g, true, true);
}

// 军事错缝弧形沙袋工事（深橄榄灰土粗麻布色，彻底告别“米色皮沙发”感）
export function buildSandbagWall(wMeters, dMeters, assetBank) {
  const g = new THREE.Group();
  const horizontal = wMeters >= dMeters;
  const span = Math.max(wMeters, dMeters);
  const count = Math.max(2, Math.round(span / 0.74));
  const tones = [0x615d4c, 0x555243, 0x6b6653];
  for (let row = 0; row < 3; row++) {
    const n = row === 2 ? Math.max(1, count - 1) : count;
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) * 0.5) * 0.74 + (row % 2 === 1 ? 0.12 : 0);
      const curve = Math.cos(((i + 0.5) / Math.max(1, n) - 0.5) * 1.4) * 0.14;
      const bag = assetBank?.cloneProp('sandbag', 0.32, {
        stripMap: true,
        minRoughness: 0.94,
        maxMetalness: 0.02,
        tintHex: tones[(row + i) % tones.length],
      });
      if (bag) {
        bag.scale.multiply(new THREE.Vector3(0.92, 0.95, 0.96));
        if (horizontal) {
          bag.position.set(off, row * 0.27, curve + (row % 2 - 0.5) * 0.14);
          bag.rotation.y = Math.PI * 0.5 + (i % 2 ? 0.14 : -0.14);
          bag.rotation.z = (i % 3 - 1) * 0.05;
        } else {
          bag.position.set(curve + (row % 2 - 0.5) * 0.14, row * 0.27, off);
          bag.rotation.y = (i % 2 ? 0.14 : -0.14);
          bag.rotation.x = (i % 3 - 1) * 0.05;
        }
        g.add(bag);
      }
    }
  }
  return enableShadows(g, true, true);
}

// 海关货仓满载三层货架（CC0 钢货架 + 三层满满的木货箱/蓝帆布绑货/托盘，呈现真实繁忙货仓）
export function buildWarehouseRackObstacle(wMeters, dMeters, assetBank, textures) {
  const g = new THREE.Group();
  const horizontal = wMeters >= dMeters;
  const slots = Math.max(1, Math.round(Math.max(wMeters, dMeters) / 1.7));
  const crateMat = new THREE.MeshStandardMaterial({
    map: textures.woodCrateTex,
    bumpMap: textures.woodCrateBump,
    bumpScale: 0.035,
    roughness: 0.86,
    metalness: 0.04,
  });
  const tarpMat = matteMat(0x3a546d);
  const cartonMat = matteMat(0x8c7050);

  for (let i = 0; i < slots; i++) {
    const off = (i - (slots - 1) * 0.5) * 1.62;
    const cell = new THREE.Group();
    const rack = assetBank?.cloneProp('warehouse_rack', 2.55, { minRoughness: 0.65 });
    if (rack) cell.add(rack);

    // 三层货架均摆满不同尺寸与材质的海关查扣货物
    const c1 = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.58, 0.66), crateMat);
    c1.position.set(0, 0.36, 0);
    const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.48, 0.60), i % 2 === 0 ? tarpMat : cartonMat);
    c2.position.set(-0.28, 1.12, 0);
    const c3 = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.42, 0.56), crateMat);
    c3.position.set(0.32, 1.09, 0);
    const c4 = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.46, 0.58), i % 2 === 0 ? cartonMat : tarpMat);
    c4.position.set(0.04, 1.92, 0);
    cell.add(c1, c2, c3, c4);

    if (horizontal) {
      cell.position.set(off, 0, 0);
    } else {
      cell.position.set(0, 0, off);
      cell.rotation.y = Math.PI * 0.5;
    }
    g.add(cell);
  }
  return enableShadows(g, true, true);
}

// 工业储油罐站（混凝土基座 + 钢爬梯 + 压力表阀组 + 输油弯管 + 丙烷罐，告别裸灰圆柱）
export function buildFuelTankObstacle(wMeters, dMeters, assetBank, textures) {
  const g = new THREE.Group();
  const tankMat = new THREE.MeshStandardMaterial({
    color: 0xbec5cc,
    map: textures.industrialPlateTex,
    bumpMap: textures.industrialPlateBump,
    bumpScale: 0.055,
    roughness: 0.64,
    metalness: 0.38,
  });
  const steelMat = brushedMetalMat(0x36404a, 0.48, 0.72);
  const pipeMat = brushedMetalMat(0xc96c24, 0.48, 0.56);
  const rad = Math.min(wMeters, dMeters) * 0.42;

  // 混凝土底座台
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(rad * 1.12, rad * 1.18, 0.22, 18), matteMat(0x4b525a));
  plinth.position.y = 0.11;
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, 2.50, 20), tankMat);
  tank.position.y = 1.46;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(rad * 1.04, rad * 1.04, 0.14, 20), steelMat);
  cap.position.y = 2.74;
  const dome = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.36, rad * 0.36, 0.24, 12), steelMat);
  dome.position.set(0, 2.90, 0);
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(rad * 1.015, rad * 1.015, 0.22, 20), pipeMat);
  stripe.position.y = 2.02;

  // 侧面钢爬梯 + 输油管与手轮阀
  for (const sx of [-0.14, 0.14]) {
    const rail = new THREE.Mesh(SHARED_GEO.cyl, steelMat);
    rail.scale.set(0.025, 2.55, 0.025);
    rail.position.set(sx, 1.45, rad + 0.08);
    g.add(rail);
  }
  for (let ry = 0.45; ry <= 2.45; ry += 0.40) {
    const rung = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.035, 0.035), steelMat);
    rung.position.set(0, ry, rad + 0.08);
    g.add(rung);
  }
  const valvePipe = new THREE.Mesh(SHARED_GEO.cyl, pipeMat);
  valvePipe.scale.set(0.095, 2.1, 0.095);
  valvePipe.position.set(rad + 0.14, 1.15, 0);
  const elbow = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.16), pipeMat);
  elbow.position.set(rad + 0.02, 2.15, 0);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.025, 6, 12), brushedMetalMat(0xd94438, 0.45, 0.45));
  wheel.position.set(rad + 0.24, 1.22, 0);
  wheel.rotation.y = Math.PI * 0.5;
  g.add(plinth, tank, cap, dome, stripe, valvePipe, elbow, wheel);

  const p1 = assetBank?.cloneProp('propane_tank', 1.08, { tintHex: 0xd96838, minRoughness: 0.58 });
  if (p1) {
    p1.position.set(-rad - 0.22, 0, 0.26);
    g.add(p1);
  }
  return enableShadows(g, true, true);
}

// 港口泊位叉车（真实多部件工业掩体，带货叉与载货木箱）
export function buildHarborForklift(textures) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xd49428,
    map: textures.industrialPlateTex,
    roughness: 0.62,
    metalness: 0.32,
  });
  const darkSteel = brushedMetalMat(0x283038, 0.44, 0.74);
  const tireMat = matteMat(0x1b1e22);

  const chassis = createRoundedBox({ width: 1.42, height: 0.76, depth: 2.05, radius: 0.08, material: bodyMat });
  chassis.position.set(0, 0.62, -0.15);
  const counterWeight = createRoundedBox({ width: 1.44, height: 0.84, depth: 0.62, radius: 0.12, material: darkSteel });
  counterWeight.position.set(0, 0.66, -1.12);

  // 防滚驾驶室支架
  const roof = createRoundedBox({ width: 1.32, height: 0.10, depth: 1.28, radius: 0.03, material: darkSteel });
  roof.position.set(0, 2.05, -0.20);
  for (const [px, pz] of [[-0.58, -0.76], [0.58, -0.76], [-0.58, 0.36], [0.58, 0.36]]) {
    const post = new THREE.Mesh(SHARED_GEO.cyl, darkSteel);
    post.scale.set(0.055, 1.15, 0.055);
    post.position.set(px, 1.48, pz);
    g.add(post);
  }
  // 门架与双货叉
  for (const mx of [-0.42, 0.42]) {
    const mast = createRoundedBox({ width: 0.11, height: 2.45, depth: 0.14, radius: 0.02, material: darkSteel });
    mast.position.set(mx, 1.32, 0.92);
    const fork = createRoundedBox({ width: 0.12, height: 0.06, depth: 1.15, radius: 0.01, material: darkSteel });
    fork.position.set(mx, 0.24, 1.48);
    g.add(mast, fork);
  }
  // 4 只工业橡胶轮胎
  for (const [tx, tz, tr] of [[-0.76, 0.56, 0.34], [0.76, 0.56, 0.34], [-0.74, -0.82, 0.28], [0.74, -0.82, 0.28]]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(tr, tr, 0.24, 14), tireMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(tx, tr, tz);
    g.add(wheel);
  }
  // 货叉上的木货箱
  const crateMat = new THREE.MeshStandardMaterial({
    map: textures.woodCrateTex,
    bumpMap: textures.woodCrateBump,
    bumpScale: 0.04,
    roughness: 0.86,
    metalness: 0.04,
  });
  const cargo = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.92, 1.04), crateMat);
  cargo.position.set(0, 0.74, 1.52);

  g.add(chassis, counterWeight, roof, cargo);
  return enableShadows(g, true, true);
}

// 远景巨型锚泊集装箱货轮（赋予真实海港大世界纵深，绝非悬空方块岛）
export function buildCargoShip(x, z, rotY, textures) {
  const g = new THREE.Group();
  const hullDark = new THREE.MeshStandardMaterial({
    color: 0x2b3642,
    map: textures.industrialPlateTex,
    roughness: 0.72,
    metalness: 0.32,
  });
  const hullRed = matteMat(0x7c2e28);
  const bridgeWhite = matteMat(0xc8ced4);

  const lowerHull = createRoundedBox({ width: 11.5, height: 3.2, depth: 46, radius: 0.6, material: hullRed });
  lowerHull.position.y = 0.2;
  const upperHull = createRoundedBox({ width: 12.2, height: 4.0, depth: 48, radius: 0.5, material: hullDark });
  upperHull.position.y = 3.6;
  const bridge = createRoundedBox({ width: 10.6, height: 10.5, depth: 8.5, radius: 0.2, material: bridgeWhite });
  bridge.position.set(0, 10.2, -16.5);
  const bridgeWindow = new THREE.Mesh(
    new THREE.BoxGeometry(9.6, 1.4, 0.4),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.35, 0.55), toneMapped: false })
  );
  bridgeWindow.position.set(0, 13.4, -12.1);
  g.add(lowerHull, upperHull, bridge, bridgeWindow);

  // 甲板叠放集装箱矩阵
  const colors = [0x9e4234, 0x385e85, 0x3e6b62, 0xb27e36];
  for (let row = 0; row < 4; row++) {
    for (let col = -1; col <= 1; col++) {
      const layers = (row + Math.abs(col)) % 2 === 0 ? 2 : 1;
      for (let ly = 0; ly < layers; ly++) {
        const cm = new THREE.MeshStandardMaterial({
          color: colors[(row * 3 + col + ly + 8) % colors.length],
          map: textures.containerTex,
          roughness: 0.74,
          metalness: 0.22,
        });
        const cb = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.5, 6.2), cm);
        cb.position.set(col * 3.55, 6.85 + ly * 2.55, -5.5 + row * 7.2);
        g.add(cb);
      }
    }
  }
  g.position.set(x, -0.5, z);
  g.rotation.y = rotY;
  return g;
}

// Zone 3 海关货仓半封闭工业建筑框架（钢柱 + 顶梁桁架 + 工业悬吊灯，一眼区分室内货仓与露天码头）
export function buildWarehouseRoofTrusses(room, toWorldX, toWorldZ, textures) {
  const g = new THREE.Group();
  const steelMat = brushedMetalMat(0x2e3742, 0.52, 0.68);
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x5c6874,
    map: textures.industrialPlateTex,
    bumpMap: textures.industrialPlateBump,
    bumpScale: 0.04,
    roughness: 0.78,
    metalness: 0.30,
  });

  const leftX = toWorldX(room.x0) - 0.9;
  const rightX = toWorldX(room.x0 + room.w - 1) + 0.9;
  const topZ = toWorldZ(room.y0) - 0.9;
  const botZ = toWorldZ(room.y0 + room.h - 1) + 0.9;
  const spanX = rightX - leftX;

  // 左右两侧工业库房钢板外墙（高度 3.4m，视野通透不遮挡俯视镜头，同时完整呈现室内仓库工业感）
  const sideWallH = 3.4;
  const sideLen = Math.max(4, botZ - topZ);
  const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.45, sideWallH, sideLen), wallMat);
  wallL.position.set(leftX - 0.4, sideWallH * 0.5, (topZ + botZ) * 0.5);
  const wallR = wallL.clone();
  wallR.position.x = rightX + 0.4;
  g.add(wallL, wallR);

  // 沿左右库墙立工字钢柱 + 侧壁悬挑工业冷白投光灯（彻底取消横跨视野的南向横梁）
  const steps = Math.max(2, Math.floor(room.h / 4));
  for (let i = 0; i <= steps; i++) {
    const tz = topZ + (i / steps) * (botZ - topZ);
    const colL = new THREE.Mesh(new THREE.BoxGeometry(0.46, 3.85, 0.46), steelMat);
    colL.position.set(leftX + 0.08, 1.92, tz);
    const colR = colL.clone();
    colR.position.x = rightX - 0.08;
    g.add(colL, colR);

    if (i > 0 && i < steps) {
      const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.85, 2.2, 2.5), toneMapped: false });
      const lampL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.95), lampMat);
      lampL.userData.noShadow = true;
      lampL.position.set(leftX + 0.42, 3.35, tz);
      const lampR = lampL.clone();
      lampR.position.x = rightX - 0.42;
      g.add(lampL, lampR);
    }
  }
  return enableShadows(g, true, true);
}

// 战场中段空降增援降落伞（还原原版 POBG 标志性空降援军演出）
export function buildParachuteCanopy() {
  const g = new THREE.Group();
  const domeMat = matteMat(0x526449);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1.45, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.52), domeMat);
  dome.position.y = 3.2;
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xd0d6dc });
  for (const [lx, lz] of [[-1.0, -0.7], [1.0, -0.7], [-1.0, 0.7], [1.0, 0.7]]) {
    const line = new THREE.Mesh(SHARED_GEO.cyl, lineMat);
    line.scale.set(0.015, 2.35, 0.015);
    line.position.set(lx * 0.5, 2.15, lz * 0.5);
    line.rotation.z = Math.atan2(lx, 2.2);
    line.rotation.x = -Math.atan2(lz, 2.2);
    g.add(line);
  }
  g.add(dome);
  return g;
}

export function buildAssaultChopper() {
  const g = new THREE.Group();
  const hullMat = brushedMetalMat(0x36414e, 0.48, 0.68);
  const trimMat = brushedMetalMat(0xd4922c, 0.48, 0.52);
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1b2b3a,
    emissive: 0x071018,
    emissiveIntensity: 0.2,
    roughness: 0.18,
    metalness: 0.65,
  });
  const rotorMat = brushedMetalMat(0x1f262e, 0.38, 0.78);

  const hull = createRoundedBox({ width: 2.2, height: 1.6, depth: 5.4, radius: 0.28, material: hullMat });
  const nose = createRoundedBox({ width: 1.72, height: 1.0, depth: 1.6, radius: 0.22, material: glassMat });
  nose.position.set(0, -0.1, 2.6);
  const tail = createRoundedBox({ width: 0.54, height: 0.6, depth: 4.4, radius: 0.1, material: hullMat });
  tail.position.set(0, 0.25, -4.4);
  const fin = createRoundedBox({ width: 0.16, height: 1.5, depth: 0.85, radius: 0.04, material: trimMat });
  fin.position.set(0, 0.9, -6.3);
  const wing = createRoundedBox({ width: 4.8, height: 0.2, depth: 1.05, radius: 0.05, material: trimMat });
  wing.position.set(0, -0.1, 0.3);

  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 1.15, 0.2);
  const b1 = createRoundedBox({ width: 9.2, height: 0.07, depth: 0.26, radius: 0.02, material: rotorMat });
  const b2 = createRoundedBox({ width: 0.26, height: 0.07, depth: 9.2, radius: 0.02, material: rotorMat });
  mainRotor.add(b1, b2);

  const rope = new THREE.Mesh(SHARED_GEO.cyl, new THREE.MeshBasicMaterial({ color: 0xd1d5db }));
  rope.userData.noShadow = true;
  rope.scale.set(0.04, 11.5, 0.04);
  rope.position.set(0, -6.4, 0.5);

  const cone = new THREE.Mesh(
    SHARED_GEO.cone,
    new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.08, depthWrite: false })
  );
  cone.userData.noShadow = true;
  cone.scale.set(3.2, 11.5, 3.2);
  cone.position.set(0, -6.4, 0.5);

  g.add(hull, nose, tail, fin, wing, mainRotor, rope, cone);
  enableShadows(g, true, false);
  return { root: g, mainRotor, rope, cone };
}

export function buildGantryCrane(x, z, rotY = 0) {
  const g = new THREE.Group();
  const redMat = brushedMetalMat(0xa63a2e, 0.55, 0.52);
  const yellowMat = brushedMetalMat(0xc9842c, 0.52, 0.48);

  const legOffsets = [[-4.5, -2.5], [4.5, -2.5], [-4.5, 2.5], [4.5, 2.5]];
  for (const [lx, lz] of legOffsets) {
    const leg = createRoundedBox({ width: 0.85, height: 14, depth: 0.85, radius: 0.06, material: redMat });
    leg.position.set(lx, 7, lz);
    g.add(leg);
  }
  const beam = createRoundedBox({ width: 22, height: 1.4, depth: 2.2, radius: 0.1, material: yellowMat });
  beam.position.set(2.5, 14.2, 0);
  const cab = createRoundedBox({ width: 2.2, height: 1.6, depth: 2.4, radius: 0.08, material: redMat });
  cab.position.set(6, 12.6, 0);
  const beacon = new THREE.Mesh(
    SHARED_GEO.sphere,
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 0.32, 0.24), toneMapped: false })
  );
  beacon.userData.noShadow = true;
  beacon.scale.setScalar(0.28);
  beacon.position.set(13.2, 15.1, 0);

  g.add(beam, cab, beacon);
  enableShadows(g, true, true);
  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  return g;
}

export function buildHarborLampPost(x, z, lampPoolTex, lampConeTex, rotY = 0, tintColor = null) {
  const g = new THREE.Group();
  const poleMat = brushedMetalMat(0x46525e, 0.46, 0.70);
  const hoodMat = brushedMetalMat(0x2d3640, 0.44, 0.76);
  const bulbCol = tintColor ? new THREE.Color(tintColor).multiplyScalar(2.2) : new THREE.Color(2.6, 1.65, 0.62);
  const bulbMat = new THREE.MeshBasicMaterial({ color: bulbCol, toneMapped: false });

  const base = new THREE.Mesh(SHARED_GEO.cyl, hoodMat);
  base.scale.set(0.26, 0.35, 0.26);
  base.position.y = 0.175;

  const pole = new THREE.Mesh(SHARED_GEO.cyl, poleMat);
  pole.scale.set(0.11, 5.4, 0.11);
  pole.position.y = 2.7;

  const arm = createRoundedBox({ width: 1.45, height: 0.12, depth: 0.16, radius: 0.02, material: poleMat });
  arm.position.set(0.58, 5.32, 0);

  const hood = createRoundedBox({ width: 0.64, height: 0.12, depth: 0.42, radius: 0.03, material: hoodMat });
  hood.position.set(1.06, 5.30, 0);

  const head = createRoundedBox({ width: 0.50, height: 0.09, depth: 0.30, radius: 0.02, material: bulbMat });
  head.userData.noShadow = true;
  head.position.set(1.06, 5.20, 0);

  // 柔和径向羽化灯头辉光 Sprite + 地面暖光斑（零硬边球体轮廓）
  const haloMat = new THREE.SpriteMaterial({
    map: lampPoolTex,
    color: tintColor ? new THREE.Color(tintColor).multiplyScalar(1.35) : new THREE.Color(1.45, 0.98, 0.48),
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.userData.noShadow = true;
  halo.scale.set(2.2, 2.2, 1);
  halo.position.set(1.06, 5.12, 0);

  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(8.8, 8.8),
    new THREE.MeshBasicMaterial({
      map: lampPoolTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  pool.userData.noShadow = true;
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(1.05, 0.045, 0);

  g.add(base, pole, arm, hood, head, halo, pool);
  enableShadows(g, true, true);
  g.position.set(x, 0, z);
  g.rotation.y = rotY;

  const lx = x + Math.cos(rotY) * 1.06;
  const lz = z - Math.sin(rotY) * 1.06;
  return { root: g, lightPos: [lx, 4.85, lz] };
}

// 3D 鱼叉弩箭实体（告别普通光条）
export function buildCrossbowBoltMesh() {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(SHARED_GEO.cyl, brushedMetalMat(0xb8c8d8, 0.3, 0.85));
  shaft.scale.set(0.028, 1.18, 0.028);
  shaft.rotation.x = Math.PI * 0.5;
  const tip = new THREE.Mesh(SHARED_GEO.cone, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 2.6, 3.2), toneMapped: false }));
  tip.scale.set(0.075, 0.26, 0.075);
  tip.rotation.x = Math.PI * 0.5;
  tip.position.z = 0.65;
  const finMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 2.0, 2.6), side: THREE.DoubleSide, toneMapped: false });
  const finA = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.24), finMat);
  finA.rotation.x = Math.PI * 0.5;
  finA.position.z = -0.45;
  const finB = finA.clone();
  finB.rotation.z = Math.PI * 0.5;
  g.add(shaft, tip, finA, finB);
  return g;
}

// 3D 立体火焰油污池（焦油底图 + 7 片动态升腾火焰舌，彻底告别平面橙圆盘）
export function buildFirePoolVisual(radius, firePoolTex, flameBladeTex) {
  const g = new THREE.Group();
  const baseMat = new THREE.MeshBasicMaterial({
    map: firePoolTex,
    color: new THREE.Color(1.45, 0.72, 0.32),
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    toneMapped: false,
  });
  const base = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2.05, radius * 2.05), baseMat);
  base.rotation.x = -Math.PI / 2;
  base.position.y = 0.05;
  g.add(base);

  const flames = [];
  const flameMat = new THREE.MeshBasicMaterial({
    map: flameBladeTex,
    color: new THREE.Color(2.2, 1.3, 0.55),
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + (i % 2) * 0.3;
    const d = i === 0 ? 0 : radius * (0.28 + (i % 3) * 0.18);
    const fh = 0.75 + (i % 3) * 0.28;
    const fw = 0.55 + (i % 2) * 0.22;
    const fGroup = new THREE.Group();
    const p1 = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), flameMat);
    const p2 = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), flameMat);
    p2.rotation.y = Math.PI * 0.5;
    fGroup.add(p1, p2);
    fGroup.position.set(Math.cos(a) * d, fh * 0.45, Math.sin(a) * d);
    fGroup.rotation.y = a;
    g.add(fGroup);
    flames.push({ mesh: fGroup, baseH: fh, phase: i * 1.37 });
  }
  return { root: g, baseMat, flameMat, flames };
}

// 可破坏小木货箱（射击/近战可打爆飞木屑，概率爆出绷带或弹药）
export function buildDestructibleCrate(assetBank, textures) {
  const g = new THREE.Group();
  const glb = assetBank?.cloneProp('wooden_crate', 0.78, { tintHex: 0xf4d6aa, colorBoost: 1.85, minRoughness: 0.82 });
  if (glb) {
    g.add(glb);
  } else {
    const mat = new THREE.MeshStandardMaterial({
      map: textures.woodCrateTex,
      bumpMap: textures.woodCrateBump,
      bumpScale: 0.04,
      roughness: 0.86,
    });
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.76, 0.76), mat);
    box.position.y = 0.38;
    g.add(box);
  }
  const sh = createContactShadow({ radius: 0.52, opacity: 0.32 });
  sh.userData.noShadow = true;
  g.add(sh);
  return enableShadows(g, true, true);
}

// 海港撤离码头闸门（旋转信标灯 + 发光引导箭标 + 装甲闸框，肃清后绿灯全亮）
export function buildExitGate(x, z) {
  const eg = new THREE.Group();
  const frameMat = brushedMetalMat(0x28323c, 0.42, 0.76);
  const hazardMat = brushedMetalMat(0xd4922c, 0.48, 0.45);
  const glowMat = new THREE.MeshBasicMaterial({ color: 0x4b9e65, transparent: true, opacity: 0.24, side: THREE.DoubleSide });
  const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.1, 0.3), toneMapped: false });

  const archL = createRoundedBox({ width: 0.52, height: 3.3, depth: 0.58, radius: 0.05, material: frameMat });
  archL.position.set(-1.75, 1.65, 0);
  const archR = archL.clone();
  archR.position.x = 1.75;
  const topBar = createRoundedBox({ width: 4.2, height: 0.55, depth: 0.68, radius: 0.05, material: frameMat });
  topBar.position.set(0, 3.3, 0);
  const stripe = createRoundedBox({ width: 3.6, height: 0.14, depth: 0.72, radius: 0.02, material: hazardMat });
  stripe.position.set(0, 3.05, 0);

  // 顶置旋转警示信标灯
  const beaconArm = new THREE.Group();
  beaconArm.position.set(0, 3.72, 0);
  const beaconOrb = new THREE.Mesh(SHARED_GEO.sphere, beaconMat);
  beaconOrb.scale.setScalar(0.22);
  beaconArm.add(beaconOrb);

  // 地板引导光环 + 3 枚前进箭标
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.18, 1.68, 32), glowMat);
  ring.userData.noShadow = true;
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.07;

  const chevrons = [];
  for (let i = 0; i < 3; i++) {
    const ch = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.52, 3), glowMat);
    ch.userData.noShadow = true;
    ch.rotation.x = -Math.PI * 0.5;
    ch.position.set(0, 0.08, 1.1 - i * 0.75);
    eg.add(ch);
    chevrons.push(ch);
  }

  eg.add(ring, archL, archR, topBar, stripe, beaconArm);
  enableShadows(eg, true, true);
  eg.position.set(x, 0, z);
  return { group: eg, ring, glowMat, beaconArm, beaconMat, chevrons };
}

// 动态海港航标浮标（随海浪晃动 + 闪烁航标灯）
export function buildHarborBuoy(x, z) {
  const g = new THREE.Group();
  const redMat = brushedMetalMat(0xc43c32, 0.48, 0.35);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.92, 0.85, 12), redMat);
  base.position.y = 0.1;
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.42, 1.85, 8), brushedMetalMat(0x3a444f, 0.5, 0.65));
  tower.position.y = 1.35;
  const lightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.4, 0.4), toneMapped: false });
  const lamp = new THREE.Mesh(SHARED_GEO.sphere, lightMat);
  lamp.scale.setScalar(0.18);
  lamp.position.y = 2.38;
  g.add(base, tower, lamp);
  g.position.set(x, -0.55, z);
  return { root: g, lightMat, baseY: -0.55, phase: (x * 0.37 + z * 0.21) };
}

// 远景工业炼油储罐塔群与闪烁航空警示红灯（丰富港口天际线）
export function buildRefineryTowerCluster(x, z, textures) {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x5c6876,
    map: textures.industrialPlateTex,
    roughness: 0.74,
    metalness: 0.34,
  });
  const s1 = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 8.5, 16), steelMat);
  s1.position.set(-3.8, 3.8, 0);
  const s2 = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 7.2, 16), steelMat);
  s2.position.set(2.4, 3.2, -1.8);
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.15, 18.0, 12), brushedMetalMat(0x3c4550, 0.6, 0.5));
  chimney.position.set(0.4, 8.6, 2.4);
  const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 0.3, 0.25), toneMapped: false });
  const beacon = new THREE.Mesh(SHARED_GEO.sphere, beaconMat);
  beacon.scale.setScalar(0.32);
  beacon.position.set(0.4, 17.8, 2.4);
  g.add(s1, s2, chimney, beacon);
  g.position.set(x, -0.4, z);
  return { root: g, beaconMat };
}

// 远海低空盘旋海鸥剪影群（绕港区外围海面低飞，绝不贴近俯视镜头产生巨型白条）
export function buildHarborSeagulls(cx, cz) {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0xd4dde8, side: THREE.DoubleSide });
  const birds = [];
  for (let i = 0; i < 4; i++) {
    const bird = new THREE.Group();
    const wL = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.11), mat);
    wL.position.x = -0.21;
    wL.rotation.x = -Math.PI * 0.5;
    const wR = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.11), mat);
    wR.position.x = 0.21;
    wR.rotation.x = -Math.PI * 0.5;
    bird.add(wL, wR);
    g.add(bird);
    birds.push({
      group: bird,
      wL,
      wR,
      radius: 22 + i * 4.2,
      speed: 0.24 + i * 0.04,
      height: 4.5 + i * 0.85,
      angle: i * 1.7,
    });
  }
  g.position.set(cx + 12, 0, cz);
  return { root: g, birds };
}
