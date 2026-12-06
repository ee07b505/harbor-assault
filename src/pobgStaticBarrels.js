// 海港突击 · 方案 B（原版 POBG 静态化）核心适配模块
// 1. 静态工业铁桶矮掩体：木托盘 + 3 只高辨识度钢蓝/军绿/镀锌灰工业铁桶（带亮银加强筋与桶盖），防弹、可贴墙蹲伏与撑越，绝不可引爆
// 2. 油库栈桥专属地面漏油池：贴合周边集装箱边缘裁剪不穿模，普通枪械不可引爆，仅由手雷/燃烧瓶/榴弹点燃生成 6s 原版火场（10 伤 / 0.5s）
// 3. 原版 KExplosionObstacles 对齐：实墙与集装箱等高掩体遮挡爆炸冲击波
import * as THREE from '../vendor/three.module.min.js';
import { createRoundedBox } from '../vendor/VisualKit.js';
import { MISSIONS } from './data.js';
import { TILE_SIZE } from './levelGen.js';
import { WEAPON_NOISE_RADIUS } from './stealthSense.js';

const SHARED_CYL = new THREE.CylinderGeometry(1, 1, 1, 18);

function makeStaticMat(color, roughness = 0.54, metalness = 0.36, emissive = 0x000000, emissiveIntensity = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity });
}

function makeContactShadow(radius = 0.94, opacity = 0.38) {
  const m = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 18),
    new THREE.MeshBasicMaterial({ color: 0x05080d, transparent: true, opacity, depthWrite: false })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.015;
  m.userData.noShadow = true;
  return m;
}

/** 原版 POBG 风格静态工业铁桶掩体（清晰钢蓝/橄榄绿/镀锌灰烤漆 + 银色加强箍与顶盖，杜绝发黑与红桶误解） */
export function buildStaticIndustrialBarrels() {
  const g = new THREE.Group();
  const palletMat = makeStaticMat(0x7c5f42, 0.86, 0.05);
  const pallet = createRoundedBox({ width: 1.48, height: 0.10, depth: 1.48, radius: 0.02, material: palletMat });
  pallet.position.y = 0.05;
  g.add(pallet);

  const specs = [
    { x: -0.35, z: -0.26, h: 1.04, body: 0x5b89b2, lid: 0x7ba7cc, rot: 0.4 }, // 工业钢蓝
    { x: 0.37,  z: -0.22, h: 0.98, body: 0x6b8269, lid: 0x89a187, rot: 1.9 }, // 军用橄榄
    { x: 0.01,  z: 0.35,  h: 1.08, body: 0x8392a2, lid: 0xa2b1c0, rot: 3.1 }, // 镀锌铁灰
  ];
  const rimMat = makeStaticMat(0xcbd5e1, 0.38, 0.58, 0x1e293b, 0.14);
  const bungMat = makeStaticMat(0x334155, 0.48, 0.60);

  for (const sp of specs) {
    const drum = new THREE.Group();
    drum.position.set(sp.x, 0.10, sp.z);
    drum.rotation.y = sp.rot;

    const mat = makeStaticMat(sp.body, 0.52, 0.34, sp.body, 0.10);
    const body = new THREE.Mesh(SHARED_CYL, mat);
    body.scale.set(0.32, sp.h, 0.32);
    body.position.y = sp.h * 0.5;

    const topLid = new THREE.Mesh(SHARED_CYL, makeStaticMat(sp.lid, 0.48, 0.38, sp.lid, 0.08));
    topLid.scale.set(0.30, 0.04, 0.30);
    topLid.position.y = sp.h + 0.01;

    const ribTop = new THREE.Mesh(SHARED_CYL, rimMat);
    ribTop.scale.set(0.335, 0.045, 0.335);
    ribTop.position.y = sp.h - 0.03;

    const ribMid1 = new THREE.Mesh(SHARED_CYL, rimMat);
    ribMid1.scale.set(0.34, 0.045, 0.34);
    ribMid1.position.y = sp.h * 0.64;

    const ribMid2 = new THREE.Mesh(SHARED_CYL, rimMat);
    ribMid2.scale.set(0.34, 0.045, 0.34);
    ribMid2.position.y = sp.h * 0.34;

    const bung = new THREE.Mesh(SHARED_CYL, bungMat);
    bung.scale.set(0.055, 0.04, 0.055);
    bung.position.set(0.11, sp.h + 0.035, 0.06);

    drum.add(body, topLid, ribTop, ribMid1, ribMid2, bung);
    g.add(drum);
  }

  g.add(makeContactShadow(0.96, 0.36));
  g.traverse(o => {
    if (o.isMesh && !o.userData.noShadow) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return g;
}

/** 油库栈桥专属地面漏油池（贴合周边集装箱边缘裁剪，仅可被破片雷/燃烧瓶/榴弹点燃，普通子弹无法引爆） */
export function buildOilSpillMesh(radius = 2.0) {
  const g = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x101824,
    emissive: 0x0a1322,
    emissiveIntensity: 0.35,
    roughness: 0.16,
    metalness: 0.62,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
  });
  const sheenMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const purpleSheenMat = new THREE.MeshBasicMaterial({
    color: 0x818cf8,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  });
  const rimMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });

  const lobes = [
    { x: 0, z: 0, rx: radius * 0.88, rz: radius * 0.78, rot: 0.2 },
    { x: radius * 0.28, z: -radius * 0.14, rx: radius * 0.54, rz: radius * 0.44, rot: 0.9 },
    { x: -radius * 0.24, z: radius * 0.18, rx: radius * 0.50, rz: radius * 0.42, rot: -0.6 },
  ];
  const circleGeo = new THREE.CircleGeometry(1, 24);
  for (const lb of lobes) {
    const m = new THREE.Mesh(circleGeo, baseMat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = lb.rot;
    m.scale.set(lb.rx, lb.rz, 1);
    m.position.set(lb.x, 0.024, lb.z);
    m.userData.noShadow = true;
    g.add(m);
  }

  const sheen1 = new THREE.Mesh(circleGeo, sheenMat);
  sheen1.rotation.x = -Math.PI / 2;
  sheen1.scale.set(radius * 0.48, radius * 0.32, 1);
  sheen1.position.set(-radius * 0.14, 0.028, -radius * 0.08);
  sheen1.userData.noShadow = true;
  g.add(sheen1);

  const sheen2 = new THREE.Mesh(circleGeo, purpleSheenMat);
  sheen2.rotation.x = -Math.PI / 2;
  sheen2.scale.set(radius * 0.36, radius * 0.24, 1);
  sheen2.position.set(radius * 0.16, 0.029, radius * 0.10);
  sheen2.userData.noShadow = true;
  g.add(sheen2);

  const segCount = 16;
  for (let i = 0; i < segCount; i++) {
    const a0 = (i / segCount) * Math.PI * 2;
    const arcLen = (Math.PI * 2 / segCount) * 0.55;
    const seg = new THREE.Mesh(new THREE.RingGeometry(radius * 0.88, radius * 0.95, 4, 1, a0, arcLen), rimMat);
    seg.rotation.x = -Math.PI / 2;
    seg.position.y = 0.032;
    seg.userData.noShadow = true;
    g.add(seg);
  }
  return g;
}

/** 贴合周边实心集装箱与墙壁裁剪油池视觉半径，避免油渍穿模钻到箱底 */
function computeClippedSpillRadius(game, layout, x, z, rawRadius) {
  let r = rawRadius;
  if (!layout) return r;
  const tx = game.worldToTileX(x);
  const ty = game.worldToTileY(z);
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const nx = tx + dx, ny = ty + dy;
      const v = layout.grid[ny]?.[nx];
      if (v === 4 || v === 2) {
        const edgeDist = Math.hypot(layout.toWorldX(nx) - x, layout.toWorldZ(ny) - z) - TILE_SIZE * 0.54;
        if (edgeDist > 0.85) r = Math.min(r, edgeDist);
      }
    }
  }
  return Math.max(1.15, r);
}

export function applyPobgStaticBarrels(GameClass) {
  const m = MISSIONS.find(x => x.id === 'barrelKills');
  if (m) m.label = '战术爆燃';

  const proto = GameClass.prototype;
  if (proto._pobgStaticBarrelsPatched) return;
  proto._pobgStaticBarrelsPatched = true;

  const origClearWorld = proto.clearWorld;
  const origRenderZoneGeometry = proto.renderZoneGeometry;
  const origUpdateDamageFields = proto.updateDamageFields;

  proto.clearWorld = function clearWorld(...args) {
    this.oilSpills = [];
    return origClearWorld.apply(this, args);
  };

  proto.renderZoneGeometry = function renderZoneGeometry(layout, opts) {
    const stashed = [];
    for (const r of layout?.rooms || []) {
      const keep = [];
      const barrels = [];
      for (const c of r.containers || []) {
        if (c.kind === 'industrial_barrel') barrels.push(c);
        else keep.push(c);
      }
      if (barrels.length > 0) {
        stashed.push({ room: r, barrels });
        r.containers = keep;
      }
    }

    let res;
    try {
      res = origRenderZoneGeometry.call(this, layout, opts);
    } finally {
      for (const { room, barrels } of stashed) {
        room.containers.push(...barrels);
      }
    }

    if (layout) layout._lowCoverTileSet = null;

    // 渲染静态工业铁桶矮掩体（进 worldGroup，确保亮钢蓝/军绿/镀锌灰高辨识度且永不爆炸）
    for (const { barrels } of stashed) {
      for (const c of barrels) {
        const obj = buildStaticIndustrialBarrels();
        obj.position.set(c.worldX, 0, c.worldZ);
        this.worldGroup?.add(obj);
      }
    }

    // 渲染油库栈桥专属漏油池（视觉半径自动贴合周边集装箱边缘裁剪，杜绝穿箱底）
    if (opts?.spawnDynamic !== false) {
      this.oilSpills = [];
      for (const r of layout?.rooms || []) {
        for (const sp of r.oilSpills || []) {
          const visR = computeClippedSpillRadius(this, layout, sp.worldX, sp.worldZ, sp.radius || 2.15);
          const mesh = buildOilSpillMesh(visR);
          mesh.position.set(sp.worldX, 0, sp.worldZ);
          this.dynamicGroup?.add(mesh);
          this.oilSpills.push({
            x: sp.worldX,
            z: sp.worldZ,
            radius: visR,
            ignited: false,
            mesh,
            roomIndex: r.index,
          });
        }
      }
    }

    return res;
  };

  // 原版 POBG KExplosionObstacles 对齐：实墙与高掩体阻挡爆炸冲击波，矮掩体（沙袋/静态铁桶）不挡高抛破片
  proto.hasExplosionLineOfSight = function hasExplosionLineOfSight(x0, z0, x1, z1) {
    if (!this.layout) return true;
    if (!this.layout._lowCoverTileSet) {
      const set = new Set();
      for (const r of this.layout.rooms || []) {
        for (const c of r.containers || []) {
          if (!c.isLowCover) continue;
          for (let dy = 0; dy < c.hTiles; dy++) {
            for (let dx = 0; dx < c.wTiles; dx++) {
              set.add((c.ty + dy) * this.layout.width + (c.tx + dx));
            }
          }
        }
      }
      this.layout._lowCoverTileSet = set;
    }
    const lowSet = this.layout._lowCoverTileSet;
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(2, Math.ceil(dist / 0.45));
    const { width, height, grid } = this.layout;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const tx = this.worldToTileX(x0 + (x1 - x0) * t);
      const ty = this.worldToTileY(z0 + (z1 - z0) * t);
      if (tx < 0 || ty < 0 || tx >= width || ty >= height) return false;
      const v = grid[ty][tx];
      if (v === 0 || v === 2) return false;
      if (v === 4 && !lowSet.has(ty * width + tx)) return false;
    }
    return true;
  };

  proto.igniteOilSpill = function igniteOilSpill(spill, fromPlayer = true) {
    if (!spill || spill.ignited) return false;
    const room = this.layout?.rooms?.[spill.roomIndex];
    if (room && (room.isCombatRoom || room.isBossRoom) && room.state === 'UNVISITED') return false;

    spill.ignited = true;
    if (spill.mesh) this.dynamicGroup?.remove(spill.mesh);
    const r = spill.radius || 2.0;
    this.audio?.playExplosion?.(false);
    this.spawnVolumetricExplosion?.(spill.x, spill.z, r * 1.15, 'fire');
    this.spawnScorchDecal?.(spill.x, spill.z, r * 1.1);
    this.triggerCombatFlash?.(spill.x, spill.z, 36, 0.22, 0xff7028, 16);
    this.spawnDamageNumber?.(spill.x, 1.9, spill.z, '油池引燃!', 'crit');
    this.showRadioToast?.('漏油引燃 · 火场封路', 1.6);

    // 严格对齐原版 POBG FireFieldData（10 伤 / 0.5s，紧凑封路区），外加轻微点燃气爆（30 伤、吃护甲、受高掩体遮挡）
    this.spawnDamageField?.(spill.x, spill.z, r + 0.15, 10, 0.5, 6.0, 0xd95d2b);
    for (const e of this.enemies || []) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - spill.x, e.z - spill.z);
      if (d <= r + 0.35 + e.cfg.radius && this.hasExplosionLineOfSight(spill.x, spill.z, e.x, e.z)) {
        const wasAlive = e.alive;
        this.damageEnemy(e, 30, false, false, 0, 0, false);
        if (e.alive) e.burnTimer = Math.max(e.burnTimer || 0, 3.0);
        if (wasAlive && !e.alive && fromPlayer && this.save?.missions) {
          this.runStats.barrelKills = (this.runStats.barrelKills || 0) + 1;
          this.save.missions.barrelKills = (this.save.missions.barrelKills || 0) + 1;
          this.persistSave?.();
        }
      }
    }
    return true;
  };

  proto.explodeAt = function explodeAt(x, z, radius, damage, fromPlayer, spawnsFire = false, appliesStun = false) {
    this.audio?.playExplosion?.(radius >= 4.5);
    this.spawnVolumetricExplosion?.(x, z, radius, 'fire');
    this.vfx?.play?.('sparks', { position: [x, 0.8, z], count: 24 });
    this.vfx?.play?.('smoke', { position: [x, 0.6, z], count: 14 });
    this.spawnScorchDecal?.(x, z, radius);
    this.triggerCombatFlash?.(x, z, 52, 0.28, 0xff7028, 24);
    if (this.postfx) this.postfx.triggerImpact(radius >= 4.5 ? 0.85 : 0.55);
    this.triggerShake?.(0.28, 2.8);
    this.bus?.emit?.('explosion', { x, z, radius, fromPlayer, fromBarrel: false });

    if (spawnsFire) this.spawnDamageField?.(x, z, radius * 0.72, 10, 0.5, 5.0, 0xd95d2b);

    let blastKills = 0;
    for (const e of this.enemies || []) {
      if (!e.alive) continue;
      const eRoom = this.layout?.rooms?.[e.roomIndex];
      if (eRoom && (eRoom.isCombatRoom || eRoom.isBossRoom) && eRoom.state === 'UNVISITED') {
        e.burnTimer = 0;
        e.stunTimer = 0;
        e.slowTimer = 0;
        continue;
      }
      const dist = Math.hypot(e.x - x, e.z - z);
      if (dist <= radius + e.cfg.radius) {
        if (!this.hasExplosionLineOfSight(x, z, e.x, e.z)) continue;
        const falloff = 1 - (dist / (radius + e.cfg.radius)) * 0.35;
        const dmg = Math.round(damage * falloff);
        const wasAlive = e.alive;
        this.damageEnemy(e, dmg, false, false, 0, 0, true);
        if (wasAlive && !e.alive && fromPlayer && this.save?.missions) {
          blastKills++;
          this.runStats.barrelKills = (this.runStats.barrelKills || 0) + 1;
          this.save.missions.barrelKills = (this.save.missions.barrelKills || 0) + 1;
          this.persistSave?.();
        }
        if (appliesStun && e.alive) {
          e.slowTimer = Math.max(e.slowTimer || 0, 5.0);
          e.stunTimer = Math.max(e.stunTimer || 0, 0.6);
        }
        if (spawnsFire && e.alive) e.burnTimer = Math.max(e.burnTimer || 0, 4.0);
      }
    }
    if (blastKills >= 2) this.showRadioToast?.(`爆破连杀 ×${blastKills}`);

    // 油库漏油池仅由手雷/燃烧瓶/榴弹等爆炸点燃（子弹不可引爆），且受高掩体遮挡
    for (const sp of this.oilSpills || []) {
      if (!sp.ignited && Math.hypot(sp.x - x, sp.z - z) <= radius + (sp.radius || 2.0) * 0.85) {
        if (this.hasExplosionLineOfSight(x, z, sp.x, sp.z)) {
          this.igniteOilSpill(sp, fromPlayer);
        }
      }
    }
    for (const dc of this.destructibles || []) {
      if (dc.alive && Math.hypot(dc.x - x, dc.z - z) <= radius) this.breakDestructible?.(dc);
    }

    if (!fromPlayer && this.player) {
      if (Math.hypot(this.player.x - x, this.player.z - z) <= radius + this.player.radius) {
        if (this.hasExplosionLineOfSight(x, z, this.player.x, this.player.z)) {
          this.damagePlayer(damage, '破片爆炸', '高爆弹头');
        }
      }
    }

    this._noiseSourceWeaponId = 'GRENADE';
    this.alertEnemiesByNoise?.(x, z, WEAPON_NOISE_RADIUS.GRENADE || 18);
    this._noiseSourceWeaponId = null;
  };

  proto.explodeBarrel = function explodeBarrel() {
    // 原版 POBG 静态化模式：工业铁桶均为不可引爆静态掩体
    return;
  };

  if (origUpdateDamageFields) {
    proto.updateDamageFields = function updateDamageFields(dt) {
      const aliveBefore = (this.enemies || []).filter(e => e.alive).length;
      const out = origUpdateDamageFields.call(this, dt);
      const aliveAfter = (this.enemies || []).filter(e => e.alive).length;
      if (aliveAfter < aliveBefore && this.save?.missions) {
        const delta = aliveBefore - aliveAfter;
        this.runStats.barrelKills = (this.runStats.barrelKills || 0) + delta;
        this.save.missions.barrelKills = (this.save.missions.barrelKills || 0) + delta;
        this.persistSave?.();
      }
      return out;
    };
  }
}
