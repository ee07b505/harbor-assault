// 海港突击 · HARBOR ASSAULT — 3D 战术动作模组适配层（与 core game.js / uiAdapter.js 零侵入解耦）
// 包含：
// 1. 修复第一关及全战区激光闸门提前在玩家面前落锁导致的卡关软锁；
// 2. 地面发光通道引导箭标 + 出生房轻量键位指引（进入交火后自动淡出）；
// 3. 拦截基础骨骼动画步速，消除滑铲/撑越/贴墙时腿部错乱空跑；
// 4. 完整接入背身贴墙、墙角闪身出来射击→转身缩回、沙袋深蹲与单手撑越、360°战术滑铲（支持全武器/近战/副具滑铲攻击）、拐角盲投，以及翻滚 2.4× 加速换弹。
import * as THREE from '../vendor/three.module.min.js';
import { WEAPONS } from './data.js';
import { TILE_SIZE } from './levelGen.js';
import { HarborAudio } from './audio.js';
import { HUD_ICONS } from './pobgIcons.js';
import {
  TACTICAL_TUNING,
  initTacticalFields,
  stepTacticalMovement,
  startCornerPeek,
  exitCoverHug,
  toggleManualCover,
  tryStartLowCoverVault,
  tryStartTacticalSlide,
  isProtectedByLowCover,
} from './tacticalMoves.js';
import { applyTacticalRigOverlay } from './tacticalRig.js';

function isTacticalBodyAction(action) {
  return (
    action === 'COVER_HUG' ||
    action === 'CORNER_READY' ||
    action === 'CORNER_PEEK' ||
    action === 'SLIDING' ||
    action === 'VAULTING'
  );
}

function isCoverBodyAction(action) {
  return action === 'COVER_HUG' || action === 'CORNER_READY' || action === 'CORNER_PEEK';
}

const ROLL_RELOAD_SPEED_MULT = 2.4;

/** 扩展 HarborAudio，补充贴墙闷响、闪身/缩回微风、滑铲砂石摩擦与单手撑越音效 */
function extendHarborAudio() {
  const ap = HarborAudio.prototype;
  if (ap._tacticalAudioPatched) return;
  ap._tacticalAudioPatched = true;

  ap.playCoverSnap = function playCoverSnap() {
    this._noiseBurst(0.085, 'lowpass', 520, 0.16, 1.1);
    this._tone('triangle', 128, 62, 0.08, 0.14);
  };

  ap.playPeekSnap = function playPeekSnap(out = true) {
    this._noiseBurst(0.065, 'bandpass', out ? 980 : 680, 0.10, 1.4);
    this._tone('sine', out ? 240 : 340, out ? 410 : 190, 0.06, 0.07);
  };

  ap.playSlide = function playSlide() {
    this._noiseBurst(0.32, 'bandpass', 720, 0.22, 0.75);
    this._noiseBurst(0.24, 'highpass', 1900, 0.09, 0.8, 0.04);
    this._tone('sawtooth', 140, 68, 0.18, 0.07);
  };

  ap.playVault = function playVault() {
    this._noiseBurst(0.11, 'bandpass', 620, 0.16, 1.0);
    this._tone('triangle', 190, 310, 0.09, 0.11);
    this._noiseBurst(0.09, 'lowpass', 440, 0.14, 1.0, 0.22);
  };
}

/** 扩展暂停键位图 viewBox 并在出生房添加清爽极简按键提示条 */
function patchTacticalHudDom() {
  const svg = document.querySelector('#pause-modal .help-diagram');
  if (svg && !svg.querySelector('[data-tactical-legend]')) {
    svg.setAttribute('viewBox', '0 0 380 218');
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('data-tactical-legend', '1');
    t.setAttribute('x', '190');
    t.setAttribute('y', '208');
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('fill', '#7dd3fc');
    t.setAttribute('font-size', '9.6');
    t.setAttribute('font-weight', '700');
    t.textContent = 'C 贴墙 · 墙角左键/Q 闪身 · Shift 滑铲射击 · Space 翻滚快换/撑越 · T 切副具';
    svg.appendChild(t);
  }

  const hud = document.getElementById('hud-root');
  if (hud && !document.getElementById('tactical-onboard-bar')) {
    const bar = document.createElement('div');
    bar.id = 'tactical-onboard-bar';
    bar.className = 'hidden';
    bar.style.cssText =
      'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:22;pointer-events:none;' +
      'display:flex;align-items:center;gap:10px;padding:6px 14px;border-radius:999px;' +
      'background:rgba(12,18,28,0.74);border:1px solid rgba(125,211,252,0.34);backdrop-filter:blur(6px);' +
      'color:#e2e8f0;font-size:12px;font-weight:600;letter-spacing:0.2px;white-space:nowrap;' +
      'box-shadow:0 4px 16px rgba(0,0,0,0.35);';
    bar.innerHTML =
      '<span style="color:#4ade80;font-weight:800;">↑ 按 W 穿过北侧闸口进入战区</span>' +
      '<span style="opacity:0.4;">|</span>' +
      '<span><b style="color:#7dd3fc;">C</b> 贴墙</span>' +
      '<span><b style="color:#7dd3fc;">左键/Q</b> 墙角闪身</span>' +
      '<span><b style="color:#fbbf24;">Shift</b> 滑铲射击</span>' +
      '<span><b style="color:#fbbf24;">Space</b> 翻滚快换/撑越</span>';
    hud.appendChild(bar);
  }
}

/** 创建 3D 地面发光绿箭标，明确指引可通行闸口方向 */
function createWayfinderChevron() {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.35, 2.35, 1.05),
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.65);
  shape.lineTo(0.68, -0.18);
  shape.lineTo(0.38, -0.18);
  shape.lineTo(0, 0.28);
  shape.lineTo(-0.38, -0.18);
  shape.lineTo(-0.68, -0.18);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  const c1 = new THREE.Mesh(geo, mat);
  c1.rotation.x = -Math.PI / 2;
  c1.position.set(0, 0.08, 0.35);
  const c2 = new THREE.Mesh(geo, mat);
  c2.rotation.x = -Math.PI / 2;
  c2.position.set(0, 0.08, -0.45);
  c2.scale.setScalar(0.82);
  group.add(c1, c2);
  group.visible = false;
  return { group, mat };
}

export function applyTacticalActions(GameClass) {
  extendHarborAudio();
  const proto = GameClass.prototype;
  if (proto._tacticalActionsPatched) return;
  proto._tacticalActionsPatched = true;

  const origInitThree = proto.initThree;
  const origResetPlayerState = proto.resetPlayerState;
  const origEnterRoom = proto.enterRoom;
  const origResolveCircleMove = proto.resolveCircleMove;
  const origTryFirePlayer = proto.tryFirePlayer;
  const origStartReload = proto.startReload;
  const origTriggerRoll = proto.triggerRoll;
  const origTriggerMelee = proto.triggerMelee;
  const origThrowGrenade = proto.throwGrenade;
  const origDamagePlayer = proto.damagePlayer;
  const origUpdatePlayer = proto.updatePlayer;
  const origUpdateCamera = proto.updateCamera;
  const origSyncVisuals = proto.syncVisuals;
  const origDrawCrosshair = proto.drawCrosshair;
  const origUpdateHUD = proto.updateHUD;
  const origBindInputs = proto.bindInputs;
  const origExposeAgentHook = proto.exposeAgentHook;

  // 1. 初始化 3D 墙角探身光环 + 开放闸口通道箭标 + 拦截基础动画步速
  proto.initThree = function initThree(...args) {
    origInitThree.apply(this, args);

    this.peekMarkerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.32, 1.85, 2.35),
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.peekMarker = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.48, 28), this.peekMarkerMat);
    this.peekMarker.rotation.x = -Math.PI / 2;
    this.peekMarker.position.y = 0.09;
    this.peekMarker.visible = false;
    this.scene.add(this.peekMarker);

    const linkGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.1, 0),
      new THREE.Vector3(0, 0.1, 0),
    ]);
    this.peekLinkMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.peekLinkLine = new THREE.Line(linkGeo, this.peekLinkMat);
    this.peekLinkLine.visible = false;
    this.scene.add(this.peekLinkLine);

    this.gateWayfinder = createWayfinderChevron();
    this.scene.add(this.gateWayfinder.group);

    // 包装 playerVisual.updateAnim：滑铲/撑越/静止贴墙时锁定 Idle 基姿，杜绝空中乱跑腿！
    if (this.playerVisual?.updateAnim && !this.playerVisual._tacticalAnimWrapped) {
      const origUpdateAnim = this.playerVisual.updateAnim;
      this.playerVisual._tacticalAnimWrapped = true;
      this.playerVisual.updateAnim = (dt, st) => {
        const p = this.player;
        if (p && st) {
          if (p.action === 'SLIDING' || p.action === 'VAULTING') {
            return origUpdateAnim(dt, { ...st, speed: 0 });
          }
          if (p.action === 'COVER_HUG' || p.action === 'CORNER_READY') {
            const shim = Math.abs(p.shimmySpeed || 0) > 0.12 ? 1.35 : 0;
            return origUpdateAnim(dt, { ...st, speed: shim });
          }
          if (p.action === 'CORNER_PEEK') {
            const movingStep = (p.peekProgress || 0) > 0.06 && (p.peekProgress || 0) < 0.90;
            return origUpdateAnim(dt, { ...st, speed: movingStep ? 1.55 : 0 });
          }
        }
        return origUpdateAnim(dt, st);
      };
    }
  };

  // 2. 彻底根治黄色激光闸门卡人 Bug：
  // 闸门瓦片北缘在 gate.worldZ - TILE_SIZE*0.5 (-0.925)，叠加玩家半径 0.48 为 -1.405；
  // 玩家完整走出闸门碰撞区 (-1.485) 前绝不落闸，落闸瞬间确保 z <= -1.685，并加 resolveCircleMove 脱困兜底！
  proto.enterRoom = function enterRoom(roomIdx) {
    const room = this.layout?.rooms?.[roomIdx];
    const p = this.player;
    if (room?.gateIn && p && room.state === 'UNVISITED') {
      const r = p.radius || 0.48;
      const clearZ = room.gateIn.worldZ - (TILE_SIZE * 0.5 + r + 0.08);
      if (p.z >= clearZ) {
        if (!room.explored) {
          room.explored = true;
          this.drawMinimap?.();
          this.updateHUD?.();
        }
        return;
      }
      const safeNorthZ = room.gateIn.worldZ - (TILE_SIZE * 0.5 + r + 0.28);
      if (p.z > safeNorthZ) p.z = safeNorthZ;
      const out = origEnterRoom.call(this, roomIdx);
      if (p.z > safeNorthZ) p.z = safeNorthZ;
      return out;
    }
    return origEnterRoom.call(this, roomIdx);
  };

  // 2b. 万一因击退/翻滚/传送与锁闭闸门发生轻微重叠，自动脱困到安全一侧，绝不原地锁死（正常贴门推挤不误触发）
  if (origResolveCircleMove) {
    proto.resolveCircleMove = function resolveCircleMove(x, z, dx, dz, radius) {
      const res = origResolveCircleMove.call(this, x, z, dx, dz, radius);
      if (Math.hypot(dx, dz) > 0.001 && Math.hypot(res.x - x, res.z - z) < 1e-5 && this.layout?.gates?.length) {
        const r = radius || 0.48;
        const ox = this.layout.originX;
        const oz = this.layout.originZ;
        const isCircleFree = (cx, cz) => {
          const minX = Math.floor((cx + ox - r + TILE_SIZE * 0.5) / TILE_SIZE);
          const maxX = Math.floor((cx + ox + r + TILE_SIZE * 0.5) / TILE_SIZE);
          const minY = Math.floor((cz + oz - r + TILE_SIZE * 0.5) / TILE_SIZE);
          const maxY = Math.floor((cz + oz + r + TILE_SIZE * 0.5) / TILE_SIZE);
          for (let ty = minY; ty <= maxY; ty++) {
            for (let tx = minX; tx <= maxX; tx++) {
              if (this.isBlockedTile(tx, ty)) return false;
            }
          }
          return true;
        };
        if (!isCircleFree(x, z)) {
          const half = TILE_SIZE * 0.5 + r;
          for (const g of this.layout.gates) {
            if (!g.locked) continue;
            if (Math.abs(x - g.worldX) <= TILE_SIZE * 1.85 && Math.abs(z - g.worldZ) <= half + 0.02) {
              const escZ = z <= g.worldZ ? (g.worldZ - half - 0.16) : (g.worldZ + half + 0.16);
              const tryXs = [x, x + Math.sign(g.worldX - x) * 0.35, g.worldX];
              for (const ex of tryXs) {
                if (isCircleFree(ex, escZ)) {
                  return origResolveCircleMove.call(this, ex, escZ, dx, dz, r);
                }
              }
            }
          }
        }
      }
      return res;
    };
  }

  // 3. 初始化全部战术动作字段
  proto.resetPlayerState = function resetPlayerState(...args) {
    origResetPlayerState.apply(this, args);
    initTacticalFields(this.player);
  };

  // 4. 墙角闪身自动探出射击（支持单点缓冲开火，绝不吞枪！）+ 滑铲射击低姿稳枪（全武器/近战/副具畅通）
  proto.tryFirePlayer = function tryFirePlayer(...args) {
    const p = this.player;
    if (!p || this.phase !== 'playing' || p.action === 'DEAD') return;

    if (p.action === 'VAULTING' && p.vaultTimer > 0.06) return;

    const slot = this.currentSlotObj();
    if (slot && slot.id === 'MELEE') {
      if (isCoverBodyAction(p.action)) exitCoverHug(this);
      return origTryFirePlayer.apply(this, args);
    }

    if (p.action === 'COVER_HUG' || p.action === 'CORNER_READY') {
      if (p.cornerReady) {
        startCornerPeek(this, false, true);
        return;
      }
      // 贴在墙中段（非墙角）时点击左键直接平滑离墙开火，不吞玩家点击
      exitCoverHug(this);
      return origTryFirePlayer.apply(this, args);
    }

    if (p.action === 'CORNER_PEEK') {
      if ((p.peekProgress || 0) < 0.56) {
        p.peekBufferedFire = true;
        return;
      }
      p.peekBufferedFire = false;
      p.peekGraceTimer = TACTICAL_TUNING.peekGraceSec;
    }

    const peekStab = (p.peekStabilizeTimer || 0) > 0;
    const slideStab = p.action === 'SLIDING';
    const savedSpread = p.moveSpread;
    const savedRecoilStrength = this.tuningValues.recoilStrength;
    if (peekStab) {
      p.moveSpread = 0;
      this.tuningValues.recoilStrength = savedRecoilStrength * 0.72;
    } else if (slideStab) {
      p.moveSpread = savedSpread * 0.55;
      this.tuningValues.recoilStrength = savedRecoilStrength * 0.85;
    }

    try {
      return origTryFirePlayer.apply(this, args);
    } finally {
      if (peekStab || slideStab) {
        this.tuningValues.recoilStrength = savedRecoilStrength;
        p.moveSpread = Math.min(savedSpread, p.moveSpread);
      }
    }
  };

  // 5. 掩体后换弹 +18% 加速
  proto.startReload = function startReload(...args) {
    const wasReloading = this.player?.reloading;
    origStartReload.apply(this, args);
    const p = this.player;
    if (!wasReloading && p?.reloading && (p.action === 'COVER_HUG' || p.action === 'CORNER_READY')) {
      p.reloadDuration = Math.max(0.45, p.reloadDuration / TACTICAL_TUNING.coverReloadBoost);
      this.spawnDamageNumber(p.x, 2.0, p.z, '掩体快换 +18%', 'armor');
    }
  };

  // 6. Space 键智能识别：面向沙袋优先单手撑越 Vault，否则执行原版 5 段翻滚（翻滚加速换弹 ×2.4，空仓翻滚自动起换）
  proto.triggerRoll = function triggerRoll(...args) {
    const p = this.player;
    if (!p || this.phase !== 'playing' || p.action === 'ROLLING' || p.action === 'VAULTING' || p.action === 'DEAD') return;
    let mx = 0, mz = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) mz -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) mz += 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) mx -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) mx += 1;

    if (tryStartLowCoverVault(this, mx, mz)) return;
    if (isCoverBodyAction(p.action)) exitCoverHug(this);
    else if (p.action === 'SLIDING') p.action = 'FREE';
    p._rollReloadBoostShown = false;
    const out = origTriggerRoll.apply(this, args);
    if (p.action === 'ROLLING') {
      if (!p.reloading) {
        const slot = this.currentSlotObj?.();
        const cfg = this.currentWeaponCfg?.();
        if (slot && cfg && slot.mag === 0 && slot.reserve > 0) {
          this.startReload();
        }
      }
      if (p.reloading && !p._rollReloadBoostShown) {
        p._rollReloadBoostShown = true;
        this.audio?.playPeekSnap?.(true);
        this.vfx?.play('sparks', { position: [p.x, 1.05, p.z], count: 5 });
        this.spawnDamageNumber(p.x, 2.08, p.z, '翻滚快换 ×2.4', 'armor');
      }
    }
    return out;
  };

  // 7. 近战攻击仅在贴墙时自动离墙；滑铲中近战绝不打断滑铲！
  proto.triggerMelee = function triggerMelee(...args) {
    if (this.player && isCoverBodyAction(this.player.action)) {
      exitCoverHug(this);
    }
    return origTriggerMelee.apply(this, args);
  };

  // 8. 贴墙拐角盲投手雷（透传全部参数含副具覆盖项）
  proto.throwGrenade = function throwGrenade(isLong = true, targetX = null, targetZ = null, ...rest) {
    const p = this.player;
    if (p && (p.action === 'COVER_HUG' || p.action === 'CORNER_READY') && p.grenadeCount > 0 && p.cornerReady) {
      p.blindLobTimer = 0.26;
      this.spawnDamageNumber(p.x, 2.05, p.z, '拐角盲投!', 'armor');
      const saveX = p.x;
      const saveZ = p.z;
      p.x = p.peekTargetX;
      p.z = p.peekTargetZ;
      try {
        return origThrowGrenade.call(this, isLong, targetX, targetZ, ...rest);
      } finally {
        p.x = saveX;
        p.z = saveZ;
      }
    }
    return origThrowGrenade.call(this, isLong, targetX, targetZ, ...rest);
  };

  // 9. 单手撑越无敌帧 + 低矮沙袋蹲姿诚实掩护挡弹
  proto.damagePlayer = function damagePlayer(rawDamage, killerName, weaponName, sourceX = null, sourceZ = null) {
    const p = this.player;
    if (p && p.action === 'VAULTING') return;
    if (p && isProtectedByLowCover(p, sourceX, sourceZ)) {
      this.vfx?.play('sparks', {
        position: [p.x - p.coverNx * 0.45, 0.88, p.z - p.coverNz * 0.45],
        count: 6,
      });
      this.spawnDamageNumber(p.x, 1.88, p.z, '掩体挡弹', 'shield');
      return;
    }
    return origDamagePlayer.call(this, rawDamage, killerName, weaponName, sourceX, sourceZ);
  };

  // 10. 主循环接入 3D 战术动作状态机 + 滑铲全武器攻击 + 翻滚 2.4× 加速换弹
  proto.updatePlayer = function updatePlayer(dt) {
    const p = this.player;
    let ix = 0, iz = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) iz -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) iz += 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) ix -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) ix += 1;

    const wasTactical = isTacticalBodyAction(p.action);
    const wasRolling = p.action === 'ROLLING';
    const wasSliding = p.action === 'SLIDING';
    const preX = p.x;
    const preZ = p.z;
    const preWalkCycle = p.walkCycle;
    const preContFire = p.continuousFireSec || 0;

    origUpdatePlayer.call(this, dt);

    if (wasTactical) {
      p.x = preX;
      p.z = preZ;
      p.walkCycle = preWalkCycle;
    }

    // 翻滚换弹加速：翻滚期间换弹进度推进速率提升至 2.4×（叠加额外 1.4× dt，支持滚前/滚中按 R）
    if ((wasRolling || p.action === 'ROLLING') && p.reloading) {
      if (!p._rollReloadBoostShown) {
        p._rollReloadBoostShown = true;
        this.audio?.playPeekSnap?.(true);
        this.vfx?.play('sparks', { position: [p.x, 1.05, p.z], count: 5 });
        this.spawnDamageNumber(p.x, 2.08, p.z, '翻滚快换 ×2.4', 'armor');
      }
      p.reloadElapsed += dt * (ROLL_RELOAD_SPEED_MULT - 1.0);
      if (p.reloadElapsed >= p.reloadDuration) {
        this.finishReload(false);
      }
    }

    let speed = this.tuningValues.playerSpeed;
    if (p.momentumTimer > 0 && this.ownedUpgrades.has('Momentum')) speed *= 1.35;

    const prevX2 = p.x;
    const prevZ2 = p.z;
    const handled = stepTacticalMovement(this, dt, ix, iz, speed);

    if (handled) {
      const movedDist = Math.hypot(p.x - prevX2, p.z - prevZ2);
      if ((p.action === 'COVER_HUG' || p.action === 'CORNER_READY') && movedDist > 0.004) {
        this.footstepAccum = (this.footstepAccum || 0) + movedDist;
        if (this.footstepAccum >= 1.35) {
          this.footstepAccum = 0;
          this.audio.playFootstep(this.layout?.zone?.id || 'yard');
        }
      }

      if (this.grenadeHolding && this.grenadeArcLine?.visible && p.cornerReady && (p.action === 'COVER_HUG' || p.action === 'CORNER_READY')) {
        const posAttr = this.grenadeArcLine.geometry.attributes.position;
        const pts = posAttr.count;
        const tx = this.grenadeIndicator.position.x;
        const tz = this.grenadeIndicator.position.z;
        const isLong = this.grenadeCharge >= 0.25;
        for (let i = 0; i < pts; i++) {
          const t = i / (pts - 1);
          posAttr.setXYZ(
            i,
            p.peekTargetX + (tx - p.peekTargetX) * t,
            1.12 * (1 - t) + 0.12 * t + Math.sin(t * Math.PI) * (isLong ? 3.5 : 2.1),
            p.peekTargetZ + (tz - p.peekTargetZ) * t
          );
        }
        posAttr.needsUpdate = true;
      }

      // 滑铲期间允许完整攻击：缓冲近战立即生效、全武器（全自动/半自动/栓动/霰弹/近战/副具）按住或点按均可流畅输出
      if (p.action === 'SLIDING' && (this.meleeBuffer || 0) > 0 && p.meleeCooldown <= 0) {
        this.meleeBuffer = 0;
        this.triggerMelee(false);
      }

      const slot = this.currentSlotObj();
      const wCfg = this.currentWeaponCfg();
      // 兑现墙角单点缓冲开火（即使轻点左键松手，探出到位也会精准开枪！）
      if (p.action === 'CORNER_PEEK' && p.peekBufferedFire && (p.peekProgress || 0) >= 0.62 && wCfg && !p.reloading) {
        p.peekBufferedFire = false;
        this.tryFirePlayer();
      } else if (this.mouseDownL && p.action === 'SLIDING') {
        if (slot?.id === 'MELEE') {
          if (p.meleeCooldown <= 0) this.triggerMelee(false);
        } else if (slot?.id === 'GRENADE') {
          if (p.grenadeCount > 0 && p.fireCooldown <= 0) this.throwGrenade(false);
        } else if (wCfg && !p.reloading) {
          if (wCfg.actionType === 'AUTO') {
            p.continuousFireSec = (wasSliding ? preContFire : p.continuousFireSec) + dt;
            this.tryFirePlayer();
          } else if (p.fireCooldown <= 0) {
            this.tryFirePlayer();
          }
        }
      } else {
        const canPeekFire = p.action === 'CORNER_PEEK' && (p.peekProgress || 0) >= 0.58;
        if (this.mouseDownL && canPeekFire && wCfg && !p.reloading) {
          if (wCfg.actionType === 'AUTO') {
            p.continuousFireSec += dt;
            this.tryFirePlayer();
          } else if (p.fireCooldown <= 0 && (p.peekProgress || 0) >= 0.64) {
            this.tryFirePlayer();
          }
        }
      }

      const rIdx = this.getRoomAt(p.x, p.z);
      if (rIdx >= 0 && rIdx !== this.activeRoomIndex) {
        const targetRoom = this.layout.rooms[rIdx];
        const clearOffset = TILE_SIZE * 0.5 + (p.radius || 0.48) + 0.08;
        if (!targetRoom?.gateIn || p.z < targetRoom.gateIn.worldZ - clearOffset) {
          this.enterRoom(rIdx);
        }
      }
    }

    if ((p.peekStabilizeTimer || 0) > 0) {
      p.moveSpread = 0;
    }

    // 敌方反蹲坑滞留响应
    if ((p.action === 'COVER_HUG' || p.action === 'CORNER_READY') && (p.coverCampTimer || 0) > TACTICAL_TUNING.campFlushSec) {
      for (const e of this.enemies) {
        if (e.alive && e.roomIndex === this.activeRoomIndex && !e.cfg.isBoss && e.aiState >= 2) {
          e.lastSeenX = p.x;
          e.lastSeenZ = p.z;
          e.hasLastSeen = true;
          e.repathTimer = Math.min(e.repathTimer || 0.2, 0.12);
        }
      }
    }
  };

  // 11. 闪身探头镜头侧向扩展视野
  proto.updateCamera = function updateCamera(dt) {
    const p = this.player;
    if (p && p.action === 'CORNER_PEEK' && (p.peekProgress || 0) > 0.05) {
      const saveMx = this.mouseWorld.x;
      const saveMz = this.mouseWorld.z;
      this.mouseWorld.x += (p.cornerDirX || 0) * 4.8 * p.peekProgress;
      this.mouseWorld.z += (p.cornerDirZ || 0) * 4.8 * p.peekProgress;
      try {
        return origUpdateCamera.call(this, dt);
      } finally {
        this.mouseWorld.x = saveMx;
        this.mouseWorld.z = saveMz;
      }
    }
    return origUpdateCamera.call(this, dt);
  };

  // 12. 49 节骨骼协调叠加 + 3D 墙角指示环 + 未锁闸口通行指引箭标
  proto.syncVisuals = function syncVisuals(dt) {
    origSyncVisuals.call(this, dt);
    if (this.phase !== 'playing' || !this.player || !this.playerVisual) {
      if (this.peekMarker) this.peekMarker.visible = false;
      if (this.peekLinkLine) this.peekLinkLine.visible = false;
      if (this.gateWayfinder) this.gateWayfinder.group.visible = false;
      return;
    }

    const p = this.player;
    const slot = this.currentSlotObj();
    let wType = 'pistol';
    if (slot?.id === 'MELEE') wType = 'crowbar';
    else if (slot && WEAPONS[slot.id]) wType = WEAPONS[slot.id].modelType || 'rifle';

    applyTacticalRigOverlay(this.playerVisual, p, wType);

    const now = performance.now();
    if (this.peekMarker && this.peekLinkLine) {
      const show = (p.action === 'CORNER_READY' || p.action === 'CORNER_PEEK') && p.coverKind === 'high';
      this.peekMarker.visible = show;
      this.peekLinkLine.visible = show;
      if (show) {
        this.peekMarker.position.set(p.peekTargetX, 0.09, p.peekTargetZ);
        const pulse = 1 + Math.sin(now * 0.0085) * 0.08;
        this.peekMarker.scale.setScalar(pulse);
        const isPeeking = p.action === 'CORNER_PEEK';
        this.peekMarkerMat.color.setRGB(
          isPeeking ? 0.35 : 0.30,
          isPeeking ? 2.25 : 1.75,
          isPeeking ? 1.00 : 2.35
        );
        const pos = this.peekLinkLine.geometry.attributes.position;
        pos.setXYZ(0, p.coverAnchorX, 0.11, p.coverAnchorZ);
        pos.setXYZ(1, p.peekTargetX, 0.11, p.peekTargetZ);
        pos.needsUpdate = true;
      }
    }

    // 当当前房已肃清且北侧存在未解锁/可通行的下一房闸口时，在闸口前显示流动绿箭标
    if (this.gateWayfinder && this.layout) {
      const curRoom = this.layout.rooms[this.activeRoomIndex];
      const nextGate = curRoom?.gateOut;
      const nextRoom = nextGate ? this.layout.rooms[nextGate.toRoom] : null;
      const showGateGuide = Boolean(
        curRoom?.state === 'CLEARED' && nextGate && !nextGate.locked && nextRoom && nextRoom.state === 'UNVISITED'
      );
      this.gateWayfinder.group.visible = showGateGuide;
      if (showGateGuide) {
        const bobZ = Math.sin(now * 0.0065) * 0.22;
        this.gateWayfinder.group.position.set(nextGate.worldX, 0.02, nextGate.worldZ + 1.55 + bobZ);
        this.gateWayfinder.mat.opacity = 0.60 + Math.sin(now * 0.0065) * 0.24;
      }
    }
  };

  // 13. 准星反馈（翻滚快换青色加速环 / 滑铲稳枪金环 / 闪身首稳绿环）
  proto.drawCrosshair = function drawCrosshair() {
    origDrawCrosshair.call(this);
    if (this.phase !== 'playing' || !this.player || !this.crossCtx) return;
    const p = this.player;
    const x = this.mouseScreen.x;
    const y = this.mouseScreen.y;
    const ctx = this.crossCtx;

    if (p.action === 'ROLLING' && p.reloading) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(x, y, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (p.action === 'SLIDING') {
      ctx.save();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.78)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y, 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if ((p.peekStabilizeTimer || 0) > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.85)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(x, y, 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (p.action === 'CORNER_READY' && p.coverKind === 'high') {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.82)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(x, y, 18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  };

  // 14. HUD 状态微标
  proto.updateHUD = function updateHUD() {
    origUpdateHUD.call(this);
    const bar = document.getElementById('tactical-onboard-bar');
    if (bar) bar.classList.add('hidden');

    if (this.phase === 'title' || !this.player) return;
    const p = this.player;
    const buffEl = document.getElementById('chip-buffs');
    if (!buffEl) return;

    const tags = [];
    if (p.action === 'ROLLING' && p.reloading) tags.push('翻滚快换 ×2.4');
    else if (p.action === 'COVER_HUG') tags.push(p.coverKind === 'low' ? '掩蔽 · Space 撑越' : '贴墙 · C 脱离');
    else if (p.action === 'CORNER_READY') tags.push(p.coverKind === 'low' ? '掩蔽 [左键]' : '闪身 [左键/Q]');
    else if (p.action === 'CORNER_PEEK') tags.push('闪身射击');
    else if (p.action === 'SLIDING') tags.push('滑铲射击');
    else if (p.action === 'VAULTING') tags.push('撑越');
    else if ((p.peekStabilizeTimer || 0) > 0) tags.push('首稳');
    else if (p.nearContextHint === 'vault') tags.push('[Space] 撑越');
    else if (p.nearContextHint === 'cover') tags.push('[C] 贴墙');
    else if (p.nearContextHint === 'low_cover') tags.push('[C] 掩蔽');

    if (p.tacticalRollReady && this.ownedUpgrades.has('TacticalRoll')) tags.push('×1.5');
    if (this.ownedUpgrades.has('Patience') && p.idleNoAttackSec >= 2.8) tags.push('CRIT');

    if (tags.length > 0) {
      const sig = `tac:${tags.join('+')}`;
      if (this._lastBuffSig !== sig) {
        buffEl.innerHTML = `${HUD_ICONS.bolt}<span>${tags.join(' · ')}</span>`;
        this._lastBuffSig = sig;
      }
      buffEl.classList.remove('hidden');
    } else if (this._lastBuffSig && this._lastBuffSig.startsWith('tac:')) {
      buffEl.classList.add('hidden');
      this._lastBuffSig = null;
    }
  };

  // 15. 绑定 C 贴墙 / Shift 战术滑铲（兼容中文输入法物理键码）
  proto.bindInputs = function bindInputs() {
    origBindInputs.call(this);
    patchTacticalHudDom();

    window.addEventListener('keydown', e => {
      if (this.phase !== 'playing') return;
      const k = e.key.toLowerCase();
      if (e.repeat) return;

      let mx = 0, mz = 0;
      if (this.keys.has('w') || this.keys.has('arrowup')) mz -= 1;
      if (this.keys.has('s') || this.keys.has('arrowdown')) mz += 1;
      if (this.keys.has('a') || this.keys.has('arrowleft')) mx -= 1;
      if (this.keys.has('d') || this.keys.has('arrowright')) mx += 1;

      if (k === 'c' || e.code === 'KeyC') {
        toggleManualCover(this, mx, mz);
      } else if (e.key === 'Shift' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        tryStartTacticalSlide(this, mx, mz);
      }
    });
  };

  // 16. 扩展 window.__omGame 钩子，便于全链路 playtest 校验
  proto.exposeAgentHook = function exposeAgentHook() {
    origExposeAgentHook.call(this);
    const hook = window.__omGame;
    if (!hook) return;

    const origGetState = hook.getState;
    hook.getState = () => {
      const st = origGetState();
      const p = this.player;
      const gate0 = this.layout?.gates?.[0];
      return {
        ...st,
        activeRoomIndex: this.activeRoomIndex,
        gate0Locked: Boolean(gate0?.locked),
        gate0Z: gate0 ? Number(gate0.worldZ.toFixed(2)) : null,
        playerAction: p?.action || 'FREE',
        reloading: Boolean(p?.reloading),
        reloadProgress: p?.reloading ? Number((p.reloadElapsed / Math.max(0.01, p.reloadDuration)).toFixed(2)) : 0,
        coverKind: p?.coverKind || null,
        cornerReady: Boolean(p?.cornerReady),
        cornerSide: p?.cornerSide || 0,
        peekProgress: Number((p?.peekProgress || 0).toFixed(2)),
        weaponTuck: Number((p?.weaponTuck || 0).toFixed(2)),
        bodyYaw: Number(((p?.bodyVisualYaw ?? p?.yaw ?? 0)).toFixed(2)),
      };
    };

    const origSendAction = hook.sendAction;
    hook.sendAction = action => {
      const t = action?.type || action?.name;
      if (t === 'cover') {
        const ok = toggleManualCover(this, action.dx || 0, action.dz || 0);
        return { ok, action: this.player.action, coverKind: this.player.coverKind, cornerReady: this.player.cornerReady };
      }
      if (t === 'peek') {
        const ok = startCornerPeek(this, Boolean(action.hold), Boolean(action.fire));
        return { ok, action: this.player.action };
      }
      if (t === 'slide') {
        const ok = tryStartTacticalSlide(this, action.dx || 0, action.dz || 0);
        return { ok, action: this.player.action };
      }
      if (t === 'vault') {
        const ok = tryStartLowCoverVault(this, action.dx || 0, action.dz || 0);
        return { ok, action: this.player.action };
      }
      if (t === 'positionBeforeGate0') {
        const g0 = this.layout?.gates?.[0];
        if (!g0) return { ok: false };
        this.player.x = g0.worldX;
        this.player.z = g0.worldZ + 1.1;
        return { ok: true, x: this.player.x, z: this.player.z, gate0Z: g0.worldZ };
      }
      return origSendAction(action);
    };

    const origRunSelfTests = hook.runSelfTests;
    if (origRunSelfTests) {
      hook.runSelfTests = () => {
        const res = origRunSelfTests();
        // 专项回归自测 1：模拟跨过 1 号闸门并锁闸后，玩家绝不卡在黄色激光栅栏碰撞盒中，四向可自由移动
        let walkThroughOk = true;
        const g0 = this.layout?.gates?.[0];
        if (g0 && this.player) {
          const prevLocked = g0.locked;
          const r = this.player.radius || 0.48;
          const safeNorthZ = g0.worldZ - (TILE_SIZE * 0.5 + r + 0.28);
          g0.locked = true;
          const moveN = this.resolveCircleMove(g0.worldX, safeNorthZ, 0, -0.25, r);
          const moveE = this.resolveCircleMove(g0.worldX, safeNorthZ, 0.25, 0, r);
          const escN = this.resolveCircleMove(g0.worldX, g0.worldZ - 1.25, 0, -0.2, r);
          const legalNearGateZ = g0.worldZ - (TILE_SIZE * 0.5 + r) - 0.05;
          const pushS = this.resolveCircleMove(g0.worldX, legalNearGateZ, 0, 0.15, r);
          g0.locked = prevLocked;
          walkThroughOk =
            (safeNorthZ - moveN.z) > 0.18 &&
            (moveE.x - g0.worldX) > 0.18 &&
            escN.z < g0.worldZ - (TILE_SIZE * 0.5 + r) &&
            pushS.z >= legalNearGateZ - 0.01;
        }

        // 专项回归自测 2 & 3：滑铲期间可开枪/近战且不打断滑铲；翻滚期间换弹速度提升至 2.4×
        let slideAttackOk = false;
        let rollReloadFastOk = false;
        const p = this.player;
        if (p) {
          const savedPhase = this.phase;
          const snap = {
            x: p.x, z: p.z, vx: p.vx, vz: p.vz,
            action: p.action, slideTimer: p.slideTimer, slideCooldown: p.slideCooldown,
            rollTimer: p.rollTimer, rollCooldown: p.rollCooldown,
            fireCooldown: p.fireCooldown, meleeCooldown: p.meleeCooldown, meleeTimer: p.meleeTimer,
            reloading: p.reloading, reloadElapsed: p.reloadElapsed, reloadDuration: p.reloadDuration,
            activeSlot: p.activeSlot, shotsFired: this.runStats?.shotsFired || 0,
            slots: p.slots.map(s => (s ? { ...s } : null)),
            projLen: this.projectiles?.length || 0,
          };
          const savedPop = this.spawnDamageNumber;
          this.spawnDamageNumber = () => {};
          this.phase = 'playing';
          try {
            p.action = 'SLIDING';
            p.slideTimer = 0.35;
            p.slideDuration = 0.42;
            p.slideDirX = 0;
            p.slideDirZ = -1;
            p.fireCooldown = 0;
            p.meleeCooldown = 0;
            p.reloading = false;
            const gunIdx = p.slots.findIndex((s, i) => i <= 2 && s && WEAPONS[s.id]);
            if (gunIdx >= 0) {
              p.activeSlot = gunIdx;
              p.slots[gunIdx].mag = Math.max(2, p.slots[gunIdx].mag);
              const testMag = p.slots[gunIdx].mag;
              this.tryFirePlayer();
              const firedInSlide = p.slots[gunIdx].mag === testMag - 1 && p.action === 'SLIDING';
              this.triggerMelee(false);
              const meleeInSlide = p.meleeTimer > 0 && p.action === 'SLIDING';
              slideAttackOk = firedInSlide && meleeInSlide;
            }

            if (gunIdx >= 0) {
              p.activeSlot = gunIdx;
              p.slots[gunIdx].mag = 0;
              p.slots[gunIdx].reserve = Math.max(30, p.slots[gunIdx].reserve);
              p.reloading = true;
              p.reloadDuration = 2.0;
              p.reloadElapsed = 0;
              p.action = 'FREE';
              this.updatePlayer(0.1);
              const freeDelta = p.reloadElapsed;

              p.reloading = true;
              p.reloadDuration = 2.0;
              p.reloadElapsed = 0;
              p.action = 'ROLLING';
              p.rollDuration = 0.5;
              p.rollTimer = 0.45;
              p.rollDirX = 0;
              p.rollDirZ = -1;
              p._rollReloadBoostShown = true;
              this.updatePlayer(0.1);
              const rollDelta = p.reloadElapsed;
              rollReloadFastOk = freeDelta > 0.08 && rollDelta >= freeDelta * 2.2;
            }
          } finally {
            this.phase = savedPhase;
            this.spawnDamageNumber = savedPop;
            if (this.projectiles && this.dynamicGroup) {
              while (this.projectiles.length > snap.projLen) {
                const pr = this.projectiles.pop();
                if (pr?.mesh) this.dynamicGroup.remove(pr.mesh);
              }
            }
            p.x = snap.x; p.z = snap.z; p.vx = snap.vx; p.vz = snap.vz;
            p.action = snap.action; p.slideTimer = snap.slideTimer; p.slideCooldown = snap.slideCooldown;
            p.rollTimer = snap.rollTimer; p.rollCooldown = snap.rollCooldown;
            p.fireCooldown = snap.fireCooldown; p.meleeCooldown = snap.meleeCooldown; p.meleeTimer = snap.meleeTimer;
            p.reloading = snap.reloading; p.reloadElapsed = snap.reloadElapsed; p.reloadDuration = snap.reloadDuration;
            p.activeSlot = snap.activeSlot;
            p.slots = snap.slots;
            if (this.runStats) this.runStats.shotsFired = snap.shotsFired;
          }
        }
        return {
          ...res,
          gate_walkthrough_never_stucks: walkThroughOk,
          slide_attack_allowed: slideAttackOk,
          roll_accelerates_reload: rollReloadFastOk,
        };
      };
    }
  };
}
