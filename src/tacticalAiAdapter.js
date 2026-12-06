// 海港突击 · 《盟军敢死队》潜行感知 + 《F.E.A.R. / Intravenous 2》小队协同 AI 适配层（零侵入解耦）
import { DIFFICULTIES, WEAPONS } from './data.js';
import { TILE_SIZE } from './levelGen.js';
import { HarborAudio } from './audio.js';
import { findGridPath, computeSeparationForce } from './pathfinding.js';
import {
  VISION_PROFILES,
  WEAPON_NOISE_RADIUS,
  QUIET_AMBUSH_WEAPONS,
  createVisionConeVisual,
  updateVisionConeVisual,
  attachRadioOfficerPack,
  spawnNoiseRipple,
  updateNoiseRipples,
  registerStealthCorpse,
  updateStealthCorpses,
  isPlayerStealthConcealed,
  evaluateConeSight,
  scanForCorpsesInCone,
  cleanupStealthVisuals,
} from './stealthSense.js';
import {
  ENEMY_MAG_SIZES,
  getRoomBlackboard,
  cleanupSquadBoards,
  pushTacticalBark,
  updateTacticalBarks,
  stepRoomSquadDirector,
  chooseSquadTacticalPosition,
  computeHazardEvadeVector,
  drawTacticalOverlays,
} from './squadDirector.js';

function isUnvisitedCombatRoom(game, roomIdx) {
  const r = game?.layout?.rooms?.[roomIdx];
  return Boolean(r && (r.isCombatRoom || r.isBossRoom) && r.state === 'UNVISITED');
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeAngle(a) {
  return ((a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
}

function turnToward(cur, target, maxStep) {
  const diff = normalizeAngle(target - cur);
  if (Math.abs(diff) <= maxStep) return target;
  return cur + Math.sign(diff) * maxStep;
}

/** 扩展 HarborAudio：起疑轻响、电台呼叫双哔、切断通讯音效、警报汽笛与潜行暗杀暴击 */
function extendTacticalAiAudio() {
  const ap = HarborAudio.prototype;
  if (ap._commandosAiAudioPatched) return;
  ap._commandosAiAudioPatched = true;

  ap.playSuspicionChime = function playSuspicionChime() {
    this._tone('sine', 420, 560, 0.11, 0.08);
  };
  ap.playRadioChannelBeep = function playRadioChannelBeep() {
    this._tone('square', 980, 1180, 0.06, 0.07);
    this._tone('square', 1180, 1320, 0.06, 0.07, 0.09);
  };
  ap.playRadioCut = function playRadioCut() {
    this._noiseBurst(0.09, 'bandpass', 1400, 0.12, 1.5);
    this._tone('triangle', 880, 320, 0.14, 0.10);
  };
  ap.playAlarmKlaxon = function playAlarmKlaxon() {
    this._tone('sawtooth', 520, 460, 0.24, 0.12);
    this._tone('sawtooth', 520, 460, 0.24, 0.12, 0.30);
  };
  ap.playStealthAmbush = function playStealthAmbush() {
    this._noiseBurst(0.07, 'lowpass', 720, 0.16, 1.0);
    this._tone('triangle', 220, 680, 0.12, 0.13);
  };
}

function patchVisionKeyLegend() {
  const svg = document.querySelector('#pause-modal .help-diagram');
  const leg = svg?.querySelector('[data-tactical-legend]');
  if (leg && !leg.textContent.includes('视野锥')) {
    leg.textContent = `${leg.textContent} · V 视野锥`;
  }
}

/** 初始化单个敌兵的潜行/小队战术字段与 3D 视野锥 */
function initEnemyTacticalFields(game, enemy) {
  enemy.suspicion = 0;
  enemy.suspicionGrace = 0;
  enemy.investigateX = enemy.x;
  enemy.investigateZ = enemy.z;
  enemy.investigateTimer = 0;
  enemy.scanPhase = (game.combatRng?.() || Math.random()) * Math.PI * 2;
  enemy.baseScanYaw = enemy.yaw || 0;
  enemy.searchSweepTimer = 0;
  enemy.isRadioOfficer = false;
  enemy.radioCallTimer = 0;
  enemy.radioCallDuration = 1.8;
  enemy.magLeft = ENEMY_MAG_SIZES[enemy.type] || 6;
  enemy.reloadTimer = 0;
  enemy.suppression = 0;
  enemy.suppressDuckTimer = 0;
  enemy.suppressCd = 0;
  enemy.evadeTimer = 0;
  enemy.evadeDirX = 0;
  enemy.evadeDirZ = 0;
  enemy._canSeePlayer = false;
  enemy._lastRole = null;

  if (!enemy.cfg.isBoss && game.dynamicGroup) {
    const vc = createVisionConeVisual();
    vc.group.visible = false;
    game.dynamicGroup.add(vc.group);
    enemy.visionCone = vc;
  }
}

/** 渐进式警报传导：只惊动目击者与呼喊半径内队友，并驱动通讯兵读条 1.8s 呼叫全房增援 */
function triggerRadioOfficerCall(game, roomIndex, lkpX, lkpZ) {
  const bb = getRoomBlackboard(game, roomIndex);
  if (bb.radioTriggered || bb.radioCut) return;

  const officer = game.enemies.find(
    e => e.alive && e.roomIndex === roomIndex && e.isRadioOfficer
  );
  if (!officer || officer.radioCallTimer > 0) return;

  officer.aiState = Math.max(officer.aiState, 2);
  officer.aggro = 1.0;
  officer.suspicion = 1.0;
  officer.lastSeenX = lkpX;
  officer.lastSeenZ = lkpZ;
  officer.hasLastSeen = true;
  officer.radioCallDuration = 1.8;
  officer.radioCallTimer = 1.8;
  officer.windupTimer = 0;
  officer.burstLeft = 0;

  game.audio?.playRadioChannelBeep?.();
  pushTacticalBark(game, officer, '呼叫增援!', 'radio', true);
  game.showRadioToast('敌通讯兵正在呼叫增援 · 速打断', 1.9);
}

function alertEnemyToCombat(game, enemy, lkpX, lkpZ, barkText = '发现敌军!', shoutRadius = 7.6) {
  if (!enemy || !enemy.alive) return;
  const bb = getRoomBlackboard(game, enemy.roomIndex);
  const wasUnalerted = enemy.aiState < 2;

  enemy.aiState = 3;
  enemy.aggro = 1.0;
  enemy.suspicion = 1.0;
  enemy.lastSeenX = lkpX;
  enemy.lastSeenZ = lkpZ;
  enemy.hasLastSeen = true;
  if (wasUnalerted) {
    enemy.alertDelay = Math.min(enemy.alertDelay || 0, 0.22);
    enemy.alertShowTimer = 0.85;
  }

  bb.updateLkp(lkpX, lkpZ, true);
  if (bb.alarmState === 'STEALTH') {
    bb.alarmState = 'LOCAL';
    game.audio?.setCombatActive?.(true);
    game.audio?.playRadioAlert?.();
  }
  if (wasUnalerted && barkText) {
    pushTacticalBark(game, enemy, barkText, 'combat', true);
  }

  let engagedCount = 0;
  let roomTotal = 0;
  for (const ally of game.enemies) {
    if (!ally.alive || ally.roomIndex !== enemy.roomIndex) continue;
    roomTotal++;
    const d = Math.hypot(ally.x - enemy.x, ally.z - enemy.z);
    if (ally !== enemy && ally.aiState < 2 && d <= shoutRadius) {
      ally.aiState = 2;
      ally.aggro = 1.0;
      ally.suspicion = 1.0;
      ally.alertDelay = 0.22 + (game.combatRng?.() || 0.2) * 0.26;
      ally.alertShowTimer = 0.80;
      ally.lastSeenX = lkpX;
      ally.lastSeenZ = lkpZ;
      ally.hasLastSeen = true;
    }
    if (ally.aiState >= 2) engagedCount++;
  }

  const officer = game.enemies.find(o => o.alive && o.roomIndex === enemy.roomIndex && o.isRadioOfficer);
  if (officer && !bb.radioTriggered && !bb.radioCut && officer.radioCallTimer <= 0) {
    const distToOfficer = Math.hypot(officer.x - enemy.x, officer.z - enemy.z);
    if (officer === enemy || distToOfficer <= shoutRadius + 2.4 || engagedCount >= Math.ceil(roomTotal * 0.5)) {
      triggerRadioOfficerCall(game, enemy.roomIndex, lkpX, lkpZ);
    }
  }
}

/** 通讯兵 1.8s 读条完成：拉响全房警报并投放该房原本保留的空降增援 */
function completeFullRoomAlarm(game, officer) {
  const roomIdx = officer.roomIndex;
  const room = game.layout?.rooms?.[roomIdx];
  const bb = getRoomBlackboard(game, roomIdx);
  if (bb.radioTriggered) return;

  bb.radioTriggered = true;
  bb.alarmState = 'FULL';
  game.audio?.setCombatActive?.(true);
  game.audio?.playAlarmKlaxon?.();

  const lkpX = bb.hasLkp ? bb.lkpX : game.player.x;
  const lkpZ = bb.hasLkp ? bb.lkpZ : game.player.z;

  for (const e of game.enemies) {
    if (!e.alive || e.roomIndex !== roomIdx) continue;
    if (e.aiState < 2) {
      e.aiState = 2;
      e.aggro = 1.0;
      e.suspicion = 1.0;
      e.alertDelay = 0.18 + (game.combatRng?.() || 0.2) * 0.22;
      e.alertShowTimer = 0.85;
      e.lastSeenX = lkpX;
      e.lastSeenZ = lkpZ;
      e.hasLastSeen = true;
    }
  }

  if (room && !room.reinforcementsTriggered && room._heldReinforcements?.length > 0) {
    room.reinforcementsTriggered = true;
    game.audio?.playParachuteWind?.();
    game.showRadioToast('警报拉响 · 空降增援抵达', 2.2);
    for (const rSpec of room._heldReinforcements) {
      game.spawnParachuteDrop(rSpec.type, rSpec.worldX, rSpec.worldZ, room.index);
    }
    room._heldReinforcements = [];
  } else {
    game.showRadioToast('全房警报拉响!', 1.8);
  }
}

export function applyCommandosTacticalAI(GameClass) {
  extendTacticalAiAudio();
  const proto = GameClass.prototype;
  if (proto._commandosAiPatched) return;
  proto._commandosAiPatched = true;

  const origClearWorld = proto.clearWorld;
  const origLoadZone = proto.loadZone;
  const origSpawnEnemy = proto.spawnEnemy;
  const origRebuildLive = proto.rebuildLiveVisualsAfterAssets;
  const origEnterRoom = proto.enterRoom;
  const origTryFirePlayer = proto.tryFirePlayer;
  const origTriggerMelee = proto.triggerMelee;
  const origExplodeAt = proto.explodeAt;
  const origDamageEnemy = proto.damageEnemy;
  const origFireEnemyWeapon = proto.fireEnemyWeapon;
  const origKillEnemy = proto.killEnemy;
  const origUpdateProjectiles = proto.updateProjectiles;
  const origSyncVisuals = proto.syncVisuals;
  const origDrawCrosshair = proto.drawCrosshair;
  const origBindInputs = proto.bindInputs;
  const origExposeAgentHook = proto.exposeAgentHook;

  // 1. 切区与重开时彻底释放视野锥、声波环、尸体标记与黑板
  proto.clearWorld = function clearWorld(...args) {
    for (const e of this.enemies || []) {
      if (e.visionCone?.group && this.dynamicGroup) {
        this.dynamicGroup.remove(e.visionCone.group);
      }
      e.visionCone = null;
    }
    cleanupStealthVisuals(this);
    cleanupSquadBoards(this);
    return origClearWorld.apply(this, args);
  };

  // 2. 出生敌兵附带双层 3D 视野锥与战术状态字段
  proto.spawnEnemy = function spawnEnemy(...args) {
    const enemy = origSpawnEnemy.apply(this, args);
    if (enemy) {
      initEnemyTacticalFields(this, enemy);
      if (isUnvisitedCombatRoom(this, enemy.roomIndex) && enemy.vis?.root) {
        enemy.vis.root.visible = false;
      }
    }
    return enemy;
  };

  // 3. 战区加载完毕后：指派每间普通战斗房的「通讯兵」并调整初始巡逻朝向
  proto.loadZone = function loadZone(...args) {
    const res = origLoadZone.apply(this, args);
    if (!this.layout) return res;

    for (const room of this.layout.rooms) {
      if (!room.isCombatRoom || room.isBossRoom) continue;
      const roomEnemies = this.enemies.filter(e => e.alive && e.roomIndex === room.index && !e.cfg.isBoss);
      if (roomEnemies.length === 0) continue;

      for (const e of roomEnemies) {
        if (e.waypoints && e.waypoints.length >= 2) {
          const wp = e.waypoints[1];
          e.yaw = Math.atan2(wp.x - e.x, wp.z - e.z);
        } else {
          const angleChoices = [Math.PI, Math.PI * 0.5, -Math.PI * 0.5, Math.PI * 0.78, -Math.PI * 0.78];
          e.yaw = angleChoices[Math.floor((this.combatRng?.() || 0) * angleChoices.length)];
        }
        e.baseScanYaw = e.yaw;
      }

      const officerPool = roomEnemies
        .filter(e => !e.cfg.kamikaze && e.type !== 'heavy')
        .sort((a, b) => a.z - b.z);
      const officer = officerPool[0] || null;
      if (officer) {
        officer.isRadioOfficer = true;
        attachRadioOfficerPack(officer);
        if (room.reinforcements?.length > 0) {
          room._heldReinforcements = [...room.reinforcements];
          room.reinforcements = [];
        }
      }
    }
    return res;
  };

  // 4. 异步 GLB 实模热替换后重新挂载通讯兵电台背包
  proto.rebuildLiveVisualsAfterAssets = function rebuildLiveVisualsAfterAssets(...args) {
    const res = origRebuildLive.apply(this, args);
    for (const e of this.enemies || []) {
      if (e.alive && e.isRadioOfficer) {
        e._radioPackAttached = false;
        attachRadioOfficerPack(e);
      }
      if (e.alive && e.vis?.root && isUnvisitedCombatRoom(this, e.roomIndex)) {
        e.vis.root.visible = false;
      }
    }
    return res;
  };

  // 5. 进房改造：普通战斗房不再全员瞬间透视唤醒！玩家踏入后立即看到巡逻双层视野锥
  proto.enterRoom = function enterRoom(roomIdx) {
    if (!this.layout || roomIdx < 0 || roomIdx >= this.layout.rooms.length) return;
    const room = this.layout.rooms[roomIdx];
    if (room.isBossRoom || room.isEventRoom || room.state !== 'UNVISITED') {
      const res = origEnterRoom.call(this, roomIdx);
      if (room.state !== 'UNVISITED') {
        for (const e of this.enemies || []) {
          if (e.alive && e.roomIndex === roomIdx && e.vis?.root) e.vis.root.visible = true;
        }
      }
      return res;
    }

    // 根治黄色激光闸门卡人：玩家完整跨出闸门北缘碰撞区 (TILE_SIZE*0.5 + radius + 0.08 = 1.485m) 前绝不落闸也不泄露房内敌情
    const p = this.player;
    const pr = p?.radius || 0.48;
    if (room.gateIn && p) {
      const clearZ = room.gateIn.worldZ - (TILE_SIZE * 0.5 + pr + 0.08);
      if (p.z >= clearZ) {
        return;
      }
    }

    this.activeRoomIndex = roomIdx;
    room.explored = true;
    if (roomIdx > 0 && !this.onboardDismissed) {
      this.onboardDismissed = true;
      document.getElementById('onboard-hint')?.classList.add('hidden');
    }

    const aliveInRoom = this.enemies.filter(e => e.alive && e.roomIndex === roomIdx);
    if (aliveInRoom.length === 0) {
      room.state = 'CLEARED';
      return;
    }

    if (room.gateIn && p) {
      const safeNorthZ = room.gateIn.worldZ - (TILE_SIZE * 0.5 + pr + 0.28);
      if (p.z > safeNorthZ) p.z = safeNorthZ;
    }

    room.state = 'LOCKED';
    if (room.gateIn) room.gateIn.locked = true;
    if (room.gateOut) room.gateOut.locked = true;
    this.syncGateVisuals();

    const bb = getRoomBlackboard(this, roomIdx);
    bb.alarmState = 'STEALTH';
    this.audio?.setCombatActive?.(false);

    for (const e of aliveInRoom) {
      if (e.vis?.root) e.vis.root.visible = true;
      e.aiState = 0;
      e.aggro = 0;
      e.suspicion = 0;
      e.alertDelay = 0;
      updateVisionConeVisual(this, e, Boolean(this._alwaysShowVisionCones));
    }

    if (!this._stealthHintShown) {
      this._stealthHintShown = true;
      this.showRadioToast('避开绿锥潜行暗杀 · 优先切断通讯兵', 2.8);
    }
    this.updateHUD();
    this.drawMinimap();
  };

  // 6. 分级声纹系统：全 16 款武器/近战/爆炸产生精确半径的 3D 扩散声波环与渐进警戒
  proto.alertEnemiesByNoise = function alertEnemiesByNoise(ox, oz, rawRange) {
    const slotId = this._noiseSourceWeaponId || null;
    const radius = slotId && WEAPON_NOISE_RADIUS[slotId]
      ? WEAPON_NOISE_RADIUS[slotId]
      : clamp(rawRange || 14, 4, 24);
    const kind = radius <= 8.5 ? 'quiet' : radius >= 15.0 ? 'loud' : 'medium';

    spawnNoiseRipple(this, ox, oz, radius, kind);

    for (const e of this.enemies) {
      if (!e.alive || e.cfg.isBoss) continue;
      const room = this.layout?.rooms?.[e.roomIndex];
      if (!room || room.state === 'UNVISITED' || room.state === 'CLEARED') continue;

      const d = Math.hypot(e.x - ox, e.z - oz);
      if (d > radius) continue;

      if (d <= radius * 0.58 && radius >= 9.0) {
        alertEnemyToCombat(this, e, ox, oz, '枪声!', 6.5);
      } else if (e.aiState < 2) {
        e.aiState = 1;
        e.suspicion = Math.max(e.suspicion || 0, 0.76);
        e.suspicionGrace = 2.4;
        e.investigateX = ox;
        e.investigateZ = oz;
        e.investigateTimer = 4.5;
        e.baseScanYaw = Math.atan2(ox - e.x, oz - e.z);
        this.audio?.playSuspicionChime?.();
        pushTacticalBark(this, e, '有动静?', 'suspect');
      } else {
        const bb = getRoomBlackboard(this, e.roomIndex);
        if (!bb.squadHasLOS) bb.updateLkp(ox, oz, false);
      }
    }
  };

  proto.alertRoom = function alertRoom(roomIdx) {
    if (isUnvisitedCombatRoom(this, roomIdx)) return;
    const room = this.layout?.rooms?.[roomIdx];
    if (!room || room.state === 'CLEARED') return;
    const first = this.enemies.find(e => e.alive && e.roomIndex === roomIdx);
    if (first) alertEnemyToCombat(this, first, this.player.x, this.player.z, '遇袭!', 9.0);
  };

  proto.tryFirePlayer = function tryFirePlayer(...args) {
    const slot = this.currentSlotObj?.();
    this._noiseSourceWeaponId = slot?.id || null;
    try {
      return origTryFirePlayer.apply(this, args);
    } finally {
      this._noiseSourceWeaponId = null;
    }
  };

  proto.triggerMelee = function triggerMelee(...args) {
    const prevCd = this.player?.meleeCooldown || 0;
    const res = origTriggerMelee.apply(this, args);
    for (const e of this.enemies || []) {
      if (e.alive && isUnvisitedCombatRoom(this, e.roomIndex)) {
        e.burnTimer = 0;
        e.stunTimer = 0;
        e.slowTimer = 0;
      }
    }
    if (this.player && this.player.meleeCooldown > prevCd) {
      this._noiseSourceWeaponId = 'MELEE';
      this.alertEnemiesByNoise(this.player.x, this.player.z, WEAPON_NOISE_RADIUS.MELEE);
      this._noiseSourceWeaponId = null;
    }
    return res;
  };

  proto.explodeAt = function explodeAt(x, z, radius, damage, fromPlayer, spawnsFire, appliesStun, fromBarrel) {
    const res = origExplodeAt.call(this, x, z, radius, damage, fromPlayer, spawnsFire, appliesStun, fromBarrel);
    for (const e of this.enemies || []) {
      if (e.alive && isUnvisitedCombatRoom(this, e.roomIndex)) {
        e.burnTimer = 0;
        e.stunTimer = 0;
        e.slowTimer = 0;
      }
    }
    this._noiseSourceWeaponId = fromBarrel ? 'BARREL' : 'GRENADE';
    this.alertEnemiesByNoise(x, z, fromBarrel ? WEAPON_NOISE_RADIUS.BARREL : WEAPON_NOISE_RADIUS.GRENADE);
    this._noiseSourceWeaponId = null;
    return res;
  };

  // 7. 潜行暗杀 2× 暴击奖励 + 通讯兵受击打断/警报传导
  proto.damageEnemy = function damageEnemy(e, rawDamage, isCrit, isMelee, dirX, dirZ, bypassShield = false) {
    if (!e || !e.alive) return;
    if (isUnvisitedCombatRoom(this, e.roomIndex)) return;

    let dmg = rawDamage;
    let crit = isCrit;
    let bypass = bypassShield;
    const wasUnaware = !e.cfg.isBoss && e.aiState <= 1;

    if (wasUnaware) {
      const slotId = this.currentSlotObj?.()?.id;
      const quietWeapon = isMelee || (slotId && QUIET_AMBUSH_WEAPONS.has(slotId));
      const eFwdX = Math.sin(e.yaw), eFwdZ = Math.cos(e.yaw);
      const fromBehind = (dirX * eFwdX + dirZ * eFwdZ) > 0.25;
      if (quietWeapon || fromBehind) {
        dmg = Math.round(rawDamage * 2.0);
        crit = true;
        bypass = true;
        this.audio?.playStealthAmbush?.();
        this.spawnDamageNumber(e.x, 2.35, e.z, '暗杀暴击!', 'crit');
      }
    }

    if (e.isRadioOfficer && e.radioCallTimer > 0 && isMelee) {
      e.radioCallTimer = Math.min(e.radioCallDuration, e.radioCallTimer + 0.65);
    }

    const res = origDamageEnemy.call(this, e, dmg, crit, isMelee, dirX, dirZ, bypass);

    if (e.alive && !e.cfg.isBoss) {
      e.suppression = clamp((e.suppression || 0) + 0.34, 0, 1);
      alertEnemyToCombat(this, e, this.player.x, this.player.z, wasUnaware ? '有埋伏!' : null, 7.6);
    }
    return res;
  };

  // 7b. 硬门禁：玩家处于 0 号准备区或敌兵所在战房尚未跨门落锁时，严禁开火攻击玩家
  if (origFireEnemyWeapon) {
    proto.fireEnemyWeapon = function fireEnemyWeapon(e, dx, dz) {
      if (!e || !e.alive) return;
      if (this.activeRoomIndex === 0 || isUnvisitedCombatRoom(this, e.roomIndex)) return;
      const r = this.layout?.rooms?.[e.roomIndex];
      if (r && (r.isCombatRoom || r.isBossRoom) && r.state !== 'LOCKED') return;
      return origFireEnemyWeapon.call(this, e, dx, dz);
    };
  }

  // 8. 击杀钩子：清理视野锥、切断通讯兵增援、潜行击杀留下尸体线索
  proto.killEnemy = function killEnemy(e, isCrit = false) {
    if (!e || !e.alive) return;

    if (e.visionCone?.group && this.dynamicGroup) {
      e.visionCone.group.visible = false;
      this.dynamicGroup.remove(e.visionCone.group);
      e.visionCone = null;
    }

    const bb = getRoomBlackboard(this, e.roomIndex);
    const room = this.layout?.rooms?.[e.roomIndex];

    if (e.isRadioOfficer && !bb.radioTriggered && !bb.radioCut) {
      bb.radioCut = true;
      e.radioCallTimer = 0;
      if (room) room._heldReinforcements = [];
      this.audio?.playRadioCut?.();
      this.spawnDamageNumber(e.x, 2.45, e.z, '通讯切断!', 'armor');
      this.showRadioToast('通讯已切断 · 阻止敌军增援', 2.4);
    }

    if (!e.cfg.isBoss && bb.alarmState !== 'FULL') {
      registerStealthCorpse(this, e);
    }

    return origKillEnemy.call(this, e, isCrit);
  };

  // 9. 弹幕压制检测：玩家火力掠过敌兵 1.65m 内累计压制值，触发缩头躲避
  proto.updateProjectiles = function updateProjectiles(dt) {
    const protectedBarrelHp = [];
    if (this.phase === 'playing' && this.projectiles?.length > 0) {
      for (const proj of this.projectiles) {
        if (proj.owner !== 'player' || !proj.hitIds) continue;
        for (const e of this.enemies || []) {
          if (e.alive && isUnvisitedCombatRoom(this, e.roomIndex)) {
            proj.hitIds.add(e.id);
          }
        }
      }
      for (const b of this.barrels || []) {
        if (b.alive && isUnvisitedCombatRoom(this, b.roomIndex)) {
          protectedBarrelHp.push([b, b.hp]);
        }
      }
      for (const proj of this.projectiles) {
        if (proj.owner !== 'player') continue;
        for (const e of this.enemies) {
          if (!e.alive || e.cfg.isBoss || e.type === 'heavy' || e.cfg.kamikaze || e.aiState < 2) continue;
          if (e.roomIndex !== this.activeRoomIndex) continue;
          const d = Math.hypot(proj.x - e.x, proj.z - e.z);
          if (d < 1.65) {
            if (!proj._suppressedSet) proj._suppressedSet = new Set();
            if (!proj._suppressedSet.has(e.id)) {
              proj._suppressedSet.add(e.id);
              e.suppression = clamp((e.suppression || 0) + 0.28, 0, 1);
              if (e.suppression >= 0.68 && (e.suppressCd || 0) <= 0 && (e.suppressDuckTimer || 0) <= 0) {
                e.suppressDuckTimer = 0.68;
                e.suppressCd = 3.2;
                e.windupTimer = 0;
                pushTacticalBark(this, e, '火力太猛!', 'evade');
              }
            }
          }
        }
      }
    }
    const out = origUpdateProjectiles.call(this, dt);
    for (const [b, hp] of protectedBarrelHp) {
      if (b.alive) b.hp = hp;
    }
    return out;
  };

  // 10. 全面增强的敌兵 AI 主循环（双阶段：战前视野锥潜行/调查 + 战中 LKP 真实搜角、压制包抄、躲雷换弹）
  proto.updateEnemies = function updateEnemies(dt) {
    updateNoiseRipples(this, dt);
    updateStealthCorpses(this, dt);
    updateTacticalBarks(this, dt);

    const diff = DIFFICULTIES[this.difficultyId];
    const maxFireSlots = this.difficultyId === 'hard' ? 3 : 2;
    const isBlockedFn = (tx, ty) => this.isBlockedTile(tx, ty);
    const hasLOSFn = (x0, z0, x1, z1) => this.hasLineOfSight(x0, z0, x1, z1);

    if (this.activeRoomIndex >= 0) {
      stepRoomSquadDirector(this, this.activeRoomIndex, dt);
    }

    for (let idx = 0; idx < this.enemies.length; idx++) {
      const e = this.enemies[idx];
      if (!e.alive) continue;

      const curERoom = this.layout?.rooms?.[e.roomIndex];
      const roomSealedBeforeEntry =
        isUnvisitedCombatRoom(this, e.roomIndex) ||
        Boolean(curERoom && (curERoom.isCombatRoom || curERoom.isBossRoom) && (this.activeRoomIndex === 0 || curERoom.state !== 'LOCKED'));

      if (roomSealedBeforeEntry) {
        e.vx = 0;
        e.vz = 0;
        e.aiState = 0;
        e.aggro = 0;
        e.suspicion = 0;
        e.windupTimer = 0;
        e.burstLeft = 0;
        e.burnTimer = 0;
        e.stunTimer = 0;
        e.slowTimer = 0;
        e.hitFlash = 0;
        if (e.vis?.root && isUnvisitedCombatRoom(this, e.roomIndex)) e.vis.root.visible = false;
        if (e.visionCone?.group) e.visionCone.group.visible = false;
        continue;
      }

      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.alertShowTimer = Math.max(0, (e.alertShowTimer || 0) - dt);
      e.suppression = Math.max(0, (e.suppression || 0) - dt * 0.42);
      e.suppressCd = Math.max(0, (e.suppressCd || 0) - dt);
      if ((e.suppressDuckTimer || 0) > 0) e.suppressDuckTimer -= dt;

      if (e.burnTimer > 0) {
        e.burnTimer -= dt;
        e.burnTick -= dt;
        if (e.burnTick <= 0) {
          e.burnTick = 0.5;
          this.damageEnemy(e, 14, false, false, 0, 0, true);
          if (!e.alive) continue;
        }
      }

      if (e.stunTimer > 0) {
        e.stunTimer -= dt;
        e.vx = 0; e.vz = 0;
        if ((this.tick + idx) % 2 === 0) updateVisionConeVisual(this, e, Boolean(this._alwaysShowVisionCones));
        continue;
      }

      const slowMult = e.slowTimer > 0 ? 0.7 : 1.0;
      if (e.slowTimer > 0) e.slowTimer -= dt;

      const dx = this.player.x - e.x;
      const dz = this.player.z - e.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const eRoom = this.layout?.rooms?.[e.roomIndex];

      if (e.cfg.isBoss) {
        if (e.aiState >= 2) this.updateBossAI(e, dt, dx, dz, dist, diff, slowMult, isBlockedFn);
        continue;
      }

      const inActiveRoom = e.roomIndex === this.activeRoomIndex;
      const bb = getRoomBlackboard(this, e.roomIndex);

      if (e.isRadioOfficer && e.radioCallTimer > 0) {
        e.radioCallTimer -= dt;
        e.vx = 0; e.vz = 0;
        e.yaw = turnToward(e.yaw, Math.atan2(dx, dz), dt * 4.0);
        if (e.radioCallTimer <= 0) {
          completeFullRoomAlarm(this, e);
        }
        if ((this.tick + idx) % 2 === 0) updateVisionConeVisual(this, e, Boolean(this._alwaysShowVisionCones));
        continue;
      }

      // === 阶段 A：巡逻 (aiState=0) 与 起疑/调查 (aiState=1) ===
      if (e.aiState <= 1) {
        e._canSeePlayer = false;

        if (inActiveRoom && eRoom?.state !== 'UNVISITED') {
          const sight = evaluateConeSight(this, e, this.player);
          const concealed = isPlayerStealthConcealed(this.player);

          if (sight.visible) {
            e.suspicionGrace = 2.2;
            const rate = sight.tier === 'inner'
              ? (concealed ? 1.85 : 3.25)
              : sight.tier === 'back_bump'
                ? 2.4
                : 0.96;
            const prevSusp = e.suspicion || 0;
            e.suspicion = clamp(prevSusp + dt * rate, 0, 1);
            e.investigateX = this.player.x;
            e.investigateZ = this.player.z;

            if (prevSusp < 0.32 && e.suspicion >= 0.32) {
              e.aiState = 1;
              e.baseScanYaw = Math.atan2(dx, dz);
              this.audio?.playSuspicionChime?.();
              pushTacticalBark(this, e, '谁在那?', 'suspect');
            }
            if (prevSusp < 0.72 && e.suspicion >= 0.72) {
              e.investigateTimer = 4.2;
              pushTacticalBark(this, e, '过去看看', 'suspect');
            }
            if (e.suspicion >= 1.0) {
              alertEnemyToCombat(this, e, this.player.x, this.player.z, '发现敌军!', 7.6);
              if ((this.tick + idx) % 2 === 0) updateVisionConeVisual(this, e, Boolean(this._alwaysShowVisionCones));
              continue;
            }
          } else {
            if ((e.suspicionGrace || 0) > 0) {
              e.suspicionGrace -= dt;
            } else if ((e.suspicion || 0) > 0) {
              e.suspicion = Math.max(0, e.suspicion - dt * 0.28);
            }
          }

          const foundCorpse = scanForCorpsesInCone(this, e);
          if (foundCorpse) {
            e.aiState = 1;
            e.suspicion = Math.max(e.suspicion || 0, 0.85);
            e.suspicionGrace = 3.2;
            e.investigateX = foundCorpse.x;
            e.investigateZ = foundCorpse.z;
            e.investigateTimer = 5.0;
            this.audio?.playSuspicionChime?.();
            pushTacticalBark(this, e, '发现尸体!', 'radio', true);
            const officer = this.enemies.find(o => o.alive && o.roomIndex === e.roomIndex && o.isRadioOfficer);
            if (officer && Math.hypot(officer.x - e.x, officer.z - e.z) <= 11.0) {
              triggerRadioOfficerCall(this, e.roomIndex, foundCorpse.x, foundCorpse.z);
            }
          }
        }

        if (e.aiState === 0) {
          const wp = e.waypoints[e.wpIndex % e.waypoints.length];
          const wdx = wp.x - e.x, wdz = wp.z - e.z, wd = Math.hypot(wdx, wdz);
          if (wd > 0.45 && e.waypoints.length > 1) {
            const spd = e.cfg.speed * 0.44 * diff.enemyMoveSpeedMult * slowMult;
            e.vx = (wdx / wd) * spd; e.vz = (wdz / wd) * spd;
            const m = this.resolveCircleMove(e.x, e.z, e.vx * dt, e.vz * dt, e.cfg.radius);
            e.x = m.x; e.z = m.z;
            const moveYaw = Math.atan2(wdx, wdz);
            e.yaw = turnToward(e.yaw, moveYaw, dt * 4.5);
            e.baseScanYaw = e.yaw;
            e.walkCycle += dt * 5.2;
          } else {
            e.vx = 0; e.vz = 0;
            e.scanPhase += dt * 1.15;
            const targetScanYaw = e.baseScanYaw + Math.sin(e.scanPhase) * 0.72;
            e.yaw = turnToward(e.yaw, targetScanYaw, dt * 2.4);
            if (e.waypoints.length > 1) {
              e.wpWait -= dt;
              if (e.wpWait <= 0) {
                e.wpIndex = (e.wpIndex + 1) % e.waypoints.length;
                e.wpWait = 2.4;
              }
            }
          }
        } else {
          const idxX = e.investigateX - e.x;
          const idxZ = e.investigateZ - e.z;
          const idist = Math.hypot(idxX, idxZ);

          if (e.investigateTimer > 0 && idist > 1.35) {
            e.investigateTimer -= dt;
            e.repathTimer -= dt;
            if (e.repathTimer <= 0) {
              e.repathTimer = 0.55;
              e.path = findGridPath(
                this.layout,
                this.worldToTileX(e.x), this.worldToTileY(e.z),
                this.worldToTileX(e.investigateX), this.worldToTileY(e.investigateZ),
                isBlockedFn, 200
              );
            }
            let stepX = e.investigateX, stepZ = e.investigateZ;
            if (e.path?.length > 0) {
              const wp = e.path[0];
              if (Math.hypot(wp.x - e.x, wp.z - e.z) < 0.65) e.path.shift();
              if (e.path.length > 0) { stepX = e.path[0].x; stepZ = e.path[0].z; }
            }
            const sdx = stepX - e.x, sdz = stepZ - e.z, sd = Math.hypot(sdx, sdz) || 0.01;
            const spd = e.cfg.speed * 0.62 * diff.enemyMoveSpeedMult * slowMult;
            e.vx = (sdx / sd) * spd; e.vz = (sdz / sd) * spd;
            const m = this.resolveCircleMove(e.x, e.z, e.vx * dt, e.vz * dt, e.cfg.radius);
            e.x = m.x; e.z = m.z;
            e.yaw = turnToward(e.yaw, Math.atan2(e.vx, e.vz), dt * 5.2);
            e.walkCycle += dt * 6.2;
          } else {
            e.vx = 0; e.vz = 0;
            e.scanPhase += dt * 1.9;
            e.yaw = turnToward(e.yaw, e.baseScanYaw + Math.sin(e.scanPhase) * 0.95, dt * 3.5);
            if ((e.suspicion || 0) <= 0.05) {
              e.aiState = 0;
              pushTacticalBark(this, e, '看花眼了…', 'suspect');
            }
          }
        }

        if ((this.tick + idx) % 2 === 0) updateVisionConeVisual(this, e, Boolean(this._alwaysShowVisionCones));
        continue;
      }

      // === 阶段 B：交火 (aiState=3) 与 LKP 搜索 (aiState=2) ===
      if (e.alertDelay > 0) {
        e.alertDelay -= dt;
        e.vx = 0; e.vz = 0;
        e.yaw = turnToward(e.yaw, Math.atan2(dx, dz), dt * 6.5);
        if ((this.tick + idx) % 2 === 0) updateVisionConeVisual(this, e, Boolean(this._alwaysShowVisionCones));
        continue;
      }

      const angToP = Math.atan2(dx, dz);
      const relAngCombat = Math.abs(normalizeAngle(angToP - e.yaw));
      const inCombatArc = relAngCombat <= 2.18 || dist <= 5.8;
      const canSee =
        inCombatArc &&
        dist <= e.cfg.sightRange &&
        hasLOSFn(e.x, e.z, this.player.x, this.player.z);

      e._canSeePlayer = canSee;
      if (canSee) {
        e.aiState = 3;
        e.lastSeenX = this.player.x;
        e.lastSeenZ = this.player.z;
        e.hasLastSeen = true;
        e.aggro = 1.0;
        bb.updateLkp(this.player.x, this.player.z, true);
      } else if (e.aiState === 3) {
        e.aiState = 2;
      }

      if (e.cfg.kamikaze) {
        const tgtX = canSee ? this.player.x : (bb.hasLkp ? bb.lkpX : e.lastSeenX);
        const tgtZ = canSee ? this.player.z : (bb.hasLkp ? bb.lkpZ : e.lastSeenZ);
        const tdx = tgtX - e.x, tdz = tgtZ - e.z, tdist = Math.hypot(tdx, tdz) || 0.01;
        e.yaw = turnToward(e.yaw, Math.atan2(tdx, tdz), dt * 9.0);
        if (e.armingTimer > 0) {
          e.armingTimer -= dt;
          const creep = e.cfg.speed * 0.35 * diff.enemyMoveSpeedMult * slowMult;
          const m = this.resolveCircleMove(e.x, e.z, (dx / dist) * creep * dt, (dz / dist) * creep * dt, e.cfg.radius);
          e.x = m.x; e.z = m.z;
          if (e.armingTimer <= 0) {
            e.alive = false;
            if (e.visionCone?.group) this.dynamicGroup.remove(e.visionCone.group);
            this.dynamicGroup.remove(e.vis.root);
            this.explodeAt(e.x, e.z, e.cfg.explosionRadius, e.cfg.damage, false, false, false, false);
            this.checkRoomClear(e.roomIndex);
          }
          continue;
        }
        if (dist <= 2.35 && canSee) {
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
            this.worldToTileX(tgtX), this.worldToTileY(tgtZ),
            isBlockedFn, 220
          );
        }
        let dirX = tdx / tdist, dirZ = tdz / tdist;
        if (e.path?.length > 0) {
          const nxt = e.path[0];
          const ndx = nxt.x - e.x, ndz = nxt.z - e.z, nd = Math.hypot(ndx, ndz);
          if (nd < 0.65) e.path.shift();
          else { dirX = ndx / nd; dirZ = ndz / nd; }
        }
        const spd = e.cfg.speed * diff.enemyMoveSpeedMult * slowMult;
        e.vx = dirX * spd; e.vz = dirZ * spd;
        const m = this.resolveCircleMove(e.x, e.z, e.vx * dt, e.vz * dt, e.cfg.radius);
        e.x = m.x; e.z = m.z;
        e.walkCycle += dt * 10;
        if ((this.tick + idx) % 2 === 0) updateVisionConeVisual(this, e, Boolean(this._alwaysShowVisionCones));
        continue;
      }

      if (e.cfg.isLaserSniper) {
        this.updateSniperAI(e, dt, dx, dz, dist, canSee, diff, slowMult, isBlockedFn, hasLOSFn);
        if ((this.tick + idx) % 2 === 0) updateVisionConeVisual(this, e, Boolean(this._alwaysShowVisionCones));
        continue;
      }

      const hazard = computeHazardEvadeVector(this, e);
      if (hazard && (e.evadeTimer || 0) <= 0.05) {
        e.evadeTimer = 0.72;
        e.evadeDirX = hazard.x;
        e.evadeDirZ = hazard.z;
        e.windupTimer = 0;
        e.burstLeft = 0;
        this.fireSlots.release(e.id);
        pushTacticalBark(this, e, hazard.kind === 'grenade' ? '手雷散开!' : '避开火场!', 'evade', true);
      }
      if ((e.evadeTimer || 0) > 0) {
        e.evadeTimer -= dt;
        const evadeSpd = e.cfg.speed * 1.45 * diff.enemyMoveSpeedMult * slowMult;
        e.vx = e.evadeDirX * evadeSpd;
        e.vz = e.evadeDirZ * evadeSpd;
        const m = this.resolveCircleMove(e.x, e.z, e.vx * dt, e.vz * dt, e.cfg.radius);
        e.x = m.x; e.z = m.z;
        e.yaw = turnToward(e.yaw, Math.atan2(e.vx, e.vz), dt * 10.0);
        e.walkCycle += dt * 10.5;
        if ((this.tick + idx) % 2 === 0) updateVisionConeVisual(this, e, Boolean(this._alwaysShowVisionCones));
        continue;
      }

      const isReloading = (e.reloadTimer || 0) > 0;
      if (isReloading) {
        e.reloadTimer -= dt;
        if (e.reloadTimer <= 0) {
          e.magLeft = ENEMY_MAG_SIZES[e.type] || 6;
        }
      }

      const focusX = canSee ? this.player.x : (bb.hasLkp ? bb.lkpX : e.lastSeenX);
      const focusZ = canSee ? this.player.z : (bb.hasLkp ? bb.lkpZ : e.lastSeenZ);
      const squadRole = (isReloading || (e.suppressDuckTimer || 0) > 0)
        ? 'RELOAD_COVER'
        : (bb.roles.get(e.id) || 'SUPPRESS');

      e.tacticalTimer -= dt;
      if (e.tacticalTimer <= 0 || !e.tacticalTarget || e._lastTargetRole !== squadRole) {
        e.tacticalTimer = 0.85 + this.combatRng() * 0.4;
        e._lastTargetRole = squadRole;
        e.tacticalTarget = chooseSquadTacticalPosition({
          layout: this.layout,
          enemy: e,
          targetX: focusX,
          targetZ: focusZ,
          role: squadRole,
          bb,
          allies: this.enemies,
          hasLOSFn,
          isBlockedFn,
          rng: this.combatRng,
        });
      }

      const goalX = e.tacticalTarget ? e.tacticalTarget.x : focusX;
      const goalZ = e.tacticalTarget ? e.tacticalTarget.z : focusZ;

      e.repathTimer -= dt;
      if (e.repathTimer <= 0) {
        e.repathTimer = 0.44 + this.combatRng() * 0.2;
        e.path = findGridPath(
          this.layout,
          this.worldToTileX(e.x), this.worldToTileY(e.z),
          this.worldToTileX(goalX), this.worldToTileY(goalZ),
          isBlockedFn, 260
        );
      }

      const moveSpd = e.cfg.speed * (squadRole.startsWith('FLANK') ? 1.12 : 1.0) * diff.enemyMoveSpeedMult * slowMult;
      let vx = 0, vz = 0;
      const goalDist = Math.hypot(goalX - e.x, goalZ - e.z);
      if (e.windupTimer > 0) {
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
      } else if (canSee && !isReloading) {
        e.strafeTimer -= dt;
        if (e.strafeTimer <= 0) { e.strafeDir *= -1; e.strafeTimer = 1.1 + this.combatRng() * 1.1; }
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

      let desiredYaw = e.yaw;
      if (canSee || e.windupTimer > 0) {
        desiredYaw = Math.atan2(focusX - e.x, focusZ - e.z);
      } else if (moveMag > 0.42) {
        desiredYaw = Math.atan2(vx, vz);
      } else if (!canSee && bb.hasLkp) {
        e.scanPhase += dt * 2.1;
        const baseToLkp = Math.atan2(bb.lkpX - e.x, bb.lkpZ - e.z);
        desiredYaw = baseToLkp + Math.sin(e.scanPhase) * 1.15;
        if (bb.lkpAge > 3.5 && Math.hypot(bb.lkpX - e.x, bb.lkpZ - e.z) < 3.4) {
          pushTacticalBark(this, e, '人不见了?', 'suspect');
        }
      }
      e.yaw = turnToward(e.yaw, desiredYaw, dt * 8.0);

      if (isReloading || (e.suppressDuckTimer || 0) > 0) {
        if ((this.tick + idx) % 2 === 0) updateVisionConeVisual(this, e, Boolean(this._alwaysShowVisionCones));
        continue;
      }

      const lkpDx = focusX - e.x;
      const lkpDz = focusZ - e.z;
      const lkpDist = Math.hypot(lkpDx, lkpDz) || 0.01;
      const canSuppressLkp =
        !canSee &&
        squadRole === 'SUPPRESS' &&
        bb.hasLkp &&
        bb.lkpAge < 1.35 &&
        !e.cfg.throwsGrenade &&
        hasLOSFn(e.x, e.z, focusX, focusZ);

      if (e.windupTimer > 0) {
        e.windupTimer -= dt;
        if (e.windupTimer <= 0) {
          if (e.pendingAttackKind === 'grenade') {
            const gtx = canSee ? (this.player.x + this.player.vx * 0.28) : focusX;
            const gtz = canSee ? (this.player.z + this.player.vz * 0.28) : focusZ;
            this.spawnGrenade({
              owner: 'enemy',
              killerName: e.cfg.name,
              weaponName: e.cfg.weaponName,
              startX: e.x,
              startZ: e.z,
              targetX: gtx,
              targetZ: gtz,
              flightTime: 1.05,
              damage: e.cfg.damage,
              radius: 3.4,
              spawnsFire: Boolean(e.cfg.spawnsFire),
              appliesStun: false,
            });
            pushTacticalBark(this, e, '扔雷逼位!', 'flank');
            e.fireCd = e.cfg.burstCooldown * diff.enemyAttackCooldownMult;
            this.fireSlots.release(e.id);
          } else {
            e.burstLeft = e.cfg.burstCount || 1;
            this.fireEnemyWeapon(e, canSee ? dx : lkpDx, canSee ? dz : lkpDz);
            e.burstLeft--;
            e.magLeft = Math.max(0, (e.magLeft ?? 6) - 1);
            if (e.magLeft <= 0) {
              e.burstLeft = 0;
              e.reloadTimer = 1.45;
              this.fireSlots.release(e.id);
              pushTacticalBark(this, e, '换弹掩护!', 'reload');
            } else {
              e.fireCd = e.burstLeft > 0 ? (e.cfg.fireRate / diff.enemyFireRateMult) : (e.cfg.burstCooldown * diff.enemyAttackCooldownMult);
              if (e.burstLeft <= 0) this.fireSlots.release(e.id);
            }
          }
          e.pendingAttackKind = null;
        }
        if ((this.tick + idx) % 2 === 0) updateVisionConeVisual(this, e, Boolean(this._alwaysShowVisionCones));
        continue;
      }

      if (e.burstLeft > 0 && (canSee || canSuppressLkp)) {
        e.fireCd -= dt * diff.enemyFireRateMult * slowMult;
        if (e.fireCd <= 0) {
          this.fireEnemyWeapon(e, canSee ? dx : lkpDx, canSee ? dz : lkpDz);
          e.burstLeft--;
          e.magLeft = Math.max(0, (e.magLeft ?? 6) - 1);
          if (e.magLeft <= 0) {
            e.burstLeft = 0;
            e.reloadTimer = 1.45;
            this.fireSlots.release(e.id);
            pushTacticalBark(this, e, '换弹掩护!', 'reload');
          } else {
            e.fireCd = e.burstLeft > 0 ? (e.cfg.fireRate / diff.enemyFireRateMult) : (e.cfg.burstCooldown * diff.enemyAttackCooldownMult);
            if (e.burstLeft <= 0) this.fireSlots.release(e.id);
          }
        }
        if ((this.tick + idx) % 2 === 0) updateVisionConeVisual(this, e, Boolean(this._alwaysShowVisionCones));
        continue;
      }

      const canThrowOverCover =
        e.cfg.throwsGrenade &&
        ((canSee && dist >= 5.5 && dist <= 15.0) || (bb.hasLkp && bb.lkpStaySec >= 2.1 && lkpDist >= 5.5 && lkpDist <= 15.0));

      if (canSee || canSuppressLkp || canThrowOverCover) {
        e.fireCd -= dt * diff.enemyFireRateMult * slowMult;
        if (e.fireCd <= 0) {
          if (this.fireSlots.requestSlot(e.id, this.elapsedSec, maxFireSlots, 1.35)) {
            e.windupTimer = 0.35;
            e.pendingAttackKind = e.cfg.throwsGrenade ? 'grenade' : 'gun';
          } else {
            e.fireCd = 0.35;
          }
        }
      }

      if ((this.tick + idx) % 2 === 0) updateVisionConeVisual(this, e, Boolean(this._alwaysShowVisionCones));
    }
  };

  // 11. 视觉同步：通讯兵电台信标脉冲 & 敌兵受压制/掩体换弹蹲低姿态
  proto.syncVisuals = function syncVisuals(dt) {
    origSyncVisuals.call(this, dt);
    const now = performance.now() * 0.006;
    for (const e of this.enemies || []) {
      if (!e.alive) continue;
      const hiddenUnvisited = isUnvisitedCombatRoom(this, e.roomIndex);
      if (e.vis?.root) e.vis.root.visible = !hiddenUnvisited;
      if (hiddenUnvisited) {
        if (e.visionCone?.group) e.visionCone.group.visible = false;
        continue;
      }
      if (e.cfg.isBoss) continue;
      if (e.isRadioOfficer && e._radioLedMat && e._radioWaveRing && e._radioWaveMat) {
        if (e.radioCallTimer > 0) {
          const pulse = (now * 2.4) % 1;
          e._radioWaveRing.scale.setScalar(1.0 + pulse * 2.8);
          e._radioWaveMat.opacity = (1 - pulse) * 0.85;
          e._radioLedMat.color.setRGB(3.2, 0.75 + Math.sin(now * 6) * 0.4, 0.15);
        } else {
          e._radioWaveMat.opacity = 0;
          const idleGlow = 1.6 + Math.sin(now * 1.6) * 0.5;
          e._radioLedMat.color.setRGB(idleGlow * 1.2, idleGlow * 0.65, 0.12);
        }
      }
      if (e.vis?.body) {
        const duck = ((e.suppressDuckTimer || 0) > 0 || (e.reloadTimer || 0) > 0) ? 0.84 : 1.0;
        e.vis.body.scale.y += (duck - e.vis.body.scale.y) * Math.min(1, dt * 12);
      }
    }
  };

  // 12. 在 2D 准星画布叠加战术气泡、通讯倒计时、起疑 `?`、换弹条与 LKP 标
  proto.drawCrosshair = function drawCrosshair() {
    origDrawCrosshair.call(this);
    drawTacticalOverlays(this);
  };

  // 13. 绑定 V 键切换视野锥常驻/智能显示，并同步暂停键位图提示
  proto.bindInputs = function bindInputs() {
    origBindInputs.call(this);
    patchVisionKeyLegend();
    window.addEventListener('keydown', e => {
      if (this.phase !== 'playing' || e.repeat) return;
      if (e.key.toLowerCase() === 'v') {
        this._alwaysShowVisionCones = !this._alwaysShowVisionCones;
        this.showRadioToast(this._alwaysShowVisionCones ? '视野锥：常驻显示' : '视野锥：潜行智能显示', 1.6);
        for (const en of this.enemies || []) {
          if (en.alive && !en.cfg.isBoss) updateVisionConeVisual(this, en, Boolean(this._alwaysShowVisionCones));
        }
      }
    });
  };

  // 14. 扩展状态与自测套件（新增 4 项战术 AI 与未进房隔离专项自测）
  proto.exposeAgentHook = function exposeAgentHook() {
    origExposeAgentHook.call(this);
    const hook = window.__omGame;
    if (!hook) return;

    const origGetState = hook.getState;
    hook.getState = () => {
      const st = origGetState();
      const bb = this._squadBoards?.get?.(this.activeRoomIndex);
      const roomEnemies = (this.enemies || []).filter(e => e.alive && e.roomIndex === this.activeRoomIndex);
      return {
        ...st,
        roomAlarmState: bb?.alarmState || 'STEALTH',
        visionConesActive: roomEnemies.filter(e => e.visionCone?.group?.visible).length,
        radioOfficerAlive: roomEnemies.some(e => e.isRadioOfficer),
        radioCalling: roomEnemies.some(e => e.isRadioOfficer && e.radioCallTimer > 0),
        squadLkpActive: Boolean(bb?.lkpMarker?.group?.visible),
      };
    };

    const origRunSelfTests = hook.runSelfTests;
    if (origRunSelfTests) {
      hook.runSelfTests = () => {
        const base = origRunSelfTests();
        const fakeEnemy = { type: 'sailor', x: 0, z: 0, yaw: 0 };
        const standSight = evaluateConeSight({ hasLineOfSight: () => true }, fakeEnemy, { x: 0, z: 9.0, action: 'FREE', vx: 0, vz: 0 });
        const crouchSight = evaluateConeSight({ hasLineOfSight: () => true }, fakeEnemy, { x: 0, z: 9.0, action: 'COVER_HUG', vx: 0, vz: 0 });
        const innerSight = evaluateConeSight({ hasLineOfSight: () => true }, fakeEnemy, { x: 0, z: 4.0, action: 'COVER_HUG', vx: 0, vz: 0 });
        const visionConeDualTierOk = standSight.visible === true && crouchSight.visible === false && innerSight.visible === true;

        const bb = getRoomBlackboard(this, 0);
        bb.updateLkp(3.5, 4.5, false);
        const lkpOk = bb.hasLkp === true && bb.lkpX === 3.5 && bb.lkpZ === 4.5;

        const combatRoom = this.layout?.rooms?.find(r => r.isCombatRoom && !r.isBossRoom);
        const radioOk = !combatRoom || this.enemies.some(e => e.roomIndex === combatRoom.index && e.isRadioOfficer);

        // 专项回归自测：未进入战斗房前，房内敌兵站位远离入口走廊且处于未进房保护态，门外射击零伤害/零隐蔽泄漏
        let unvisitedProtectedOk = true;
        for (const r of this.layout?.rooms || []) {
          if (!r.isCombatRoom || r.isBossRoom || !r.gateIn) continue;
          for (const es of r.enemies || []) {
            if (Math.hypot(es.tx - r.gateIn.tx, es.ty - r.gateIn.ty) < 3.6) {
              unvisitedProtectedOk = false;
            }
          }
        }
        const unvisitedEnemy = (this.enemies || []).find(e => e.alive && isUnvisitedCombatRoom(this, e.roomIndex));
        if (unvisitedEnemy) {
          const prevHp = unvisitedEnemy.hp;
          const prevState = unvisitedEnemy.aiState;
          const prevProjLen = this.projectiles?.length || 0;
          this.damageEnemy(unvisitedEnemy, 999, true, false, 0, -1, true);
          this.fireEnemyWeapon?.(unvisitedEnemy, 0, 1);
          if (unvisitedEnemy.hp !== prevHp || !unvisitedEnemy.alive || unvisitedEnemy.aiState !== prevState) {
            unvisitedProtectedOk = false;
          }
          if ((this.projectiles?.length || 0) !== prevProjLen) {
            unvisitedProtectedOk = false;
          }
          if (unvisitedEnemy.vis?.root && unvisitedEnemy.vis.root.visible !== false) {
            unvisitedProtectedOk = false;
          }
        }

        return {
          ...base,
          vision_cone_dual_tier: visionConeDualTierOk,
          lkp_non_cheating_blackboard: lkpOk,
          radio_officer_assigned: radioOk,
          unvisited_room_enemies_protected: unvisitedProtectedOk,
        };
      };
    }
  };
}
