// 海港突击 · 《盟军敢死队》式透明感知与潜行警报系统
// 包含：3D 动态射线裁剪双层视野锥（内实心/外斜纹，越过矮沙袋而受集装箱遮挡）、全 16 枪分级声纹（逻辑保留/默认隐藏大圈）、潜行暗杀暴击、尸体发现、通讯军官 1.8s 可打断警报
import * as THREE from '../vendor/three.module.min.js';

export const VISION_PROFILES = {
  sailor: { halfAngle: 0.58, innerDist: 6.2, outerDist: 12.0 },
  raider: { halfAngle: 0.64, innerDist: 6.5, outerDist: 12.6 },
  heavy:  { halfAngle: 0.52, innerDist: 5.8, outerDist: 10.6 },
  sapper: { halfAngle: 0.58, innerDist: 6.0, outerDist: 12.4 },
  shield: { halfAngle: 0.55, innerDist: 6.2, outerDist: 11.2 },
  sniper: { halfAngle: 0.30, innerDist: 10.0, outerDist: 17.5 },
  drone:  { halfAngle: 0.76, innerDist: 6.8, outerDist: 11.8 },
};

export const WEAPON_NOISE_RADIUS = {
  MELEE: 3.8,
  BasicCrossbow: 4.2,
  VSS: 5.2,
  UMP45: 7.8,
  MP7: 8.2,
  MP9: 8.2,
  Vector45: 8.4,
  BasicPistol: 10.5,
  BasicSawedOff: 15.8,
  M870: 16.2,
  S12K: 16.5,
  AA12: 17.2,
  AK74M: 16.8,
  AUG: 16.8,
  M24: 18.2,
  Kar98k: 18.2,
  MK14: 18.5,
  M249: 20.0,
  DP28: 20.0,
  M79: 22.0,
  GRENADE: 22.5,
  BARREL: 24.0,
};

export const QUIET_AMBUSH_WEAPONS = new Set([
  'MELEE',
  'BasicCrossbow',
  'VSS',
  'UMP45',
  'MP7',
  'MP9',
  'Vector45',
]);

const RAY_SEGMENTS = 18;
let _hatchTexCache = null;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeAngle(a) {
  return ((a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
}

/** 仅由实心墙壁与高掩体（集装箱/货架/油罐/叉车）截断眼部视野；矮沙袋允许哨兵越过观察，同时保护蹲伏玩家 */
function getLowCoverTileSet(layout) {
  if (!layout) return null;
  if (layout._lowCoverTileSet) return layout._lowCoverTileSet;
  const set = new Set();
  for (const r of layout.rooms || []) {
    for (const c of r.containers || []) {
      if (!c.isLowCover) continue;
      for (let dy = 0; dy < c.hTiles; dy++) {
        for (let dx = 0; dx < c.wTiles; dx++) {
          set.add((c.ty + dy) * layout.width + (c.tx + dx));
        }
      }
    }
  }
  layout._lowCoverTileSet = set;
  return set;
}

export function isVisionBlockedTile(game, tx, ty) {
  const layout = game.layout;
  if (!layout) return true;
  if (tx < 0 || ty < 0 || tx >= layout.width || ty >= layout.height) return true;
  const v = layout.grid[ty][tx];
  if (v === 0 || v === 2) return true;
  if (v === 4) {
    const lowSet = getLowCoverTileSet(layout);
    return !lowSet?.has(ty * layout.width + tx);
  }
  return false;
}

export function hasVisionLineOfSight(game, x0, z0, x1, z1) {
  const dist = Math.hypot(x1 - x0, z1 - z0);
  const steps = Math.max(2, Math.ceil(dist / 0.65));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const sx = x0 + (x1 - x0) * t;
    const sz = z0 + (z1 - z0) * t;
    if (isVisionBlockedTile(game, game.worldToTileX(sx), game.worldToTileY(sz))) return false;
  }
  return true;
}

/** 生成《盟军敢死队 / 影子战术》标志性斜纹外锥贴图（低姿蹲伏/贴墙在斜纹区隐蔽） */
function getHatchedConeTexture() {
  if (_hatchTexCache) return _hatchTexCache;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = 5;
  for (let i = -64; i <= 128; i += 14) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 64, 64);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.2, 3.2);
  _hatchTexCache = tex;
  return tex;
}

/** 为单个非 Boss 敌兵创建动态双层 3D 扇形视野锥（内实心 + 外斜纹 + 警戒填充扇） */
export function createVisionConeVisual() {
  const group = new THREE.Group();
  group.position.y = 0.055;
  group.userData.noShadow = true;

  const innerPos = new Float32Array(RAY_SEGMENTS * 3 * 3);
  const innerGeo = new THREE.BufferGeometry();
  innerGeo.setAttribute('position', new THREE.BufferAttribute(innerPos, 3));
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const innerMesh = new THREE.Mesh(innerGeo, innerMat);
  innerMesh.frustumCulled = false;

  const outerPos = new Float32Array(RAY_SEGMENTS * 6 * 3);
  const outerUv = new Float32Array(RAY_SEGMENTS * 6 * 2);
  const outerGeo = new THREE.BufferGeometry();
  outerGeo.setAttribute('position', new THREE.BufferAttribute(outerPos, 3));
  outerGeo.setAttribute('uv', new THREE.BufferAttribute(outerUv, 2));
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    map: getHatchedConeTexture(),
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const outerMesh = new THREE.Mesh(outerGeo, outerMat);
  outerMesh.frustumCulled = false;

  const edgePos = new Float32Array((RAY_SEGMENTS + 3) * 3);
  const edgeGeo = new THREE.BufferGeometry();
  edgeGeo.setAttribute('position', new THREE.BufferAttribute(edgePos, 3));
  const edgeMat = new THREE.LineBasicMaterial({
    color: 0x6ee7b7,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const edgeLine = new THREE.Line(edgeGeo, edgeMat);
  edgeLine.frustumCulled = false;

  const fillPos = new Float32Array(RAY_SEGMENTS * 3 * 3);
  const fillGeo = new THREE.BufferGeometry();
  fillGeo.setAttribute('position', new THREE.BufferAttribute(fillPos, 3));
  const fillMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const fillMesh = new THREE.Mesh(fillGeo, fillMat);
  fillMesh.position.y = 0.01;
  fillMesh.frustumCulled = false;

  group.add(outerMesh, innerMesh, fillMesh, edgeLine);
  return {
    group,
    innerGeo,
    innerMat,
    outerGeo,
    outerMat,
    edgeGeo,
    edgeMat,
    fillGeo,
    fillMat,
  };
}

/** 射线探测眼部视野截断距离（跳过矮沙袋，严格贴合集装箱与高墙投出潜行阴影） */
function castSightRay(game, ox, oz, dx, dz, maxDist) {
  const step = 0.45;
  for (let d = 0.55; d <= maxDist; d += step) {
    const tx = game.worldToTileX(ox + dx * d);
    const ty = game.worldToTileY(oz + dz * d);
    if (isVisionBlockedTile(game, tx, ty)) return Math.max(0.4, d - step * 0.45);
  }
  return maxDist;
}

/** 根据敌兵实时朝向与周围高掩体刷新双层视野锥顶点与颜色 */
export function updateVisionConeVisual(game, enemy, alwaysShow = false) {
  const vc = enemy.visionCone;
  if (!vc) return;

  const room = game.layout?.rooms?.[enemy.roomIndex];
  const explored = Boolean(room?.explored);
  if (!enemy.alive || !explored || enemy.cfg.isBoss) {
    vc.group.visible = false;
    return;
  }

  vc.group.visible = true;
  vc.group.position.set(enemy.x, 0.055, enemy.z);

  const prof = VISION_PROFILES[enemy.type] || VISION_PROFILES.sailor;
  const halfA = prof.halfAngle;
  const innerMax = prof.innerDist;
  const outerMax = prof.outerDist;

  let hex = 0x34d399;
  let edgeHex = 0x6ee7b7;
  let innerAlpha = 0.24;
  let outerAlpha = 0.21;
  let edgeAlpha = 0.55;

  if (enemy.aiState === 1 || ((enemy.suspicion || 0) > 0.08 && enemy.aiState === 0)) {
    hex = 0xf59e0b;
    edgeHex = 0xfde68a;
    innerAlpha = 0.30;
    outerAlpha = 0.26;
    edgeAlpha = 0.72;
  } else if (enemy.aiState === 2) {
    hex = 0xf97316;
    edgeHex = 0xfdba74;
    innerAlpha = 0.24;
    outerAlpha = 0.18;
    edgeAlpha = 0.58;
  } else if (enemy.aiState >= 3) {
    hex = 0xef4444;
    edgeHex = 0xfca5a5;
    innerAlpha = alwaysShow ? 0.18 : 0.075;
    outerAlpha = alwaysShow ? 0.12 : 0.035;
    edgeAlpha = alwaysShow ? 0.45 : 0.16;
  }

  vc.innerMat.color.setHex(hex);
  vc.outerMat.color.setHex(hex);
  vc.edgeMat.color.setHex(edgeHex);
  vc.innerMat.opacity = innerAlpha;
  vc.outerMat.opacity = outerAlpha;
  vc.edgeMat.opacity = edgeAlpha;

  const susp = clamp(enemy.suspicion || 0, 0, 1);
  const showFill = enemy.aiState <= 1 && susp > 0.04;
  vc.fillMat.opacity = showFill ? (0.28 + susp * 0.26) : 0;
  vc.fillMat.color.setHex(susp > 0.68 ? 0xef4444 : 0xf59e0b);

  const innerArr = vc.innerGeo.attributes.position.array;
  const outerArr = vc.outerGeo.attributes.position.array;
  const uvArr = vc.outerGeo.attributes.uv.array;
  const edgeArr = vc.edgeGeo.attributes.position.array;
  const fillArr = vc.fillGeo.attributes.position.array;

  const rayX = new Float32Array(RAY_SEGMENTS + 1);
  const rayZ = new Float32Array(RAY_SEGMENTS + 1);
  const rayD = new Float32Array(RAY_SEGMENTS + 1);

  for (let i = 0; i <= RAY_SEGMENTS; i++) {
    const frac = i / RAY_SEGMENTS;
    const ang = enemy.yaw - halfA + frac * (halfA * 2);
    const dx = Math.sin(ang);
    const dz = Math.cos(ang);
    const dist = castSightRay(game, enemy.x, enemy.z, dx, dz, outerMax);
    rayX[i] = dx;
    rayZ[i] = dz;
    rayD[i] = dist;
  }

  edgeArr[0] = 0; edgeArr[1] = 0.015; edgeArr[2] = 0;
  for (let i = 0; i <= RAY_SEGMENTS; i++) {
    const idx = (i + 1) * 3;
    const dEdge = rayD[i];
    edgeArr[idx] = rayX[i] * dEdge;
    edgeArr[idx + 1] = 0.015;
    edgeArr[idx + 2] = rayZ[i] * dEdge;
  }
  const lastEdge = (RAY_SEGMENTS + 2) * 3;
  edgeArr[lastEdge] = 0; edgeArr[lastEdge + 1] = 0.015; edgeArr[lastEdge + 2] = 0;
  vc.edgeGeo.attributes.position.needsUpdate = true;

  for (let i = 0; i < RAY_SEGMENTS; i++) {
    const d0 = rayD[i];
    const d1 = rayD[i + 1];
    const in0 = Math.min(d0, innerMax);
    const in1 = Math.min(d1, innerMax);

    const ix0 = rayX[i] * in0, iz0 = rayZ[i] * in0;
    const ix1 = rayX[i + 1] * in1, iz1 = rayZ[i + 1] * in1;

    const bi = i * 9;
    innerArr[bi] = 0; innerArr[bi + 1] = 0; innerArr[bi + 2] = 0;
    innerArr[bi + 3] = ix0; innerArr[bi + 4] = 0; innerArr[bi + 5] = iz0;
    innerArr[bi + 6] = ix1; innerArr[bi + 7] = 0; innerArr[bi + 8] = iz1;

    const fd0 = d0 * susp;
    const fd1 = d1 * susp;
    fillArr[bi] = 0; fillArr[bi + 1] = 0; fillArr[bi + 2] = 0;
    fillArr[bi + 3] = rayX[i] * fd0; fillArr[bi + 4] = 0; fillArr[bi + 5] = rayZ[i] * fd0;
    fillArr[bi + 6] = rayX[i + 1] * fd1; fillArr[bi + 7] = 0; fillArr[bi + 8] = rayZ[i + 1] * fd1;

    const ox0 = rayX[i] * d0, oz0 = rayZ[i] * d0;
    const ox1 = rayX[i + 1] * d1, oz1 = rayZ[i + 1] * d1;
    const bo = i * 18;
    outerArr[bo] = ix0; outerArr[bo + 1] = 0; outerArr[bo + 2] = iz0;
    outerArr[bo + 3] = ox0; outerArr[bo + 4] = 0; outerArr[bo + 5] = oz0;
    outerArr[bo + 6] = ox1; outerArr[bo + 7] = 0; outerArr[bo + 8] = oz1;

    outerArr[bo + 9] = ix0; outerArr[bo + 10] = 0; outerArr[bo + 11] = iz0;
    outerArr[bo + 12] = ox1; outerArr[bo + 13] = 0; outerArr[bo + 14] = oz1;
    outerArr[bo + 15] = ix1; outerArr[bo + 16] = 0; outerArr[bo + 17] = iz1;

    const bu = i * 12;
    const u0 = ix0 * 0.16, v0 = iz0 * 0.16;
    const u1 = ox0 * 0.16, v1 = oz0 * 0.16;
    const u2 = ox1 * 0.16, v2 = oz1 * 0.16;
    const u3 = ix1 * 0.16, v3 = iz1 * 0.16;
    uvArr[bu] = u0; uvArr[bu + 1] = v0;
    uvArr[bu + 2] = u1; uvArr[bu + 3] = v1;
    uvArr[bu + 4] = u2; uvArr[bu + 5] = v2;
    uvArr[bu + 6] = u0; uvArr[bu + 7] = v0;
    uvArr[bu + 8] = u2; uvArr[bu + 9] = v2;
    uvArr[bu + 10] = u3; uvArr[bu + 11] = v3;
  }

  vc.innerGeo.attributes.position.needsUpdate = true;
  vc.outerGeo.attributes.position.needsUpdate = true;
  vc.outerGeo.attributes.uv.needsUpdate = true;
  vc.fillGeo.attributes.position.needsUpdate = true;
}

/** 为房间通讯兵加装可视化背负电台、长鞭天线与脉冲橘光信标（高价值优先击杀目标） */
export function attachRadioOfficerPack(enemy) {
  if (!enemy?.vis?.body || enemy._radioPackAttached) return;
  enemy._radioPackAttached = true;

  const pack = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x26313d, roughness: 0.55, metalness: 0.45 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.44, 0.22), bodyMat);
  box.position.set(0, 1.24, -0.26);

  const antMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  const whip = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.02, 1.05, 6), antMat);
  whip.position.set(0.11, 1.88, -0.28);
  whip.rotation.z = -0.10;

  const ledMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.6, 1.35, 0.22),
    toneMapped: false,
  });
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), ledMat);
  led.position.set(0.16, 2.40, -0.28);

  const waveMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.6, 1.25, 0.2),
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const waveRing = new THREE.Mesh(new THREE.RingGeometry(0.48, 0.60, 28), waveMat);
  waveRing.rotation.x = -Math.PI / 2;
  waveRing.position.set(0, 0.14, 0);

  pack.add(box, whip, led, waveRing);
  enemy.vis.body.add(pack);
  enemy._radioLedMat = ledMat;
  enemy._radioWaveRing = waveRing;
  enemy._radioWaveMat = waveMat;
}

/** 声波传播逻辑记录（默认隐藏 3D 地面扩散大圈以免干扰视觉；声学警戒判定仍由 alertEnemiesByNoise 完整运行） */
export function spawnNoiseRipple(game, x, z, radius, kind = 'medium') {
  game._lastNoiseEvent = {
    x,
    z,
    radius: Math.max(1.5, radius),
    kind,
    tick: game.tick || 0,
  };
  if (!game._showNoiseRipples || !game.dynamicGroup) return;
  game._noiseRipples = game._noiseRipples || [];
  if (game._noiseRipples.length > 10) {
    const old = game._noiseRipples.shift();
    game.dynamicGroup.remove(old.mesh);
  }
  const color = kind === 'quiet' ? 0x38bdf8 : kind === 'loud' ? 0xf97316 : 0xfbbf24;
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: kind === 'quiet' ? 0.50 : 0.66,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const geo = new THREE.RingGeometry(0.955, 1.0, 48);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, 0.08, z);
  mesh.scale.setScalar(0.3);
  game.dynamicGroup.add(mesh);

  game._noiseRipples.push({
    mesh,
    mat,
    maxRadius: Math.max(1.5, radius),
    elapsed: 0,
    duration: kind === 'quiet' ? 0.36 : 0.50,
    baseOpacity: mat.opacity,
  });
}

export function updateNoiseRipples(game, dt) {
  const list = game._noiseRipples;
  if (!list || list.length === 0) return;
  for (let i = list.length - 1; i >= 0; i--) {
    const r = list[i];
    r.elapsed += dt;
    const t = clamp(r.elapsed / r.duration, 0, 1);
    const ease = 1 - Math.pow(1 - t, 2.2);
    r.mesh.scale.setScalar(0.3 + ease * r.maxRadius);
    r.mat.opacity = r.baseOpacity * (1 - t);
    if (t >= 1) {
      game.dynamicGroup.remove(r.mesh);
      r.mesh.geometry.dispose();
      r.mat.dispose();
      list.splice(i, 1);
    }
  }
}

/** 潜行击杀后在地面保留 22 秒队友倒地线索标记（巡逻兵视野扫到会触发“发现尸体!”警戒） */
export function registerStealthCorpse(game, enemy) {
  if (!game.dynamicGroup || enemy.cfg.isBoss || enemy.cfg.kamikaze) return;
  game._stealthCorpses = game._stealthCorpses || [];
  const mat = new THREE.MeshBasicMaterial({
    color: 0x991b1b,
    transparent: true,
    opacity: 0.46,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.48, 16), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(enemy.x, 0.04, enemy.z);
  game.dynamicGroup.add(mesh);

  game._stealthCorpses.push({
    x: enemy.x,
    z: enemy.z,
    roomIndex: enemy.roomIndex,
    life: 22.0,
    discovered: false,
    mesh,
    mat,
  });
}

export function updateStealthCorpses(game, dt) {
  const list = game._stealthCorpses;
  if (!list || list.length === 0) return;
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i];
    c.life -= dt;
    if (c.life <= 0) {
      game.dynamicGroup.remove(c.mesh);
      c.mesh.geometry.dispose();
      c.mat.dispose();
      list.splice(i, 1);
    } else if (c.life < 3.0) {
      c.mat.opacity = 0.46 * (c.life / 3.0);
    }
  }
}

/** 判定玩家是否处于隐蔽姿态（矮沙袋蹲伏、背身贴墙、滑铲低姿） */
export function isPlayerStealthConcealed(player) {
  if (!player) return false;
  if (player.action === 'COVER_HUG' || player.action === 'CORNER_READY') return true;
  if (player.action === 'SLIDING') return true;
  return false;
}

/**
 * 评估单个敌兵对玩家的《盟军敢死队》双层视野锥感知：
 * - 内锥：任何姿态快速暴露
 * - 外斜纹锥：贴墙/矮掩体低姿下保持隐蔽；站立移动时稳步蓄满警戒条
 */
export function evaluateConeSight(game, enemy, player) {
  const prof = VISION_PROFILES[enemy.type] || VISION_PROFILES.sailor;
  const dx = player.x - enemy.x;
  const dz = player.z - enemy.z;
  const dist = Math.hypot(dx, dz);
  if (dist > prof.outerDist) return { visible: false, tier: 'none', dist };

  const angToPlayer = Math.atan2(dx, dz);
  const relAng = Math.abs(normalizeAngle(angToPlayer - enemy.yaw));
  if (relAng > prof.halfAngle) {
    const pSpd = Math.hypot(player.vx || 0, player.vz || 0);
    if (dist < 1.55 && pSpd > 3.6 && !isPlayerStealthConcealed(player)) {
      return { visible: true, tier: 'back_bump', dist };
    }
    return { visible: false, tier: 'none', dist };
  }

  const concealed = isPlayerStealthConcealed(player);
  const losOk = game.layout
    ? (concealed ? game.hasLineOfSight(enemy.x, enemy.z, player.x, player.z) : hasVisionLineOfSight(game, enemy.x, enemy.z, player.x, player.z))
    : game.hasLineOfSight(enemy.x, enemy.z, player.x, player.z);
  if (!losOk) {
    return { visible: false, tier: 'none', dist };
  }

  if (dist <= prof.innerDist) {
    return { visible: true, tier: 'inner', dist };
  }

  return { visible: !concealed, tier: concealed ? 'outer_hidden' : 'outer', dist };
}

/** 检测巡逻/起疑敌兵视野锥是否扫到倒地队友尸体 */
export function scanForCorpsesInCone(game, enemy) {
  const list = game._stealthCorpses;
  if (!list || list.length === 0) return null;
  const prof = VISION_PROFILES[enemy.type] || VISION_PROFILES.sailor;
  for (const c of list) {
    if (c.discovered || c.roomIndex !== enemy.roomIndex) continue;
    const dx = c.x - enemy.x;
    const dz = c.z - enemy.z;
    const dist = Math.hypot(dx, dz);
    if (dist > Math.min(10.5, prof.outerDist)) continue;
    const relAng = Math.abs(normalizeAngle(Math.atan2(dx, dz) - enemy.yaw));
    if (relAng > prof.halfAngle + 0.12) continue;
    if (!hasVisionLineOfSight(game, enemy.x, enemy.z, c.x, c.z)) continue;
    c.discovered = true;
    return c;
  }
  return null;
}

/** 清理本关全部潜行可视化资源（防止切区/重开泄漏） */
export function cleanupStealthVisuals(game) {
  if (game._noiseRipples) {
    for (const r of game._noiseRipples) {
      game.dynamicGroup?.remove(r.mesh);
      r.mesh?.geometry?.dispose?.();
      r.mat?.dispose?.();
    }
    game._noiseRipples = [];
  }
  if (game._stealthCorpses) {
    for (const c of game._stealthCorpses) {
      game.dynamicGroup?.remove(c.mesh);
      c.mesh?.geometry?.dispose?.();
      c.mat?.dispose?.();
    }
    game._stealthCorpses = [];
  }
}
