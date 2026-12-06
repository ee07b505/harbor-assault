// 海港突击 · HARBOR ASSAULT — 分武器 3D 动态弹道、枪口喷烟、口径抛壳与全链路受击反馈适配层（v5.4 写实枪弹版）
// 与核心 game.js / uiAdapter.js / tacticalAdapter.js / tacticalAiAdapter.js 零侵入解耦
import * as THREE from '../vendor/three.module.min.js';
import { WEAPONS, RECOIL_IMPULSES_27, computePlayerDamage } from './data.js';
import {
  buildPlayerProjectileMesh,
  buildEnemyProjectileMesh,
  buildHarpoonBoltMesh,
  buildWeaponMuzzleFlashGroup,
  buildShellCasingMesh,
  buildBeltLinkMesh,
  buildShotgunWadMesh,
  buildShockRingMesh,
  buildVaporTrailMesh,
  buildWhipTracerMesh,
  buildImpactFlashStarMesh,
  buildImpactDebrisMesh,
  buildGroundSplatterMesh,
} from './projectiles3d.js';
import {
  ImpactFeedbackEngine,
  patchAudioFeedback,
  detectSurfaceMaterialAndNormal,
} from './impactFeedback.js';

const MUZZLE_Z_BY_TYPE = {
  pistol: 0.48,
  sawedoff: 0.72,
  shotgun: 1.02,
  crossbow: 0.88,
  smg: 0.68,
  rifle: 1.02,
  dmr: 1.16,
  sniper: 1.24,
  lmg: 1.14,
  launcher: 0.84,
  crowbar: 0.60,
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function inferEnemyArchetype(opts) {
  if (opts.enemyArchetype) return opts.enemyArchetype;
  const wName = String(opts.weaponName || '');
  const spd = Math.hypot(opts.vx || 0, opts.vz || 0);
  if (wName.includes('重机炮') || String(opts.killerName || '').includes('铁锚')) return 'boss';
  if (spd >= 45 || wName.includes('狙击')) return 'sniper';
  if (wName.includes('霰弹')) return 'buckshot';
  return 'standard';
}

export function applyBallisticVfx(GameClass) {
  const proto = GameClass.prototype;
  if (proto._ballisticVfxPatched) return;
  proto._ballisticVfxPatched = true;

  const origInitThree = proto.initThree;
  const origClearWorld = proto.clearWorld;
  const origTryFirePlayer = proto.tryFirePlayer;
  const origUpdateShells = proto.updateShells;
  const origDamageEnemy = proto.damageEnemy;
  const origKillEnemy = proto.killEnemy;
  const origDamagePlayer = proto.damagePlayer;
  const origBreakDestructible = proto.breakDestructible;
  const origSpawnDamageNumber = proto.spawnDamageNumber;
  const origSyncVisuals = proto.syncVisuals;
  const origDrawCrosshair = proto.drawCrosshair;
  const origExposeAgentHook = proto.exposeAgentHook;

  proto.initThree = function initThree(...args) {
    origInitThree.apply(this, args);
    this.ballisticFx = [];
    this.weaponShotCounters = this.weaponShotCounters || {};
    this._activeHitMeta = null;
    this._lastBallisticTick = -1;
    this._impactFx = new ImpactFeedbackEngine(this);
    if (this.audio) patchAudioFeedback(this.audio);

    const pv = this.playerVisual;
    if (pv && pv.weaponMount) {
      const legacyFlash = pv.muzzleFlash;
      if (legacyFlash) {
        legacyFlash.visible = false;
        pv.weaponMount.remove(legacyFlash);
      }

      const muzzleAnchor = new THREE.Group();
      muzzleAnchor.position.set(0, 0.06, MUZZLE_Z_BY_TYPE.pistol);
      pv.weaponMount.add(muzzleAnchor);

      let activeFlash = buildWeaponMuzzleFlashGroup('pistol');
      muzzleAnchor.add(activeFlash);
      pv._customMuzzleAnchor = muzzleAnchor;
      pv._activeMuzzleFlash = activeFlash;

      const origSetWeaponModel = pv.setWeaponModel;
      pv.setWeaponModel = modelType => {
        const mt = modelType || 'pistol';
        origSetWeaponModel(mt);
        muzzleAnchor.position.set(0, 0.06, MUZZLE_Z_BY_TYPE[mt] ?? 0.9);
        if (activeFlash) muzzleAnchor.remove(activeFlash);
        activeFlash = buildWeaponMuzzleFlashGroup(mt);
        muzzleAnchor.add(activeFlash);
        pv._activeMuzzleFlash = activeFlash;
      };

      const origUpdateAnim = pv.updateAnim;
      pv.updateAnim = (dt, st) => {
        origUpdateAnim(dt, st);
        if (legacyFlash) legacyFlash.visible = false;
        if (activeFlash) {
          const show = (st?.muzzleTimer || 0) > 0;
          activeFlash.visible = show;
          if (activeFlash.userData?.muzzleMat) {
            activeFlash.userData.muzzleMat.opacity = show ? 0.96 : 0;
          }
          if (show && !activeFlash.userData?.noSpin) {
            activeFlash.rotation.z += 1.65;
          }
        }
      };

      const curCfg = this.currentWeaponCfg?.();
      if (curCfg?.modelType) pv.setWeaponModel(curCfg.modelType);
    }
  };

  proto.clearWorld = function clearWorld(...args) {
    origClearWorld.apply(this, args);
    this.ballisticFx = [];
    this._activeHitMeta = null;
    this._lastBallisticTick = -1;
    this._impactFx?.clear();
  };

  proto.tryFirePlayer = function tryFirePlayer(...args) {
    const slot = this.currentSlotObj?.();
    const cfg = slot ? WEAPONS[slot.id] : null;
    const prevShots = this.runStats?.shotsFired || 0;

    const result = origTryFirePlayer.apply(this, args);

    if (cfg && this.player && (this.runStats?.shotsFired || 0) > prevShots) {
      const baseAngle = Math.atan2(Math.sin(this.player.yaw), Math.cos(this.player.yaw));
      const dirX = Math.sin(baseAngle);
      const dirZ = Math.cos(baseAngle);
      const muzzleDist = (MUZZLE_Z_BY_TYPE[cfg.modelType] ?? 0.95) + 0.12;
      const sx = this.player.x + dirX * muzzleDist;
      const sz = this.player.z + dirZ * muzzleDist;

      if (!cfg.suppressed) {
        this._impactFx?.spawnMuzzleBurst(sx, sz, baseAngle, cfg.modelType);
      }

      if (cfg.modelType === 'sniper') {
        const rayDist = Math.min(cfg.maxRange, this.raycastWallDistance(sx, sz, dirX, dirZ, cfg.maxRange));
        if (rayDist > 4.6) {
          this.spawnShockRing(sx + dirX * 4.0, 1.05, sz + dirZ * 4.0, baseAngle, 0xe2e8f0, 0.06, 0.22, 0.13);
        }
        if (rayDist > 8.8) {
          this.spawnShockRing(sx + dirX * 7.6, 1.05, sz + dirZ * 7.6, baseAngle, 0xe2e8f0, 0.05, 0.18, 0.14);
        }
      }
    }
    return result;
  };

  proto.spawnProjectile = function spawnProjectile(opts) {
    let mesh;
    let enriched;
    if (opts.owner === 'player') {
      const weaponId = opts.weaponId || this.currentWeaponCfg?.()?.id || 'BasicPistol';
      const wCfg = WEAPONS[weaponId];
      const modelType = opts.modelType || wCfg?.modelType || 'pistol';
      const shotIdx = this.weaponShotCounters?.[weaponId] || 1;

      let isTracer = Boolean(opts.isTracer);
      if (weaponId === 'M249' || weaponId === 'DP28') {
        const slot = this.currentSlotObj?.();
        isTracer = isTracer || (slot && slot.mag <= 15) || shotIdx % 3 === 0;
      } else if (weaponId === 'AK74M' || weaponId === 'AUG') {
        isTracer = isTracer || shotIdx % 3 === 0;
      } else if (weaponId === 'MP7' || weaponId === 'MP9' || weaponId === 'Vector45') {
        isTracer = isTracer || shotIdx % 4 === 0;
      }

      enriched = {
        ...opts,
        weaponId,
        modelType,
        isTracer,
        explosiveRadius: opts.explosiveRadius ?? wCfg?.explosiveRadius ?? 0,
        bypassesShield: Boolean(opts.bypassesShield || wCfg?.bypassesShield),
        suppressed: Boolean(opts.suppressed || wCfg?.suppressed),
        critPrimed: Boolean(opts.critPrimed),
        triggerHeat: opts.triggerHeat || 0,
      };
      mesh = buildPlayerProjectileMesh(enriched);
    } else {
      const archetype = inferEnemyArchetype(opts);
      enriched = { ...opts, enemyArchetype: archetype };
      mesh = buildEnemyProjectileMesh(enriched);

      if (archetype === 'sniper') {
        const spd = Math.hypot(opts.vx, opts.vz) || 1;
        const dx = opts.vx / spd;
        const dz = opts.vz / spd;
        const rayDist = Math.min(opts.maxDist || 32, this.raycastWallDistance(opts.x, opts.z, dx, dz, 30));
        this.spawnVaporTrail(opts.x, opts.z, opts.x + dx * rayDist, opts.z + dz * rayDist, true);
        this.spawnShockRing(opts.x, 1.05, opts.z, Math.atan2(dx, dz), 0xff2a66, 0.16, 0.62, 0.22);
      }
    }

    const isShotgunPellet =
      enriched.owner === 'player' && (enriched.modelType === 'sawedoff' || enriched.modelType === 'shotgun');
    const y0 = isShotgunPellet ? 1.05 + (this.combatRng() - 0.5) * 0.14 : 1.05;
    const vy = isShotgunPellet ? (this.combatRng() - 0.5) * 1.15 : 0;

    mesh.position.set(opts.x, y0, opts.z);
    mesh.rotation.y = Math.atan2(opts.vx, opts.vz);
    this.dynamicGroup.add(mesh);
    this.projectiles.push({
      ...enriched,
      startX: opts.x,
      startZ: opts.z,
      y: y0,
      vy,
      traveled: 0,
      age: 0,
      nextMachDist: enriched.owner === 'player' && enriched.modelType === 'sniper' ? 5.2 : 9999,
      machRingsSpawned: 0,
      hitIds: new Set(),
      mesh,
    });
  };

  proto.spawnShellCasing = function spawnShellCasing(x, z, yaw, explicitModelType = null) {
    const modelType = explicitModelType || this.currentWeaponCfg?.()?.modelType || 'pistol';
    if (this.shells.length > 36) {
      const old = this.shells.shift();
      this.dynamicGroup.remove(old.mesh);
    }
    const mesh = buildShellCasingMesh(modelType);
    const sideAngle = yaw - Math.PI * 0.5 + (this.combatRng() - 0.5) * 0.45;
    mesh.position.set(x, 1.06, z);
    mesh.rotation.y = yaw;
    this.dynamicGroup.add(mesh);
    this.shells.push({
      mesh,
      vx: Math.sin(sideAngle) * (2.5 + this.combatRng() * 1.4),
      vy: 3.3 + this.combatRng() * 1.2,
      vz: Math.cos(sideAngle) * (2.5 + this.combatRng() * 1.4),
      spinX: 9 + this.combatRng() * 8,
      spinZ: (this.combatRng() - 0.5) * 14,
      life: modelType === 'shotgun' || modelType === 'sawedoff' || modelType === 'launcher' ? 2.1 : 1.45,
    });
  };

  proto.spawnBeltLink = function spawnBeltLink(x, z, yaw) {
    if (this.shells.length > 40) {
      const old = this.shells.shift();
      this.dynamicGroup.remove(old.mesh);
    }
    const mesh = buildBeltLinkMesh();
    const sideAngle = yaw - Math.PI * 0.5 + (this.combatRng() - 0.5) * 0.65;
    mesh.position.set(x, 1.02, z);
    this.dynamicGroup.add(mesh);
    this.shells.push({
      mesh,
      vx: Math.sin(sideAngle) * (1.8 + this.combatRng() * 1.0),
      vy: 2.5 + this.combatRng() * 0.9,
      vz: Math.cos(sideAngle) * (1.8 + this.combatRng() * 1.0),
      spinX: 12,
      spinZ: 10,
      life: 1.8,
    });
  };

  proto.queueDelayedShell = function queueDelayedShell(delaySec, modelType) {
    this.ballisticFx = this.ballisticFx || [];
    this.ballisticFx.push({ kind: 'delayed_shell', timer: delaySec, modelType });
  };

  proto.spawnShotgunWad = function spawnShotgunWad(x, z, yaw, variant = 'red') {
    this.ballisticFx = this.ballisticFx || [];
    const mesh = buildShotgunWadMesh(variant);
    const dirX = Math.sin(yaw);
    const dirZ = Math.cos(yaw);
    mesh.position.set(x + dirX * 0.25, 1.04, z + dirZ * 0.25);
    mesh.rotation.y = yaw;
    this.dynamicGroup.add(mesh);
    this.ballisticFx.push({
      kind: 'wad',
      mesh,
      vx: dirX * 15.5 + (this.combatRng() - 0.5) * 1.4,
      vy: 0.7 + this.combatRng() * 0.5,
      vz: dirZ * 15.5 + (this.combatRng() - 0.5) * 1.4,
      life: 1.5,
      maxLife: 1.5,
    });
  };

  proto.spawnVaporTrail = function spawnVaporTrail(x1, z1, x2, z2, isEnemy = false) {
    this.ballisticFx = this.ballisticFx || [];
    const mesh = buildVaporTrailMesh(x1, z1, x2, z2, isEnemy);
    this.dynamicGroup.add(mesh);
    const dur = isEnemy ? 0.30 : 0.42;
    this.ballisticFx.push({ kind: 'vapor', mesh, life: dur, maxLife: dur });
  };

  proto.spawnWhipTracer = function spawnWhipTracer(pr, impactX, impactZ) {
    const dx = impactX - (pr.startX ?? pr.originX ?? impactX);
    const dz = impactZ - (pr.startZ ?? pr.originZ ?? impactZ);
    const totalDist = Math.hypot(dx, dz);
    if (totalDist < 0.35) return;

    const isEnemy = pr.owner !== 'player';
    const style = isEnemy ? (pr.enemyArchetype || 'standard') : (pr.isBoltArrow ? 'crossbow' : pr.modelType || 'rifle');
    const maxSeg =
      style === 'sniper' || style === 'dmr' ? 2.2 :
      style === 'lmg' && pr.isTracer ? 1.7 :
      style === 'smg' && pr.isTracer ? 1.3 :
      style === 'sawedoff' || style === 'shotgun' ? 0.55 :
      1.05;
    const segLen = Math.min(totalDist, maxSeg);
    const ux = dx / totalDist;
    const uz = dz / totalDist;
    const x1 = impactX - ux * segLen;
    const z1 = impactZ - uz * segLen;

    this.ballisticFx = this.ballisticFx || [];
    if (this.ballisticFx.length > 64) {
      const idx = this.ballisticFx.findIndex(fx => fx.kind === 'whip');
      if (idx >= 0) {
        if (this.ballisticFx[idx].mesh) this.dynamicGroup.remove(this.ballisticFx[idx].mesh);
        this.ballisticFx.splice(idx, 1);
      }
    }
    const mesh = buildWhipTracerMesh(x1, z1, impactX, impactZ, style, Boolean(pr.isTracer), isEnemy);
    this.dynamicGroup.add(mesh);
    const dur =
      style === 'crossbow' ? 0.08 :
      style === 'lmg' && pr.isTracer ? 0.07 :
      style === 'sawedoff' || style === 'shotgun' ? 0.045 :
      isEnemy ? 0.065 : 0.055;
    this.ballisticFx.push({ kind: 'whip', mesh, life: dur, maxLife: dur });
  };

  proto.spawnShockRing = function spawnShockRing(x, y, z, yaw, colorHex = 0xfff4d2, startR = 0.14, endR = 0.55, duration = 0.22) {
    this.ballisticFx = this.ballisticFx || [];
    const mesh = buildShockRingMesh(colorHex, startR);
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    this.dynamicGroup.add(mesh);
    this.ballisticFx.push({ kind: 'ring', mesh, startR, endR, life: duration, maxLife: duration });
  };

  proto.spawnEmbeddedBolt = function spawnEmbeddedBolt(x, z, yaw) {
    this.ballisticFx = this.ballisticFx || [];
    const bolts = this.ballisticFx.filter(fx => fx.kind === 'embedded_bolt');
    if (bolts.length >= 14) {
      const oldest = bolts[0];
      if (oldest.mesh) this.dynamicGroup.remove(oldest.mesh);
      const idx = this.ballisticFx.indexOf(oldest);
      if (idx >= 0) this.ballisticFx.splice(idx, 1);
    }
    const mesh = buildHarpoonBoltMesh(false, true);
    mesh.position.set(x - Math.sin(yaw) * 0.22, 1.04, z - Math.cos(yaw) * 0.22);
    mesh.rotation.y = yaw;
    this.dynamicGroup.add(mesh);
    this.ballisticFx.push({ kind: 'embedded_bolt', mesh, baseYaw: yaw, wobble: 0.24, life: 5.5, maxLife: 5.5 });
  };

  proto.updateBallisticFx = function updateBallisticFx(dt) {
    if (this._lastBallisticTick === this.tick) return;
    this._lastBallisticTick = this.tick;
    this._impactFx?.update(dt);
    if (!this.ballisticFx || this.ballisticFx.length === 0) return;
    for (let i = this.ballisticFx.length - 1; i >= 0; i--) {
      const fx = this.ballisticFx[i];
      if (fx.kind === 'delayed_shell') {
        fx.timer -= dt;
        if (fx.timer <= 0) {
          if (this.player && this.player.action !== 'DEAD') {
            this.spawnShellCasing(this.player.x, this.player.z, this.player.yaw, fx.modelType);
            this.audio?.playShellClink();
          }
          this.ballisticFx.splice(i, 1);
        }
        continue;
      }

      fx.life -= dt;
      const progress = clamp(1 - fx.life / Math.max(0.001, fx.maxLife), 0, 1);

      if (fx.kind === 'vapor') {
        const ud = fx.mesh.userData;
        const fade = (1 - progress) * (1 - progress);
        const rc = ud.coreBaseR * (1 - progress * 0.45);
        const rm = ud.mistBaseR * (1 + progress * 1.6);
        ud.core.scale.set(Math.max(0.004, rc), Math.max(0.004, rc), ud.len);
        ud.mist.scale.set(rm, rm, ud.len);
        ud.coreMat.opacity = ud.coreBaseOpacity * fade;
        ud.mistMat.opacity = ud.mistBaseOpacity * fade;
        fx.mesh.rotation.z += dt * 4.2;
      } else if (fx.kind === 'whip') {
        const ud = fx.mesh.userData;
        const snap = progress * progress;
        const remainLen = Math.max(0.08, ud.len * (1 - snap * 0.85));
        const curX = ud.startX + (ud.endX - ud.startX) * (snap * 0.85);
        const curZ = ud.startZ + (ud.endZ - ud.startZ) * (snap * 0.85);
        const r = Math.max(0.004, ud.baseR * (1 - progress * 0.55));
        fx.mesh.position.set(curX, 1.05, curZ);
        fx.mesh.scale.set(r, r, remainLen);
        fx.mesh.material.opacity = ud.baseOpacity * (1 - progress);
      } else if (fx.kind === 'ring') {
        const r = fx.startR + (fx.endR - fx.startR) * (1 - Math.pow(1 - progress, 2));
        fx.mesh.scale.setScalar(r);
        fx.mesh.material.opacity = 0.78 * (1 - progress);
      } else if (fx.kind === 'wad') {
        const drag = Math.pow(0.04, dt);
        fx.vx *= drag;
        fx.vz *= drag;
        fx.vy -= 11.5 * dt;
        fx.mesh.position.x += fx.vx * dt;
        fx.mesh.position.z += fx.vz * dt;
        fx.mesh.position.y = Math.max(0.05, fx.mesh.position.y + fx.vy * dt);
        if (fx.mesh.position.y <= 0.06) {
          fx.vy *= -0.3;
          fx.vx *= 0.55;
          fx.vz *= 0.55;
        }
        fx.mesh.rotation.x += dt * 11;
        fx.mesh.rotation.z += dt * 8;
      } else if (fx.kind === 'embedded_bolt') {
        if (fx.wobble > 0) {
          fx.wobble = Math.max(0, fx.wobble - dt);
          const osc = Math.sin(fx.wobble * 68) * (fx.wobble / 0.24) * 0.16;
          fx.mesh.rotation.y = fx.baseYaw + osc;
          fx.mesh.rotation.x = osc * 0.5;
        }
        if (fx.life < 0.8) {
          fx.mesh.scale.setScalar(Math.max(0.05, fx.life / 0.8));
        }
      }

      if (fx.life <= 0) {
        if (fx.mesh) this.dynamicGroup.remove(fx.mesh);
        this.ballisticFx.splice(i, 1);
      }
    }
  };

  proto.updateProjectiles = function updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.age = (pr.age || 0) + dt;
      const stepDist = Math.hypot(pr.vx * dt, pr.vz * dt);
      const subSteps = Math.max(1, Math.ceil(stepDist / 0.55));
      const spd = Math.hypot(pr.vx, pr.vz) || 1;
      const dirX = pr.vx / spd;
      const dirZ = pr.vz / spd;
      let remove = false;

      for (let s = 0; s < subSteps && !remove; s++) {
        pr.x += (pr.vx * dt) / subSteps;
        pr.z += (pr.vz * dt) / subSteps;
        pr.traveled += stepDist / subSteps;
        if (pr.vy) {
          pr.y = clamp((pr.y ?? 1.05) + (pr.vy * dt) / subSteps, 0.35, 1.65);
        }

        if (pr.owner === 'player' && pr.modelType === 'sniper' && (pr.machRingsSpawned || 0) < 2 && pr.traveled >= (pr.nextMachDist || 9999)) {
          pr.machRingsSpawned = (pr.machRingsSpawned || 0) + 1;
          pr.nextMachDist = (pr.nextMachDist || 5.2) + 6.2;
          this.spawnShockRing(pr.x, 1.05, pr.z, Math.atan2(pr.vx, pr.vz), 0xfff4d2, 0.06, 0.24, 0.13);
        }

        const blocked = this.isBlockedTile(this.worldToTileX(pr.x), this.worldToTileY(pr.z));
        if (blocked || pr.traveled >= pr.maxDist) {
          if (pr.owner === 'player' && (pr.explosiveRadius || 0) > 0) {
            this.explodeAt?.(pr.x, pr.z, pr.explosiveRadius, pr.damage, true, false, false, false);
            this.spawnWhipTracer(pr, pr.x, pr.z);
            remove = true;
            break;
          }
          if (blocked) {
            const { material, nx, nz } = detectSurfaceMaterialAndNormal(this, pr.x, pr.z, dirX, dirZ);
            const isShotgun = pr.modelType === 'shotgun' || pr.modelType === 'sawedoff';
            if (pr.owner === 'player' && pr.isBoltArrow) {
              this.spawnEmbeddedBolt(pr.x, pr.z, Math.atan2(pr.vx, pr.vz));
              this._impactFx?.spawnSurfaceImpact(pr.x, pr.z, dirX, dirZ, material, { nx, nz, modelType: 'crossbow', isShotgun: false });
            } else {
              this._impactFx?.spawnSurfaceImpact(pr.x, pr.z, dirX, dirZ, material, { nx, nz, modelType: pr.modelType, isShotgun });
              if (pr.modelType === 'sniper' || pr.modelType === 'dmr') {
                this.spawnShockRing(pr.x, 1.0, pr.z, Math.atan2(pr.vx, pr.vz), 0xffe49e, 0.14, 0.64, 0.20);
              }
            }
            this.spawnWhipTracer(pr, pr.x, pr.z);
          } else {
            this.spawnWhipTracer(pr, pr.x, pr.z);
          }
          remove = true;
          break;
        }

        if (pr.owner === 'player') {
          for (const b of this.barrels) {
            if (!b.alive) continue;
            if (Math.hypot(pr.x - b.x, pr.z - b.z) <= b.radius + 0.28) {
              b.hp -= pr.damage;
              b._hitWobble = 0.24;
              const bNx = (pr.x - b.x) / Math.max(0.1, Math.hypot(pr.x - b.x, pr.z - b.z));
              const bNz = (pr.z - b.z) / Math.max(0.1, Math.hypot(pr.x - b.x, pr.z - b.z));
              this._impactFx?.spawnSurfaceImpact(pr.x, pr.z, dirX, dirZ, 'barrel', {
                nx: bNx,
                nz: bNz,
                modelType: pr.modelType,
                isShotgun: pr.modelType === 'sawedoff' || pr.modelType === 'shotgun',
              });
              this.spawnWhipTracer(pr, pr.x, pr.z);
              if ((pr.explosiveRadius || 0) > 0) this.explodeAt?.(pr.x, pr.z, pr.explosiveRadius, pr.damage, true, false, false, false);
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
              dc._hitWobble = 0.18;
              const dNx = (pr.x - dc.x) / Math.max(0.1, Math.hypot(pr.x - dc.x, pr.z - dc.z));
              const dNz = (pr.z - dc.z) / Math.max(0.1, Math.hypot(pr.x - dc.x, pr.z - dc.z));
              this._impactFx?.spawnSurfaceImpact(pr.x, pr.z, dirX, dirZ, 'wood', {
                nx: dNx,
                nz: dNz,
                modelType: pr.modelType,
                isShotgun: pr.modelType === 'sawedoff' || pr.modelType === 'shotgun',
              });
              this.spawnWhipTracer(pr, pr.x, pr.z);
              if ((pr.explosiveRadius || 0) > 0) this.explodeAt?.(pr.x, pr.z, pr.explosiveRadius, pr.damage, true, false, false, false);
              if (pr.isBoltArrow && dc.hp > 0) {
                this.spawnEmbeddedBolt(pr.x, pr.z, Math.atan2(pr.vx, pr.vz));
              }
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

              this._activeHitMeta = {
                hitX: pr.x,
                hitZ: pr.z,
                dirX,
                dirZ,
                modelType: pr.modelType || 'rifle',
                weaponId: pr.weaponId || 'AK74M',
                isBoltArrow: Boolean(pr.isBoltArrow),
                isPellet: pr.modelType === 'sawedoff' || pr.modelType === 'shotgun',
                enemyId: e.id,
              };
              try {
                if ((pr.explosiveRadius || 0) > 0) {
                  this.explodeAt?.(pr.x, pr.z, pr.explosiveRadius, damage, true, false, false, false);
                } else {
                  this.damageEnemy(e, damage, isCrit, false, dirX, dirZ, Boolean(pr.bypassesShield));
                }
              } finally {
                this._activeHitMeta = null;
              }

              if (pr.modelType === 'sniper' || pr.modelType === 'dmr' || isCrit) {
                this.spawnShockRing(e.x, 1.05, e.z, Math.atan2(dirX, dirZ), isCrit ? 0xfbbf24 : 0xfff4d2, 0.16, 0.68, 0.19);
              }
              if ((pr.pierce || 0) > 0) {
                pr.pierce--;
              } else {
                this.spawnWhipTracer(pr, pr.x, pr.z);
                remove = true;
                break;
              }
            }
          }
        } else {
          const distToPlayer = Math.hypot(pr.x - this.player.x, pr.z - this.player.z);
          if (distToPlayer <= this.player.radius + 0.24) {
            this.damagePlayer(pr.damage, pr.killerName || '走私敌兵', pr.weaponName || '枪械', pr.x - pr.vx * 0.08, pr.z - pr.vz * 0.08);
            this.spawnWhipTracer(pr, pr.x, pr.z);
            remove = true;
            break;
          } else if (distToPlayer <= this.player.radius + 1.05 && this.player.action !== 'DEAD') {
            this._impactFx?.onPlayerNearMiss(pr);
          }
        }
      }

      if (remove) {
        this.dynamicGroup.remove(pr.mesh);
        this.projectiles.splice(i, 1);
      } else {
        const py = pr.y ?? 1.05;
        pr.mesh.position.set(pr.x, py, pr.z);
        const ud = pr.mesh.userData;

        if (ud?.liveTrail) {
          const curLen = clamp(pr.traveled * 0.30, 0.08, ud.maxTrailLen || 0.72);
          if (ud.liveTrailUniformXY) {
            ud.liveTrail.scale.set(1, 1, curLen);
          } else {
            const br = ud.liveTrailBaseR || 0.036;
            ud.liveTrail.scale.set(br, br, curLen);
          }
        }
        if (ud?.groundGraze) {
          ud.groundGraze.position.y = 0.04 - py;
        }
        if (ud?.spinGroup) {
          ud.spinGroup.rotation.z += dt * (ud.spinRate || 22);
          if (ud.spinRate) ud.spinGroup.rotation.x += dt * 9;
        }
        if (ud?.critHalo) {
          ud.critHalo.rotation.z += dt * 14;
        }
        if (ud?.pelletMesh && ud.tumble) {
          ud.pelletMesh.rotation.x += dt * 16;
          ud.pelletMesh.rotation.y += dt * 12;
        }
        if (ud?.coolingMat) {
          const coolT = clamp((pr.traveled / Math.max(1, pr.maxDist) - 0.32) / 0.68, 0, 1);
          ud.coolingMat.color.lerpColors(ud.coolingStart, ud.coolingEnd, coolT);
        }
        if (ud?.pulse) {
          const sc = 1 + Math.sin(pr.age * 24) * 0.10;
          pr.mesh.scale.setScalar(sc);
        }
        // 写实弹道：飞行中的枪弹不再沿途喷射烟花状火星尾坠（仅保留弹体微弱曳光与真实命中火花）
        if (pr.owner === 'player' && pr.modelType === 'launcher' && this.combatRng() < 0.12) {
          this.vfx.play('smoke', { position: [pr.x, py - 0.02, pr.z], count: 1 });
        }
      }
    }
  };

  proto.spawnDamageNumber = function spawnDamageNumber(x, y, z, text, kind = 'normal') {
    const meta = this._activeHitMeta;
    const rawStr = String(text);
    const numMatch = rawStr.match(/^(\d+)(!?)$/);

    if (meta?.isPellet && meta.enemyId !== undefined && numMatch) {
      const addVal = parseInt(numMatch[1], 10);
      const nowMs = performance.now();
      for (let i = this.damageNumbers.length - 1; i >= 0; i--) {
        const dn = this.damageNumbers[i];
        if (dn._aggEnemyId === meta.enemyId && (nowMs - (dn._aggTs || 0)) <= 90) {
          dn._aggTotal = (dn._aggTotal || 0) + addVal;
          dn._aggHits = (dn._aggHits || 1) + 1;
          dn._aggTs = nowMs;
          if (kind === 'crit') dn.kind = 'crit';
          else if (dn.kind !== 'crit' && kind === 'armor') dn.kind = 'armor';
          dn.text = dn.kind === 'crit' ? `${dn._aggTotal}!` : `${dn._aggTotal}`;
          dn.life = Math.max(dn.life, dn.kind === 'crit' ? 0.86 : 0.72);
          dn.maxLife = Math.max(dn.maxLife, dn.life);
          dn.age = 0.015;
          dn.vy = Math.max(dn.vy, 1.85);
          return;
        }
      }
    }

    origSpawnDamageNumber.call(this, x, y, z, text, kind);
    const created = this.damageNumbers[this.damageNumbers.length - 1];
    if (created) {
      created.age = 0;
      if (meta) {
        const perp = (this.combatRng() - 0.5) * 1.6;
        created.vx = (meta.dirX || 0) * 1.45 - (meta.dirZ || 0) * perp;
        created.vz = (meta.dirZ || 0) * 1.45 + (meta.dirX || 0) * perp;
        if (meta.isPellet && meta.enemyId !== undefined && numMatch) {
          created._aggEnemyId = meta.enemyId;
          created._aggTotal = parseInt(numMatch[1], 10);
          created._aggHits = 1;
          created._aggTs = performance.now();
        }
      }
    }
  };

  proto.damageEnemy = function damageEnemy(e, rawDamage, isCrit, isMelee, dirX, dirZ, bypassShield = false) {
    if (!e || !e.alive) return;
    const prevHp = e.hp;
    const prevArmor = e.armor || 0;
    const prevAlive = e.alive;

    let blockedByShield = false;
    if (e.cfg?.hasFrontShield && !bypassShield) {
      const eFwdX = Math.sin(e.yaw);
      const eFwdZ = Math.cos(e.yaw);
      if (dirX * eFwdX + dirZ * eFwdZ < -0.35) blockedByShield = true;
    }

    const meta = this._activeHitMeta || {};
    this._lastKillMeta = {
      dirX,
      dirZ,
      isCrit,
      modelType: isMelee ? 'crowbar' : (meta.modelType || this.currentWeaponCfg?.()?.modelType || 'rifle'),
      isBoltArrow: Boolean(meta.isBoltArrow),
    };

    origDamageEnemy.call(this, e, rawDamage, isCrit, isMelee, dirX, dirZ, bypassShield);

    const hpDelta = Math.max(0, prevHp - Math.max(0, e.hp));
    const armorDelta = Math.max(0, prevArmor - Math.max(0, e.armor || 0));
    const armorBroke = prevArmor > 0 && (e.armor || 0) <= 0;
    const killed = prevAlive && !e.alive;

    this._impactFx?.onEnemyHit(e, {
      hitX: meta.hitX ?? e.x,
      hitZ: meta.hitZ ?? e.z,
      dirX,
      dirZ,
      rawDamage,
      hpDelta,
      armorDelta,
      armorBroke,
      blockedByShield,
      isCrit,
      isMelee,
      killed,
      modelType: isMelee ? 'crowbar' : (meta.modelType || 'rifle'),
      isBoltArrow: Boolean(meta.isBoltArrow),
      isPellet: Boolean(meta.isPellet),
    });
  };

  proto.killEnemy = function killEnemy(e, isCrit = false) {
    const wasAlive = Boolean(e?.alive);
    origKillEnemy.call(this, e, isCrit);
    if (wasAlive && !e.alive) {
      this._impactFx?.onEnemyKill(e, {
        ...(this._lastKillMeta || {}),
        isCrit,
      });
    }
  };

  proto.breakDestructible = function breakDestructible(dc) {
    const wasAlive = Boolean(dc?.alive);
    origBreakDestructible.call(this, dc);
    if (wasAlive && !dc.alive) {
      this._impactFx?.spawnCrateShatter(dc.x, dc.z);
    }
  };

  proto.damagePlayer = function damagePlayer(rawDamage, killerName, weaponName, sourceX = null, sourceZ = null) {
    if (!this.player || this.phase !== 'playing' || this.player.action === 'DEAD') {
      return origDamagePlayer.call(this, rawDamage, killerName, weaponName, sourceX, sourceZ);
    }
    const prevHp = this.player.hp;
    const prevArmor = this.player.armor || 0;
    const prevPanCd = this.player.luckyPanCd || 0;

    const origPlayHurt = this.audio?.playPlayerHurt;
    let suppressedHurt = false;
    if (prevArmor > 0 && this.audio && origPlayHurt) {
      this.audio.playPlayerHurt = blocked => {
        if (blocked) origPlayHurt.call(this.audio, true);
        else suppressedHurt = true;
      };
    }

    try {
      origDamagePlayer.call(this, rawDamage, killerName, weaponName, sourceX, sourceZ);
    } finally {
      if (this.audio && origPlayHurt) this.audio.playPlayerHurt = origPlayHurt;
    }

    const newHp = this.player.hp;
    const newArmor = this.player.armor || 0;
    const blockedByPan = (this.player.luckyPanCd || 0) > prevPanCd;
    const tookAny = blockedByPan || newHp < prevHp || newArmor < prevArmor;

    if (tookAny) {
      if (suppressedHurt && newHp < prevHp && !(prevArmor > 0 && newArmor <= 0)) {
        this.audio?.playPlayerHurt?.(false);
      }
      this._impactFx?.onPlayerHit({
        prevHp,
        newHp,
        prevArmor,
        newArmor,
        sourceX,
        sourceZ,
        blockedByPan,
      });
    }
  };

  proto.updateShells = function updateShells(dt) {
    origUpdateShells.call(this, dt);
    for (const s of this.shells) {
      if (s.spinZ) s.mesh.rotation.z += dt * s.spinZ;
    }
    this.updateBallisticFx(dt);
  };

  proto.syncVisuals = function syncVisuals(dt) {
    origSyncVisuals.call(this, dt);
    if (this.phase === 'playing') {
      this._impactFx?.applyVisualReactions(dt);
    }
  };

  proto.drawCrosshair = function drawCrosshair() {
    if (this.phase !== 'playing' || !this._impactFx || !this.crossCtx) {
      return origDrawCrosshair.call(this);
    }
    const savedNums = this.damageNumbers;
    const savedArcs = this.damageArcs;
    const savedHm = this.hitMarkerTimer;
    this.damageNumbers = [];
    this.damageArcs = [];
    this.hitMarkerTimer = 0;
    try {
      origDrawCrosshair.call(this);
    } finally {
      this.damageNumbers = savedNums;
      this.damageArcs = savedArcs;
      this.hitMarkerTimer = savedHm;
    }
    this._impactFx.drawHudOverlay(this.crossCtx, this.crossCanvas.width, this.crossCanvas.height);
  };

  proto.exposeAgentHook = function exposeAgentHook() {
    origExposeAgentHook.call(this);
    const hook = window.__omGame;
    if (!hook) return;

    const origSendAction = hook.sendAction;
    hook.sendAction = action => {
      const t = action?.type || action?.name;
      if (t === 'grantWeapon' && WEAPONS[action.weaponId]) {
        const wCfg = WEAPONS[action.weaponId];
        const cap = this.ownedUpgrades?.has('ExtMagazine') ? wCfg.extMag : wCfg.mag;
        const slotIdx = wCfg.slotType === 'pistol' ? 2 : 0;
        this.player.slots[slotIdx] = { id: wCfg.id, mag: cap, reserve: Math.round(wCfg.maxReserve * 0.7) };
        this.switchSlot(slotIdx);
        return { ok: true, weaponId: wCfg.id, activeSlot: this.player.activeSlot };
      }
      if (t === 'aimNearestEnemy') {
        const alive = (this.enemies || [])
          .filter(e => e.alive && Math.hypot(e.x - this.player.x, e.z - this.player.z) < 24)
          .sort((a, b) => Math.hypot(a.x - this.player.x, a.z - this.player.z) - Math.hypot(b.x - this.player.x, b.z - this.player.z));
        const target = alive[0];
        if (!target) return { ok: false, reason: 'no_enemy_nearby' };
        this.player.yaw = Math.atan2(target.x - this.player.x, target.z - this.player.z);
        this.mouseWorld.set(target.x, 0, target.z);
        const proj = new THREE.Vector3(target.x, 1.05, target.z).project(this.camera);
        this.mouseScreen.x = (proj.x * 0.5 + 0.5) * window.innerWidth;
        this.mouseScreen.y = (-proj.y * 0.5 + 0.5) * window.innerHeight;
        return { ok: true, targetId: target.id, type: target.typeId, dist: Math.hypot(target.x - this.player.x, target.z - this.player.z) };
      }
      if (t === 'fireShot') {
        this.tryFirePlayer();
        return { ok: true, shotsFired: this.runStats?.shotsFired || 0 };
      }
      if (t === 'grantArmor') {
        this.player.armor = Math.min(this.player.maxArmor || 100, Number(action.amount ?? 65));
        return { ok: true, armor: this.player.armor };
      }
      return origSendAction(action);
    };

    const origRunSelfTests = hook.runSelfTests;
    if (origRunSelfTests) {
      hook.runSelfTests = () => {
        const base = origRunSelfTests();
        const proj3dOk =
          Object.values(WEAPONS).every(w => {
            const m = buildPlayerProjectileMesh({
              weaponId: w.id,
              modelType: w.modelType,
              isBoltArrow: Boolean(w.isBoltArrow),
              isTracer: true,
              critPrimed: true,
            });
            return Boolean(m && m.children.length >= 2);
          }) &&
          ['standard', 'buckshot', 'sniper', 'boss'].every(a => {
            const m = buildEnemyProjectileMesh({ enemyArchetype: a });
            return Boolean(m && m.children.length >= 2);
          }) &&
          Object.keys(MUZZLE_Z_BY_TYPE).every(mt => Boolean(buildWeaponMuzzleFlashGroup(mt)));

        const impactOk =
          Boolean(this._impactFx) &&
          typeof this.audio?.playSurfaceImpact === 'function' &&
          typeof this.audio?.playBarrelDent === 'function' &&
          typeof this.audio?.playBulletWhiz === 'function' &&
          ['flesh', 'crit', 'armor', 'armor_break', 'shield', 'metal', 'concrete', 'wood', 'sand', 'barrel'].every(
            k => Boolean(buildImpactFlashStarMesh(k))
          ) &&
          ['blood', 'blood_heavy', 'armor_shard', 'wood_splinter', 'concrete_chip', 'sand_clod', 'ricochet_spark', 'shield_spark', 'crit_diamond'].every(
            k => Boolean(buildImpactDebrisMesh(k))
          ) &&
          ['blood', 'blood_kill', 'scorch', 'wood_scatter', 'armor_dust'].every(
            k => Boolean(buildGroundSplatterMesh(k, 0.35))
          ) &&
          Boolean(buildWhipTracerMesh(0, 0, 5, 0, 'rifle', true, false));

        const weaponsIntegrityOk =
          Object.values(WEAPONS).length >= 8 &&
          RECOIL_IMPULSES_27.length === 27 &&
          Object.values(WEAPONS).every(w => w.damage > 0 && w.fireRate > 0 && w.mag > 0 && w.muzzleSpeed >= 30);

        return {
          ...base,
          weapon_data_integrity: weaponsIntegrityOk,
          per_weapon_3d_projectiles: proj3dOk,
          impact_feedback_system: impactOk,
        };
      };
    }
  };
}
