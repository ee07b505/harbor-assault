// 海港突击 · HARBOR ASSAULT — 全链路 3D 受击反馈、材质分离冲击、敌我姿态弹簧与多层次拟音引擎（v5.3）
// 零改动核心 game.js/models.js/audio.js：通过共享几何体池与轻量弹簧驱动，实现 60 FPS 拳拳到肉的 3A 打击感
import * as THREE from '../vendor/three.module.min.js';
import {
  buildHarpoonBoltMesh,
  buildImpactFlashStarMesh,
  buildImpactDebrisMesh,
  buildGroundSplatterMesh,
  buildMuzzleSmokePuff,
} from './projectiles3d.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

const HIT_FLASH_PALETTE = {
  flesh: { hex: 0xffa899, intensity: 1.35 },
  crit: { hex: 0xffe066, intensity: 1.90 },
  armor: { hex: 0x7dd3fc, intensity: 1.65 },
  shield: { hex: 0xe2e8f0, intensity: 0.95 },
};

const HITMARKER_PRIORITY = {
  flesh: 1,
  armor: 2,
  shield: 2,
  crit: 3,
  break: 4,
  kill: 5,
};

export function patchAudioFeedback(audio) {
  if (!audio || audio._impactAudioPatched) return;
  audio._impactAudioPatched = true;

  const lastTimes = Object.create(null);
  const canTrigger = (key, minGapMs = 30) => {
    const now = performance.now();
    if (now - (lastTimes[key] || 0) < minGapMs) return false;
    lastTimes[key] = now;
    return true;
  };

  audio.playHit = function playHit(kind = 'flesh') {
    if (!this.ctx || this.muted || !this.sfxEnabled) return;
    if (!canTrigger(`hit_${kind}`, kind === 'crit' ? 26 : 34)) return;

    if (kind === 'crit') {
      this._tone('sine', this._jitter(148, 0.05), 46, 0.11, 0.32);
      this._tone('triangle', this._jitter(1280, 0.04), 1920, 0.09, 0.28);
      this._tone('sine', this._jitter(2180, 0.04), 2480, 0.075, 0.16, 0.018);
      this._noiseBurst(0.05, 'highpass', 3000, 0.18);
    } else if (kind === 'shield') {
      this._tone('triangle', this._jitter(1820, 0.06), 1080, 0.095, 0.26);
      this._tone('sine', this._jitter(2650, 0.08), 1650, 0.07, 0.14, 0.01);
      this._noiseBurst(0.045, 'highpass', 3600, 0.17);
    } else if (kind === 'armor') {
      this._tone('triangle', this._jitter(690, 0.06), 370, 0.07, 0.23);
      this._noiseBurst(0.038, 'bandpass', 2350, 0.18, 2.2);
    } else {
      this._tone('sine', this._jitter(195, 0.07), 58, 0.075, 0.26);
      this._noiseBurst(0.042, 'bandpass', 1520, 0.19, 1.5);
    }
  };

  audio.playKillConfirm = function playKillConfirm(isCrit = false) {
    if (!this.ctx || this.muted || !this.sfxEnabled) return;
    if (!canTrigger('kill_confirm', 45)) return;
    this._tone('sine', 156, 44, 0.15, 0.34);
    this._noiseBurst(0.055, 'lowpass', 780, 0.20);
    this._tone('triangle', isCrit ? 1180 : 880, isCrit ? 1780 : 1260, 0.085, isCrit ? 0.24 : 0.17, 0.025);
    if (isCrit) {
      this._tone('sine', 1960, 2380, 0.09, 0.16, 0.055);
    }
  };

  audio.playArmorBreak = function playArmorBreak() {
    if (!this.ctx || this.muted || !this.sfxEnabled) return;
    if (!canTrigger('armor_break', 60)) return;
    this._noiseBurst(0.16, 'highpass', 2100, 0.32);
    this._noiseBurst(0.12, 'bandpass', 980, 0.24, 1.6, 0.02);
    this._tone('triangle', 1080, 320, 0.18, 0.28);
    this._tone('sine', 1640, 740, 0.11, 0.18, 0.03);
  };

  audio.playPlayerHurt = function playPlayerHurt(mode = false) {
    if (!this.ctx || this.muted || !this.sfxEnabled) return;
    if (mode === true || mode === 'blocked') {
      this._tone('triangle', 880, 1420, 0.14, 0.32);
      this._noiseBurst(0.05, 'highpass', 3000, 0.16);
      return;
    }
    if (mode === 'armor') {
      this._tone('triangle', 380, 145, 0.13, 0.32);
      this._noiseBurst(0.08, 'bandpass', 1800, 0.24, 1.6);
      return;
    }
    if (mode === 'armor_break') {
      this.playArmorBreak();
      this._tone('sawtooth', 165, 62, 0.18, 0.32);
      return;
    }
    this._tone('sawtooth', 152, 50, 0.21, 0.40);
    this._tone('sine', 92, 36, 0.22, 0.34);
    this._noiseBurst(0.16, 'lowpass', 560, 0.34);
  };

  audio.playSurfaceImpact = function playSurfaceImpact(material = 'concrete', power = 1.0) {
    if (!this.ctx || this.muted || !this.sfxEnabled) return;
    if (!canTrigger(`surf_${material}`, 42)) return;
    const p = clamp(power, 0.5, 1.4);

    if (material === 'metal') {
      this._tone('triangle', this._jitter(1420, 0.10), 820, 0.065, 0.14 * p);
      this._noiseBurst(0.032, 'highpass', 3200, 0.12 * p);
      if (Math.random() < 0.28) {
        this._tone('sine', this._jitter(2850, 0.12), 1240, 0.11, 0.085 * p, 0.015);
      }
    } else if (material === 'wood') {
      this._noiseBurst(0.06, 'bandpass', 920, 0.16 * p, 1.7);
      this._tone('triangle', this._jitter(310, 0.12), 145, 0.055, 0.13 * p);
    } else if (material === 'sand') {
      this._noiseBurst(0.07, 'lowpass', 540, 0.15 * p);
      this._tone('sine', 120, 62, 0.05, 0.10 * p);
    } else {
      this._noiseBurst(0.048, 'bandpass', 1320, 0.14 * p, 1.3);
      this._tone('sine', this._jitter(210, 0.08), 88, 0.045, 0.11 * p);
    }
  };

  audio.playBarrelDent = function playBarrelDent() {
    if (!this.ctx || this.muted || !this.sfxEnabled) return;
    if (!canTrigger('barrel_dent', 45)) return;
    this._tone('triangle', this._jitter(340, 0.07), 215, 0.12, 0.24);
    this._tone('sine', this._jitter(535, 0.07), 380, 0.10, 0.16);
    this._noiseBurst(0.04, 'highpass', 2600, 0.14);
  };

  audio.playBulletWhiz = function playBulletWhiz() {
    if (!this.ctx || this.muted || !this.sfxEnabled) return;
    if (!canTrigger('bullet_whiz', 280)) return;
    this._tone('sine', this._jitter(1720, 0.08), 540, 0.085, 0.095);
    this._noiseBurst(0.075, 'bandpass', 1650, 0.10, 2.2);
  };
}

export function detectSurfaceMaterialAndNormal(game, x, z, dirX, dirZ) {
  const layout = game.layout;
  let material = 'concrete';
  const tx = game.worldToTileX(x);
  const ty = game.worldToTileY(z);

  if (layout?.grid?.[ty]) {
    const v = layout.grid[ty][tx];
    if (v === 3) {
      material = 'metal';
    } else if (v === 4) {
      material = 'metal';
      const roomIdx = layout.roomOwner?.[ty]?.[tx] ?? game.activeRoomIndex;
      const room = layout.rooms?.[roomIdx] || layout.rooms?.[game.activeRoomIndex];
      if (room?.containers?.length) {
        let bestDist = Infinity;
        let bestKind = 'container';
        for (const c of room.containers) {
          const d = Math.hypot(x - c.worldX, z - c.worldZ);
          if (d < bestDist) {
            bestDist = d;
            bestKind = c.kind || 'container';
          }
        }
        if (bestDist < 5.5) {
          if (bestKind === 'crate_cluster') material = 'wood';
          else if (bestKind === 'sandbag') material = 'sand';
          else material = 'metal';
        }
      }
    } else {
      material = 'concrete';
    }
  }

  let nx = -dirX;
  let nz = -dirZ;
  if (layout?.grid) {
    const openL = !game.isBlockedTile(tx - 1, ty);
    const openR = !game.isBlockedTile(tx + 1, ty);
    const openU = !game.isBlockedTile(tx, ty - 1);
    const openD = !game.isBlockedTile(tx, ty + 1);
    let candX = (openR ? 1 : 0) - (openL ? 1 : 0);
    let candZ = (openD ? 1 : 0) - (openU ? 1 : 0);
    if (candX !== 0 && candZ !== 0) {
      if (Math.abs(dirX) > Math.abs(dirZ)) candZ = 0;
      else candX = 0;
    }
    const len = Math.hypot(candX, candZ);
    if (len > 0.1) {
      nx = candX / len;
      nz = candZ / len;
    }
  }
  const nLen = Math.hypot(nx, nz) || 1;
  return { material, nx: nx / nLen, nz: nz / nLen };
}

export class ImpactFeedbackEngine {
  constructor(game) {
    this.game = game;
    this.debris = [];
    this.flashes = [];
    this.decals = [];
    this.smokePuffs = [];
    this.whizStreaks = [];

    this.hitMarker = {
      timer: 0,
      maxTimer: 0.18,
      kind: 'flesh',
      pop: 0,
      combo: 0,
      comboResetTimer: 0,
    };

    this.screenPulse = {
      timer: 0,
      maxTimer: 0.28,
      kind: 'hp',
      strength: 0,
      angle: null,
    };

    this._tmpVec3 = new THREE.Vector3();
  }

  clear() {
    const dg = this.game.dynamicGroup;
    if (dg) {
      for (const p of this.debris) dg.remove(p.mesh);
      for (const f of this.flashes) dg.remove(f.mesh);
      for (const d of this.decals) dg.remove(d.mesh);
      for (const s of this.smokePuffs) dg.remove(s.mesh);
      for (const w of this.whizStreaks) dg.remove(w.mesh);
    }
    this.debris = [];
    this.flashes = [];
    this.decals = [];
    this.smokePuffs = [];
    this.whizStreaks = [];
    this.hitMarker.timer = 0;
    this.hitMarker.combo = 0;
    this.screenPulse.timer = 0;
  }

  _rng() {
    return this.game.combatRng ? this.game.combatRng() : Math.random();
  }

  _addDebris(item) {
    if (!this.game.dynamicGroup) return;
    if (this.debris.length >= 135) {
      const old = this.debris.shift();
      this.game.dynamicGroup.remove(old.mesh);
    }
    this.game.dynamicGroup.add(item.mesh);
    this.debris.push(item);
  }

  _addFlash(mesh, x, y, z, dur = 0.095, startScale = 0.65, endScale = 1.45) {
    if (!this.game.dynamicGroup) return;
    if (this.flashes.length >= 34) {
      const old = this.flashes.shift();
      this.game.dynamicGroup.remove(old.mesh);
    }
    mesh.position.set(x, y, z);
    mesh.rotation.y = this._rng() * Math.PI * 2;
    mesh.scale.setScalar(startScale);
    this.game.dynamicGroup.add(mesh);
    this.flashes.push({ mesh, startScale, endScale, life: dur, maxLife: dur });
  }

  _addDecal(kind, x, z, radius, life = 11.0) {
    if (!this.game.dynamicGroup) return;
    if (this.decals.length >= 38) {
      const old = this.decals.shift();
      this.game.dynamicGroup.remove(old.mesh);
    }
    const mesh = buildGroundSplatterMesh(kind, radius);
    mesh.position.set(x, 0.025 + (this.decals.length % 5) * 0.001, z);
    mesh.rotation.y = this._rng() * Math.PI * 2;
    this.game.dynamicGroup.add(mesh);
    this.decals.push({ mesh, life, maxLife: life });
  }

  spawnMuzzleBurst(x, z, yaw, modelType) {
    if (!this.game.dynamicGroup || modelType === 'crossbow') return;
    const dirX = Math.sin(yaw);
    const dirZ = Math.cos(yaw);
    const isHeavy = modelType === 'sawedoff' || modelType === 'shotgun' || modelType === 'sniper' || modelType === 'launcher';
    const puffCount = isHeavy ? 2 : (modelType === 'rifle' || modelType === 'lmg' ? 1 : 0);

    for (let i = 0; i < puffCount; i++) {
      if (this.smokePuffs.length >= 24) {
        const old = this.smokePuffs.shift();
        this.game.dynamicGroup.remove(old.mesh);
      }
      const puff = buildMuzzleSmokePuff(isHeavy ? 0xdbe4ee : 0xcbd5e1, isHeavy ? 0.17 : 0.12);
      puff.position.set(x + dirX * (0.18 + i * 0.28), 1.05 + (this._rng() - 0.5) * 0.10, z + dirZ * (0.18 + i * 0.28));
      const r0 = isHeavy ? 0.08 : 0.06;
      puff.scale.set(r0 * 1.25, r0 * 0.72, r0 * 1.45);
      puff.rotation.y = yaw + (this._rng() - 0.5) * 0.8;
      this.game.dynamicGroup.add(puff);
      this.smokePuffs.push({
        mesh: puff,
        vx: dirX * (4.2 + i * 1.8) + (this._rng() - 0.5) * 1.4,
        vy: 0.55 + this._rng() * 0.35,
        vz: dirZ * (4.2 + i * 1.8) + (this._rng() - 0.5) * 1.4,
        startR: r0,
        endR: isHeavy ? 0.28 : 0.20,
        life: isHeavy ? 0.22 : 0.16,
        maxLife: isHeavy ? 0.22 : 0.16,
      });
    }

    if (modelType === 'sawedoff' || modelType === 'shotgun') {
      for (let i = 0; i < 4; i++) {
        const ang = yaw + (this._rng() - 0.5) * 0.65;
        const spd = 8.5 + this._rng() * 6.5;
        const mesh = buildImpactDebrisMesh('ricochet_spark');
        mesh.position.set(x, 1.04, z);
        mesh.scale.set(0.65, 0.65, 0.75);
        this._addDebris({
          mesh,
          vx: Math.sin(ang) * spd,
          vy: (this._rng() - 0.35) * 2.2,
          vz: Math.cos(ang) * spd,
          gravity: 11,
          drag: 0.14,
          bounce: 0.35,
          alignVel: true,
          life: 0.16 + this._rng() * 0.08,
          maxLife: 0.24,
        });
      }
    }
  }

  spawnSurfaceImpact(x, z, dirX, dirZ, material = 'concrete', opts = {}) {
    const { nx = -dirX, nz = -dirZ, modelType = 'rifle', isShotgun = false } = opts;
    const dot = dirX * nx + dirZ * nz;
    const rx = dirX - 2 * dot * nx;
    const rz = dirZ - 2 * dot * nz;
    const rLen = Math.hypot(rx, rz) || 1;
    const refX = rx / rLen;
    const refZ = rz / rLen;

    const power = modelType === 'sniper' ? 1.4 : isShotgun ? 0.72 : 1.0;
    const hitY = 0.98 + (this._rng() - 0.5) * 0.22;

    const flash = buildImpactFlashStarMesh(material);
    this._addFlash(
      flash,
      x + nx * 0.06,
      hitY,
      z + nz * 0.06,
      material === 'metal' || material === 'barrel' ? 0.10 : 0.085,
      0.55 * power,
      1.35 * power
    );

    if (material === 'metal' || material === 'barrel') {
      const count = modelType === 'sniper' ? 8 : isShotgun ? 2 : (material === 'barrel' ? 7 : 5);
      for (let i = 0; i < count; i++) {
        const mesh = buildImpactDebrisMesh('ricochet_spark');
        const spread = (this._rng() - 0.5) * 0.95;
        const baseAng = Math.atan2(refX, refZ) + spread;
        const spd = (5.5 + this._rng() * 7.0) * power;
        mesh.position.set(x + nx * 0.08, hitY, z + nz * 0.08);
        this._addDebris({
          mesh,
          vx: Math.sin(baseAng) * spd,
          vy: 1.4 + this._rng() * 3.4,
          vz: Math.cos(baseAng) * spd,
          gravity: 15,
          drag: 0.25,
          bounce: 0.52,
          alignVel: true,
          life: 0.22 + this._rng() * 0.14,
          maxLife: 0.36,
        });
      }
      if (!isShotgun || this._rng() < 0.35) {
        this._addDecal('scorch', x + nx * 0.22, z + nz * 0.22, 0.20 * power, 8.5);
      }
      if (material === 'barrel') {
        this.game.audio?.playBarrelDent?.();
        this.game.triggerCombatFlash?.(x, z, 18, 0.055, 0xff7b29, 9);
      } else {
        this.game.audio?.playSurfaceImpact?.('metal', power);
        if (modelType === 'sniper') this.game.triggerCombatFlash?.(x, z, 22, 0.06, 0xffd27d, 10);
      }
    } else if (material === 'wood') {
      const count = modelType === 'sniper' ? 8 : isShotgun ? 3 : 6;
      for (let i = 0; i < count; i++) {
        const mesh = buildImpactDebrisMesh('wood_splinter');
        const baseAng = Math.atan2(nx, nz) + (this._rng() - 0.5) * 1.4;
        const spd = (3.2 + this._rng() * 4.5) * power;
        mesh.position.set(x + nx * 0.08, hitY, z + nz * 0.08);
        mesh.scale.setScalar(0.8 + this._rng() * 0.55);
        this._addDebris({
          mesh,
          vx: Math.sin(baseAng) * spd,
          vy: 2.0 + this._rng() * 3.2,
          vz: Math.cos(baseAng) * spd,
          gravity: 16,
          drag: 0.45,
          bounce: 0.35,
          spinX: (this._rng() - 0.5) * 18,
          spinZ: (this._rng() - 0.5) * 18,
          life: 0.55 + this._rng() * 0.35,
          maxLife: 0.9,
        });
      }
      if (!isShotgun || this._rng() < 0.4) {
        this._addDecal('wood_scatter', x + nx * 0.3, z + nz * 0.3, 0.28, 9.0);
      }
      this.game.audio?.playSurfaceImpact?.('wood', power);
    } else if (material === 'sand') {
      const count = isShotgun ? 2 : 5;
      for (let i = 0; i < count; i++) {
        const mesh = buildImpactDebrisMesh('sand_clod');
        const baseAng = Math.atan2(nx, nz) + (this._rng() - 0.5) * 1.5;
        const spd = (2.4 + this._rng() * 3.2) * power;
        mesh.position.set(x + nx * 0.08, hitY * 0.8, z + nz * 0.08);
        this._addDebris({
          mesh,
          vx: Math.sin(baseAng) * spd,
          vy: 2.2 + this._rng() * 2.5,
          vz: Math.cos(baseAng) * spd,
          gravity: 18,
          drag: 0.35,
          bounce: 0.15,
          spinX: 9,
          spinZ: 7,
          life: 0.40 + this._rng() * 0.22,
          maxLife: 0.62,
        });
      }
      this.game.vfx?.play('smoke', { position: [x + nx * 0.12, hitY * 0.8, z + nz * 0.12], count: isShotgun ? 2 : 5 });
      this.game.audio?.playSurfaceImpact?.('sand', power);
    } else {
      const count = modelType === 'sniper' ? 7 : isShotgun ? 2 : 4;
      for (let i = 0; i < count; i++) {
        const mesh = buildImpactDebrisMesh('concrete_chip');
        const baseAng = Math.atan2(nx, nz) + (this._rng() - 0.5) * 1.3;
        const spd = (3.0 + this._rng() * 4.2) * power;
        mesh.position.set(x + nx * 0.08, hitY, z + nz * 0.08);
        mesh.scale.setScalar(0.75 + this._rng() * 0.55);
        this._addDebris({
          mesh,
          vx: Math.sin(baseAng) * spd,
          vy: 1.8 + this._rng() * 2.8,
          vz: Math.cos(baseAng) * spd,
          gravity: 18,
          drag: 0.4,
          bounce: 0.32,
          spinX: 14,
          spinZ: 11,
          life: 0.48 + this._rng() * 0.25,
          maxLife: 0.73,
        });
      }
      if (!isShotgun || this._rng() < 0.35) {
        this._addDecal('scorch', x + nx * 0.24, z + nz * 0.24, 0.22 * power, 8.5);
      }
      this.game.vfx?.play('smoke', { position: [x + nx * 0.12, hitY, z + nz * 0.12], count: isShotgun ? 1 : 4 });
      this.game.audio?.playSurfaceImpact?.('concrete', power);
    }
  }

  spawnCrateShatter(x, z) {
    for (let i = 0; i < 12; i++) {
      const mesh = buildImpactDebrisMesh('wood_splinter');
      const ang = (i / 12) * Math.PI * 2 + (this._rng() - 0.5) * 0.4;
      const spd = 2.8 + this._rng() * 4.6;
      mesh.position.set(x, 0.45 + this._rng() * 0.55, z);
      mesh.scale.set(1.1 + this._rng() * 0.7, 1.0, 1.0 + this._rng() * 0.8);
      this._addDebris({
        mesh,
        vx: Math.sin(ang) * spd,
        vy: 3.0 + this._rng() * 3.8,
        vz: Math.cos(ang) * spd,
        gravity: 16,
        drag: 0.5,
        bounce: 0.38,
        spinX: (this._rng() - 0.5) * 20,
        spinZ: (this._rng() - 0.5) * 20,
        life: 0.95 + this._rng() * 0.45,
        maxLife: 1.4,
      });
    }
    this._addDecal('wood_scatter', x, z, 0.82, 12.0);
    this.game.audio?.playSurfaceImpact?.('wood', 1.35);
  }

  onEnemyHit(e, info) {
    const {
      hitX = e.x,
      hitZ = e.z,
      dirX = 0,
      dirZ = 1,
      hpDelta = 0,
      armorDelta = 0,
      armorBroke = false,
      blockedByShield = false,
      isCrit = false,
      isMelee = false,
      killed = false,
      modelType = 'rifle',
      isBoltArrow = false,
      isPellet = false,
    } = info;

    const dLen = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / dLen;
    const nz = dirZ / dLen;
    const hitY = e.cfg?.isBoss ? 1.55 : 1.08;
    const radius = e.cfg?.radius || 0.55;

    const flashKind = blockedByShield ? 'shield' : isCrit ? 'crit' : (armorDelta > 0 && hpDelta <= 0) ? 'armor' : 'flesh';
    e._hitFlashTimer = isCrit || armorBroke ? 0.125 : 0.095;
    e._hitFlashMax = e._hitFlashTimer;
    e._hitFlashKind = flashKind;
    e._hpPopTimer = isCrit || armorBroke ? 0.22 : 0.15;

    const weaponWeight =
      isMelee ? 1.35 :
      modelType === 'sniper' || isBoltArrow ? 1.45 :
      modelType === 'sawedoff' || modelType === 'shotgun' ? 0.52 :
      modelType === 'rifle' || modelType === 'lmg' ? 0.88 :
      0.62;
    const recoilScale = (e.cfg?.isBoss ? 0.28 : 1.0) * (blockedByShield ? 0.45 : 1.0) * (isCrit ? 1.32 : 1.0) * weaponWeight;

    const sinY = Math.sin(e.yaw || 0);
    const cosY = Math.cos(e.yaw || 0);
    const localFwd = nx * sinY + nz * cosY;
    const localRight = nx * cosY - nz * sinY;
    e._hitRecoilX = clamp((e._hitRecoilX || 0) + localFwd * 0.46 * recoilScale, -0.58, 0.58);
    e._hitRecoilZ = clamp((e._hitRecoilZ || 0) - localRight * 0.36 * recoilScale, -0.46, 0.46);
    e._hitSpinY = clamp((e._hitSpinY || 0) + (this._rng() - 0.5) * 0.32 * recoilScale, -0.45, 0.45);
    e._hitSquash = clamp((e._hitSquash || 0) + 0.55 * recoilScale, 0, 1.0);

    if (!e.cfg?.isBoss && !e.cfg?.kamikaze && !blockedByShield) {
      const knockSpeed =
        isMelee ? 5.2 :
        modelType === 'sniper' || isBoltArrow ? 4.8 :
        isPellet ? 1.35 :
        modelType === 'rifle' || modelType === 'lmg' ? 2.4 : 1.7;
      e._knockVx = clamp((e._knockVx || 0) + nx * knockSpeed, -9.5, 9.5);
      e._knockVz = clamp((e._knockVz || 0) + nz * knockSpeed, -9.5, 9.5);
    }

    if (blockedByShield) {
      const shieldX = e.x + sinY * (radius + 0.15);
      const shieldZ = e.z + cosY * (radius + 0.15);
      this._addFlash(buildImpactFlashStarMesh('shield'), shieldX, hitY, shieldZ, 0.105, 0.68, 1.55);
      for (let i = 0; i < (isPellet ? 2 : 6); i++) {
        const ang = Math.atan2(-nx, -nz) + (this._rng() - 0.5) * 1.45;
        const spd = 6.2 + this._rng() * 5.8;
        const mesh = buildImpactDebrisMesh('shield_spark');
        mesh.position.set(shieldX, hitY, shieldZ);
        this._addDebris({
          mesh,
          vx: Math.sin(ang) * spd,
          vy: 1.5 + this._rng() * 3.0,
          vz: Math.cos(ang) * spd,
          gravity: 15,
          drag: 0.22,
          bounce: 0.55,
          alignVel: true,
          life: 0.22 + this._rng() * 0.12,
          maxLife: 0.34,
        });
      }
      this.game.triggerCombatFlash?.(shieldX, shieldZ, 16, 0.045, 0xdbeafe, 8);
    } else {
      if (armorBroke) {
        this._addFlash(buildImpactFlashStarMesh('armor_break'), e.x, hitY + 0.15, e.z, 0.14, 0.85, 2.0);
        this.game.spawnShockRing?.(e.x, hitY, e.z, Math.atan2(nx, nz), 0x7dd3fc, 0.22, 1.35, 0.26);
        for (let i = 0; i < 12; i++) {
          const ang = (i / 12) * Math.PI * 2 + (this._rng() - 0.5) * 0.4;
          const spd = 4.0 + this._rng() * 5.2;
          const mesh = buildImpactDebrisMesh('armor_shard');
          mesh.position.set(e.x, hitY, e.z);
          this._addDebris({
            mesh,
            vx: Math.sin(ang) * spd,
            vy: 2.8 + this._rng() * 3.6,
            vz: Math.cos(ang) * spd,
            gravity: 16,
            drag: 0.42,
            bounce: 0.45,
            spinX: (this._rng() - 0.5) * 20,
            spinZ: (this._rng() - 0.5) * 20,
            life: 0.65 + this._rng() * 0.3,
            maxLife: 0.95,
          });
        }
        this._addDecal('armor_dust', e.x, e.z, 0.55, 8.0);
        this.game.triggerCombatFlash?.(e.x, e.z, 26, 0.075, 0x38bdf8, 12);
        this.game.hitstopTimer = Math.max(this.game.hitstopTimer || 0, 0.036);
      } else if (armorDelta > 0) {
        this._addFlash(buildImpactFlashStarMesh('armor'), hitX, hitY, hitZ, 0.095, 0.58, 1.38);
        const count = isPellet ? 2 : 5;
        for (let i = 0; i < count; i++) {
          const ang = Math.atan2(-nx, -nz) + (this._rng() - 0.5) * 1.6;
          const spd = 3.2 + this._rng() * 4.2;
          const mesh = buildImpactDebrisMesh('armor_shard');
          mesh.position.set(hitX, hitY, hitZ);
          mesh.scale.setScalar(0.8);
          this._addDebris({
            mesh,
            vx: Math.sin(ang) * spd,
            vy: 2.2 + this._rng() * 2.8,
            vz: Math.cos(ang) * spd,
            gravity: 16,
            drag: 0.42,
            bounce: 0.45,
            spinX: 16,
            spinZ: 14,
            life: 0.45 + this._rng() * 0.22,
            maxLife: 0.68,
          });
        }
      }

      if (hpDelta > 0) {
        const entryKind = isCrit ? 'crit' : 'flesh';
        this._addFlash(
          buildImpactFlashStarMesh(entryKind),
          hitX,
          hitY,
          hitZ,
          isCrit ? 0.12 : 0.09,
          isCrit ? 0.78 : 0.56,
          isCrit ? 1.75 : 1.28
        );

        const bloodCount = isCrit ? 9 : (modelType === 'sniper' || isBoltArrow ? 8 : isPellet ? 2 : 5);
        const exitX = e.x + nx * (radius * 0.65);
        const exitZ = e.z + nz * (radius * 0.65);
        for (let i = 0; i < bloodCount; i++) {
          const mesh = buildImpactDebrisMesh(isCrit || i < 2 ? 'blood_heavy' : 'blood');
          const spread = (this._rng() - 0.5) * 0.95;
          const ang = Math.atan2(nx, nz) + spread;
          const spd = (3.8 + this._rng() * 5.8) * (isCrit || modelType === 'sniper' ? 1.25 : 1.0);
          mesh.position.set(exitX, hitY + (this._rng() - 0.5) * 0.25, exitZ);
          this._addDebris({
            mesh,
            vx: Math.sin(ang) * spd,
            vy: 1.4 + this._rng() * 2.8,
            vz: Math.cos(ang) * spd,
            gravity: 16,
            drag: 0.35,
            bounce: 0.12,
            alignVel: true,
            life: 0.36 + this._rng() * 0.22,
            maxLife: 0.58,
          });
        }

        if (!isPellet || this._rng() < 0.38) {
          this._addDecal(
            'blood',
            e.x + nx * (0.45 + this._rng() * 0.75) + (this._rng() - 0.5) * 0.35,
            e.z + nz * (0.45 + this._rng() * 0.75) + (this._rng() - 0.5) * 0.35,
            isCrit ? 0.42 : 0.26,
            10.5
          );
        }
      }

      if (isCrit) {
        for (let i = 0; i < 6; i++) {
          const ang = Math.atan2(nx, nz) + (this._rng() - 0.5) * 1.8;
          const spd = 5.5 + this._rng() * 5.0;
          const mesh = buildImpactDebrisMesh('crit_diamond');
          mesh.position.set(e.x, hitY + 0.1, e.z);
          this._addDebris({
            mesh,
            vx: Math.sin(ang) * spd,
            vy: 2.2 + this._rng() * 3.0,
            vz: Math.cos(ang) * spd,
            gravity: 14,
            drag: 0.32,
            bounce: 0.45,
            alignVel: true,
            life: 0.28 + this._rng() * 0.14,
            maxLife: 0.42,
          });
        }
        this.game.triggerCombatFlash?.(e.x, e.z, 24, 0.06, 0xfbbf24, 11);
        this.game.hitstopTimer = Math.max(this.game.hitstopTimer || 0, 0.028);
      }

      if (isBoltArrow && e.vis?.body) {
        this._impaleBoltOnEnemy(e, hitX, hitZ, nx, nz);
      }
    }

    const mkKind = killed
      ? 'kill'
      : armorBroke
        ? 'break'
        : isCrit
          ? 'crit'
          : blockedByShield
            ? 'shield'
            : armorDelta > 0 && hpDelta <= 0
              ? 'armor'
              : 'flesh';
    this.triggerHitMarker(mkKind);
  }

  _impaleBoltOnEnemy(e, hitX, hitZ, nx, nz) {
    e._impaledBolts = e._impaledBolts || [];
    if (e._impaledBolts.length >= 3) return;
    const bolt = buildHarpoonBoltMesh(false, true);
    const localAngle = Math.atan2(nx, nz) - (e.yaw || 0);
    const dx = hitX - e.x;
    const dz = hitZ - e.z;
    const cosY = Math.cos(-(e.yaw || 0));
    const sinY = Math.sin(-(e.yaw || 0));
    const lx = clamp(dx * cosY + dz * sinY, -0.32, 0.32);
    const lz = clamp(-dx * sinY + dz * cosY, -0.32, 0.32);
    bolt.position.set(lx * 0.45, (e.cfg?.isBoss ? 1.45 : 1.05) + (this._rng() - 0.5) * 0.22, lz * 0.45);
    bolt.rotation.y = localAngle;
    bolt.scale.setScalar(0.86);
    e.vis.body.add(bolt);
    e._impaledBolts.push({ mesh: bolt, baseYaw: localAngle, wobble: 0.26 });
  }

  onEnemyKill(e, info = {}) {
    const { dirX = e.killDirX || 0, dirZ = e.killDirZ || 1, isCrit = false, modelType = 'rifle', isBoltArrow = false } = info;
    const dLen = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / dLen;
    const nz = dirZ / dLen;
    const y = e.cfg?.isBoss ? 1.5 : 1.05;

    if (!e.cfg?.kamikaze) {
      for (let i = 0; i < (isCrit ? 12 : 8); i++) {
        const mesh = buildImpactDebrisMesh('blood_heavy');
        const ang = Math.atan2(nx, nz) + (this._rng() - 0.5) * 1.45;
        const spd = 4.2 + this._rng() * 6.5;
        mesh.position.set(e.x, y, e.z);
        this._addDebris({
          mesh,
          vx: Math.sin(ang) * spd,
          vy: 2.0 + this._rng() * 3.4,
          vz: Math.cos(ang) * spd,
          gravity: 16,
          drag: 0.34,
          bounce: 0.14,
          alignVel: true,
          life: 0.42 + this._rng() * 0.25,
          maxLife: 0.67,
        });
      }
      this._addDecal('blood_kill', e.x + nx * 0.55, e.z + nz * 0.55, e.cfg?.isBoss ? 1.25 : 0.68, 14.0);
    }

    const corpses = this.game.corpses;
    if (corpses && corpses.length > 0) {
      const last = corpses[corpses.length - 1];
      if (last && last.vis === e.vis) {
        const launchMult =
          modelType === 'sawedoff' || modelType === 'shotgun' ? 2.45 :
          modelType === 'sniper' || isBoltArrow ? 2.15 :
          isCrit ? 1.75 : 1.25;
        last.vx = nx * 2.6 * launchMult;
        last.vz = nz * 2.6 * launchMult;
      }
    }

    const heavyKill = isCrit || modelType === 'sniper' || modelType === 'sawedoff' || modelType === 'shotgun' || isBoltArrow;
    this.game.hitstopTimer = Math.max(this.game.hitstopTimer || 0, heavyKill ? 0.036 : 0.024);
    this.game.triggerCombatFlash?.(e.x, e.z, heavyKill ? 28 : 18, 0.075, isCrit ? 0xfbbf24 : 0xff453a, 12);
    if (heavyKill) {
      this.game.triggerShake?.(0.085, 0.85, Math.atan2(nx, nz));
    }
    this.triggerHitMarker('kill');
  }

  onPlayerHit(info) {
    const {
      prevHp,
      newHp,
      prevArmor,
      newArmor,
      sourceX = null,
      sourceZ = null,
      blockedByPan = false,
    } = info;
    const p = this.game.player;
    if (!p) return;

    const hpLost = Math.max(0, prevHp - newHp);
    const armorLost = Math.max(0, prevArmor - newArmor);
    const armorBroke = prevArmor > 0 && newArmor <= 0;

    let ang = null;
    if (sourceX !== null && sourceZ !== null) {
      ang = Math.atan2(sourceZ - p.z, sourceX - p.x);
    }

    if (blockedByPan) {
      this.screenPulse = { timer: 0.22, maxTimer: 0.22, kind: 'pan', strength: 0.65, angle: ang };
      this._addFlash(buildImpactFlashStarMesh('shield'), p.x, 1.12, p.z, 0.12, 0.75, 1.65);
      return;
    }

    if (armorBroke) {
      this.screenPulse = { timer: 0.42, maxTimer: 0.42, kind: 'armor_break', strength: 1.0, angle: ang };
      this.game.spawnDamageNumber?.(p.x, 2.35, p.z, '护甲击碎!', 'armor');
      this.game.audio?.playPlayerHurt?.('armor_break');
      this.game.spawnShockRing?.(p.x, 1.05, p.z, p.yaw || 0, 0x38bdf8, 0.25, 1.45, 0.28);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const mesh = buildImpactDebrisMesh('armor_shard');
        mesh.position.set(p.x, 1.08, p.z);
        this._addDebris({
          mesh,
          vx: Math.sin(a) * (3.5 + this._rng() * 3.5),
          vy: 2.5 + this._rng() * 2.5,
          vz: Math.cos(a) * (3.5 + this._rng() * 3.5),
          gravity: 16,
          drag: 0.4,
          bounce: 0.4,
          spinX: 18,
          spinZ: 14,
          life: 0.55,
          maxLife: 0.55,
        });
      }
      if (this.game.postfx) this.game.postfx.triggerImpact(0.85);
    } else if (armorLost > 0 && hpLost <= 0) {
      this.screenPulse = { timer: 0.24, maxTimer: 0.24, kind: 'armor', strength: clamp(armorLost / 20, 0.45, 0.9), angle: ang };
      this.game.audio?.playPlayerHurt?.('armor');
      this._addFlash(buildImpactFlashStarMesh('armor'), p.x, 1.1, p.z, 0.10, 0.62, 1.35);
      for (let i = 0; i < 5; i++) {
        const a = (ang ?? 0) + (this._rng() - 0.5) * 1.8;
        const mesh = buildImpactDebrisMesh('armor_shard');
        mesh.position.set(p.x, 1.05, p.z);
        this._addDebris({
          mesh,
          vx: Math.cos(a) * (3 + this._rng() * 3),
          vy: 2.0 + this._rng() * 2.2,
          vz: Math.sin(a) * (3 + this._rng() * 3),
          gravity: 16,
          drag: 0.4,
          bounce: 0.4,
          spinX: 15,
          spinZ: 12,
          life: 0.42,
          maxLife: 0.42,
        });
      }
    } else if (hpLost > 0) {
      const severity = clamp(hpLost / Math.max(1, p.maxHp * 0.28), 0.45, 1.0);
      this.screenPulse = { timer: 0.34, maxTimer: 0.34, kind: 'hp', strength: severity, angle: ang };
      this._addFlash(buildImpactFlashStarMesh('flesh'), p.x, 1.08, p.z, 0.10, 0.62, 1.4);
      for (let i = 0; i < 6; i++) {
        const a = (ang !== null ? ang + Math.PI : this._rng() * Math.PI * 2) + (this._rng() - 0.5) * 1.2;
        const mesh = buildImpactDebrisMesh('blood_heavy');
        mesh.position.set(p.x, 1.05, p.z);
        this._addDebris({
          mesh,
          vx: Math.cos(a) * (3.2 + this._rng() * 3.8),
          vy: 1.6 + this._rng() * 2.4,
          vz: Math.sin(a) * (3.2 + this._rng() * 3.8),
          gravity: 16,
          drag: 0.35,
          bounce: 0.12,
          alignVel: true,
          life: 0.35,
          maxLife: 0.35,
        });
      }
      if (this.game.postfx) this.game.postfx.triggerImpact(clamp(0.55 + severity * 0.42, 0.55, 1.0));
    }

    const arcs = this.game.damageArcs;
    if (arcs && arcs.length > 0) {
      const last = arcs[arcs.length - 1];
      last.kind = armorBroke ? 'armor_break' : (armorLost > 0 && hpLost <= 0) ? 'armor' : 'hp';
      last.strength = clamp((hpLost + armorLost) / 22, 0.55, 1.35);
    }
  }

  onPlayerNearMiss(pr) {
    if (pr._whizzed) return;
    pr._whizzed = true;
    this.game.audio?.playBulletWhiz?.();
  }

  triggerHitMarker(kind = 'flesh') {
    const hm = this.hitMarker;
    const incomingPrio = HITMARKER_PRIORITY[kind] || 1;
    const currentPrio = hm.timer > 0.04 ? (HITMARKER_PRIORITY[hm.kind] || 1) : 0;
    if (incomingPrio >= currentPrio) {
      hm.kind = kind;
    }
    const dur = kind === 'kill' ? 0.28 : kind === 'break' || kind === 'crit' ? 0.22 : 0.16;
    hm.timer = Math.max(hm.timer, dur);
    hm.maxTimer = Math.max(hm.maxTimer, dur);
    hm.pop = 1.0;
    hm.combo = hm.comboResetTimer > 0 ? Math.min(99, hm.combo + 1) : 1;
    hm.comboResetTimer = 1.4;
  }

  update(dt) {
    const dg = this.game.dynamicGroup;

    const hm = this.hitMarker;
    if (hm.timer > 0) hm.timer = Math.max(0, hm.timer - dt);
    if (hm.pop > 0) hm.pop = Math.max(0, hm.pop - dt * 7.5);
    if (hm.comboResetTimer > 0) {
      hm.comboResetTimer = Math.max(0, hm.comboResetTimer - dt);
      if (hm.comboResetTimer <= 0) hm.combo = 0;
    }
    if (this.screenPulse.timer > 0) {
      this.screenPulse.timer = Math.max(0, this.screenPulse.timer - dt);
    }

    for (let i = this.debris.length - 1; i >= 0; i--) {
      const p = this.debris[i];
      p.life -= dt;
      if (p.life <= 0) {
        if (dg) dg.remove(p.mesh);
        this.debris.splice(i, 1);
        continue;
      }
      const dragPow = Math.pow(p.drag ?? 0.35, dt);
      p.vx *= dragPow;
      p.vz *= dragPow;
      p.vy -= (p.gravity ?? 16) * dt;

      p.mesh.position.x += p.vx * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.position.y += p.vy * dt;
      if (p.mesh.position.y <= 0.045) {
        p.mesh.position.y = 0.045;
        p.vy = Math.abs(p.vy) * (p.bounce ?? 0.3);
        p.vx *= 0.62;
        p.vz *= 0.62;
      }

      if (p.alignVel) {
        const hSpd = Math.hypot(p.vx, p.vz);
        if (hSpd > 0.2) {
          p.mesh.rotation.y = Math.atan2(p.vx, p.vz);
          p.mesh.rotation.x = -Math.atan2(p.vy, hSpd);
        }
      } else {
        if (p.spinX) p.mesh.rotation.x += dt * p.spinX;
        if (p.spinZ) p.mesh.rotation.z += dt * p.spinZ;
      }

      const fade = clamp(p.life / Math.max(0.08, p.maxLife * 0.35), 0, 1);
      if (fade < 1) p.mesh.scale.multiplyScalar(0.92 + fade * 0.08);
    }

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life -= dt;
      if (f.life <= 0) {
        if (dg) dg.remove(f.mesh);
        this.flashes.splice(i, 1);
        continue;
      }
      const prog = 1 - f.life / f.maxLife;
      const sc = f.startScale + (f.endScale - f.startScale) * (1 - Math.pow(1 - prog, 2));
      f.mesh.scale.setScalar(sc);
      if (f.mesh.userData?.starMat) {
        f.mesh.userData.starMat.opacity = 0.94 * (1 - prog * prog);
      }
    }

    for (let i = this.smokePuffs.length - 1; i >= 0; i--) {
      const s = this.smokePuffs[i];
      s.life -= dt;
      if (s.life <= 0) {
        if (dg) dg.remove(s.mesh);
        this.smokePuffs.splice(i, 1);
        continue;
      }
      const prog = 1 - s.life / s.maxLife;
      const drag = Math.pow(0.08, dt);
      s.vx *= drag;
      s.vz *= drag;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      const r = s.startR + (s.endR - s.startR) * (1 - Math.pow(1 - prog, 2));
      s.mesh.scale.set(r * 1.25, r * 0.68, r * 1.45);
      s.mesh.material.opacity = (s.mesh.userData.baseOpacity || 0.16) * (1 - prog) * (1 - prog);
    }

    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.life -= dt;
      if (d.life <= 0) {
        if (dg) dg.remove(d.mesh);
        this.decals.splice(i, 1);
        continue;
      }
      if (d.life < 2.0) {
        d.mesh.material.opacity = (d.mesh.userData.baseOpacity || 0.6) * (d.life / 2.0);
      }
    }

    for (const b of this.game.barrels || []) {
      if (!b.alive || !b.mesh) continue;
      if ((b._hitWobble || 0) > 0) {
        b._hitWobble = Math.max(0, b._hitWobble - dt);
        const k = b._hitWobble / 0.24;
        b.mesh.rotation.z = Math.sin(b._hitWobble * 72) * 0.14 * k;
        b.mesh.rotation.x = Math.cos(b._hitWobble * 60) * 0.10 * k;
        const sq = 1 + Math.sin(k * Math.PI) * 0.10;
        b.mesh.scale.set(sq, 1 / sq, sq);
      } else if (b.mesh.rotation.z !== 0 || b.mesh.scale.x !== 1) {
        b.mesh.rotation.set(0, 0, 0);
        b.mesh.scale.set(1, 1, 1);
      }
    }

    for (const dc of this.game.destructibles || []) {
      if (!dc.alive || !dc.mesh) continue;
      if ((dc._hitWobble || 0) > 0) {
        dc._hitWobble = Math.max(0, dc._hitWobble - dt);
        const k = dc._hitWobble / 0.18;
        dc.mesh.rotation.z = Math.sin(dc._hitWobble * 66) * 0.12 * k;
        dc.mesh.scale.setScalar(1 + Math.sin(k * Math.PI) * 0.06);
      } else if (dc.mesh.rotation.z !== 0) {
        dc.mesh.rotation.z = 0;
        dc.mesh.scale.setScalar(1);
      }
    }
  }

  applyVisualReactions(dt) {
    const enemies = this.game.enemies || [];
    for (const e of enemies) {
      if (!e.alive || !e.vis) continue;

      if (Math.hypot(e._knockVx || 0, e._knockVz || 0) > 0.08) {
        const res = this.game.resolveCircleMove(e.x, e.z, (e._knockVx || 0) * dt, (e._knockVz || 0) * dt, e.cfg.radius);
        e.x = res.x;
        e.z = res.z;
        e.vis.root.position.set(e.x, 0, e.z);
        const kDecay = Math.pow(0.0012, dt);
        e._knockVx *= kDecay;
        e._knockVz *= kDecay;
      }

      const springDecay = Math.pow(0.0005, dt);
      if (Math.abs(e._hitRecoilX || 0) > 0.004 || Math.abs(e._hitRecoilZ || 0) > 0.004 || (e._hitSquash || 0) > 0.004) {
        const body = e.vis.body;
        if (body) {
          body.rotation.x += (e._hitRecoilX || 0);
          body.rotation.z += (e._hitRecoilZ || 0);
          body.rotation.y += (e._hitSpinY || 0);
          const sq = e._hitSquash || 0;
          body.scale.set(1 + sq * 0.10, 1 - sq * 0.09, 1 + sq * 0.10);
        }
        e._hitRecoilX = (e._hitRecoilX || 0) * springDecay;
        e._hitRecoilZ = (e._hitRecoilZ || 0) * springDecay;
        e._hitSpinY = (e._hitSpinY || 0) * springDecay;
        e._hitSquash = (e._hitSquash || 0) * springDecay;
      }

      if ((e._hitFlashTimer || 0) > 0 && e.vis.mats?.length) {
        e._hitFlashTimer = Math.max(0, e._hitFlashTimer - dt);
        const k = clamp(e._hitFlashTimer / Math.max(0.01, e._hitFlashMax || 0.095), 0, 1);
        const pal = HIT_FLASH_PALETTE[e._hitFlashKind] || HIT_FLASH_PALETTE.flesh;
        for (const m of e.vis.mats) {
          if (m?.emissive) {
            m.emissive.setHex(pal.hex);
            m.emissiveIntensity = pal.intensity * k;
          }
        }
      }

      if (e.vis.hpBg) {
        if ((e._hpPopTimer || 0) > 0) {
          e._hpPopTimer = Math.max(0, e._hpPopTimer - dt);
          const p = clamp(e._hpPopTimer / 0.18, 0, 1);
          const s = 1 + Math.sin(p * Math.PI * 0.5) * 0.28;
          e.vis.hpBg.scale.set(s, s, 1);
        } else {
          e.vis.hpBg.scale.set(1, 1, 1);
        }
      }

      if (e._impaledBolts?.length) {
        for (const b of e._impaledBolts) {
          if (b.wobble > 0) {
            b.wobble = Math.max(0, b.wobble - dt);
            const osc = Math.sin(b.wobble * 68) * (b.wobble / 0.26) * 0.18;
            b.mesh.rotation.y = b.baseYaw + osc;
            b.mesh.rotation.x = osc * 0.5;
          }
        }
      }
    }

    for (const dn of this.game.damageNumbers || []) {
      dn.age = (dn.age || 0) + dt;
      if (dn.vx) {
        dn.x += dn.vx * dt;
        dn.vx *= Math.max(0, 1 - dt * 5.2);
      }
      if (dn.vz) {
        dn.z += dn.vz * dt;
        dn.vz *= Math.max(0, 1 - dt * 5.2);
      }
    }
  }

  drawHudOverlay(ctx, cw, ch) {
    const game = this.game;
    if (game.phase !== 'playing') return;

    const sp = this.screenPulse;
    if (sp.timer > 0) {
      const a = clamp(sp.timer / Math.max(0.01, sp.maxTimer), 0, 1);
      const ease = a * a;
      ctx.save();
      const rgb =
        sp.kind === 'armor' || sp.kind === 'armor_break'
          ? '56, 189, 248'
          : sp.kind === 'pan'
            ? '226, 232, 240'
            : '239, 58, 58';
      const maxEdgeAlpha = (sp.kind === 'armor_break' ? 0.42 : sp.kind === 'armor' ? 0.26 : 0.34) * sp.strength * ease;
      const grad = ctx.createRadialGradient(
        cw * 0.5, ch * 0.5, Math.min(cw, ch) * 0.30,
        cw * 0.5, ch * 0.5, Math.hypot(cw, ch) * 0.56
      );
      grad.addColorStop(0, `rgba(${rgb}, 0)`);
      grad.addColorStop(1, `rgba(${rgb}, ${maxEdgeAlpha})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, cw, ch);
      ctx.restore();
    }

    if (game.damageArcs?.length > 0) {
      const cx = cw * 0.5;
      const cy = ch * 0.5;
      const rad = Math.min(cw, ch) * 0.23;
      ctx.save();
      for (const da of game.damageArcs) {
        const a = clamp(da.life / Math.max(0.01, da.maxLife), 0, 1);
        const isArmor = da.kind === 'armor' || da.kind === 'armor_break';
        const col = isArmor ? `rgba(56, 189, 248, ${a * 0.92})` : `rgba(244, 63, 63, ${a * 0.94})`;
        const glow = isArmor ? `rgba(125, 211, 252, ${a * 0.45})` : `rgba(239, 68, 68, ${a * 0.45})`;
        const w = (da.strength || 1) * 5.8;

        ctx.strokeStyle = glow;
        ctx.lineWidth = w + 5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(cx, cy, rad, da.angle - 0.34, da.angle + 0.34);
        ctx.stroke();

        ctx.strokeStyle = col;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, da.angle - 0.30, da.angle + 0.30);
        ctx.stroke();

        const tipR = rad + 13;
        const baseR = rad + 2;
        const ax = cx + Math.cos(da.angle) * tipR;
        const ay = cy + Math.sin(da.angle) * tipR;
        const lx = cx + Math.cos(da.angle - 0.085) * baseR;
        const ly = cy + Math.sin(da.angle - 0.085) * baseR;
        const rx = cx + Math.cos(da.angle + 0.085) * baseR;
        const ry = cy + Math.sin(da.angle + 0.085) * baseR;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(lx, ly);
        ctx.lineTo(rx, ry);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    if (game.damageNumbers?.length > 0) {
      const tmp = this._tmpVec3;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const dn of game.damageNumbers) {
        tmp.set(dn.x, dn.y, dn.z).project(game.camera);
        if (tmp.z < -1 || tmp.z > 1) continue;
        const sx = (tmp.x * 0.5 + 0.5) * cw;
        const sy = (-tmp.y * 0.5 + 0.5) * ch;
        const alpha = clamp(dn.life / Math.min(0.26, dn.maxLife), 0, 1);

        const age = dn.age ?? Math.max(0, dn.maxLife - dn.life);
        let scale = 1.0;
        if (age < 0.055) {
          scale = 0.68 + (age / 0.055) * 0.72;
        } else if (age < 0.14) {
          scale = 1.40 - ((age - 0.055) / 0.085) * 0.40;
        }
        if (dn.kind === 'crit') scale *= 1.16;
        else if (dn.kind === 'kill') scale *= 1.12;

        ctx.save();
        ctx.translate(sx, sy);
        ctx.scale(scale, scale);
        ctx.globalAlpha = alpha;
        ctx.font =
          dn.kind === 'crit'
            ? '900 18px system-ui, sans-serif'
            : dn.kind === 'armor' || dn.kind === 'player'
              ? '800 15px system-ui, sans-serif'
              : '800 14px system-ui, sans-serif';
        ctx.lineWidth = dn.kind === 'crit' ? 4.4 : 3.6;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(7, 11, 17, 0.94)';
        ctx.strokeText(dn.text, 0, 0);
        ctx.fillStyle =
          dn.kind === 'crit'
            ? '#fde047'
            : dn.kind === 'armor'
              ? '#7dd3fc'
              : dn.kind === 'shield'
                ? '#cbd5e1'
                : dn.kind === 'player'
                  ? '#ff5a5f'
                  : '#f8fafc';
        ctx.fillText(dn.text, 0, 0);
        ctx.restore();
      }
      ctx.restore();
    }

    const hm = this.hitMarker;
    if (hm.timer > 0) {
      const x = game.mouseScreen.x;
      const y = game.mouseScreen.y;
      const a = clamp(hm.timer / Math.min(0.14, hm.maxTimer), 0, 1);
      const pop = 1 + hm.pop * 0.42;
      const k = hm.kind;

      ctx.save();
      ctx.translate(x, y);
      ctx.scale(pop, pop);
      ctx.lineCap = 'round';

      const drawCross = (r0, r1, stroke, width) => {
        ctx.strokeStyle = `rgba(8, 12, 18, ${a * 0.85})`;
        ctx.lineWidth = width + 2.4;
        ctx.beginPath();
        ctx.moveTo(-r1, -r1); ctx.lineTo(-r0, -r0);
        ctx.moveTo(r1, -r1); ctx.lineTo(r0, -r0);
        ctx.moveTo(-r1, r1); ctx.lineTo(-r0, r0);
        ctx.moveTo(r1, r1); ctx.lineTo(r0, r0);
        ctx.stroke();

        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        ctx.stroke();
      };

      if (k === 'kill') {
        drawCross(4.5, 14.5, `rgba(255, 72, 64, ${a})`, 2.9);
        const ringProg = 1 - clamp(hm.timer / Math.max(0.01, hm.maxTimer), 0, 1);
        ctx.strokeStyle = `rgba(255, 110, 96, ${a * 0.78})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(0, 0, 11 + ringProg * 14, 0, Math.PI * 2);
        ctx.stroke();
      } else if (k === 'break') {
        drawCross(4.5, 13.5, `rgba(56, 189, 248, ${a})`, 2.6);
        ctx.strokeStyle = `rgba(186, 230, 253, ${a * 0.9})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(0, -14); ctx.lineTo(0, -8);
        ctx.moveTo(0, 14); ctx.lineTo(0, 8);
        ctx.moveTo(-14, 0); ctx.lineTo(-8, 0);
        ctx.moveTo(14, 0); ctx.lineTo(8, 0);
        ctx.stroke();
      } else if (k === 'crit') {
        drawCross(4.5, 13.5, `rgba(250, 204, 21, ${a})`, 2.6);
        ctx.strokeStyle = `rgba(254, 240, 138, ${a * 0.92})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, -6.5); ctx.lineTo(6.5, 0); ctx.lineTo(0, 6.5); ctx.lineTo(-6.5, 0); ctx.closePath();
        ctx.stroke();
      } else if (k === 'shield') {
        ctx.strokeStyle = `rgba(203, 213, 225, ${a * 0.95})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(-10, -5); ctx.lineTo(-6, 0); ctx.lineTo(-10, 5);
        ctx.moveTo(10, -5); ctx.lineTo(6, 0); ctx.lineTo(10, 5);
        ctx.stroke();
      } else if (k === 'armor') {
        drawCross(5, 11.5, `rgba(125, 211, 252, ${a})`, 2.3);
      } else {
        drawCross(4.8, 10.8, `rgba(255, 244, 214, ${a})`, 2.2);
      }

      ctx.restore();
    }
  }
}
