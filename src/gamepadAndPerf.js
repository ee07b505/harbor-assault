// 海港突击 · 多端平台探测、Three.js 三档性能缩放、响应式 FOV 镜头与蓝牙手柄（Gamepad API）
// 零侵入挂接，严格遵循去啰嗦 UI 规范（所有设置项 2–4 字，零 navigator.vibrate 控制台警告）
import { WEAPONS } from './data.js';
import {
  toggleManualCover,
  tryStartLowCoverVault,
  tryStartTacticalSlide,
  startCornerPeek,
  probeLowCoverAhead,
} from './tacticalMoves.js';
import { updateVisionConeVisual } from './stealthSense.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

const STORAGE_KEY = 'harbor_platform_prefs_v1';

export function loadPlatformPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        platformMode: ['auto', 'phone', 'tablet', 'desktop'].includes(p.platformMode) ? p.platformMode : 'auto',
        perfTier: ['auto', 'low', 'mid', 'high'].includes(p.perfTier) ? p.perfTier : 'auto',
        dedicatedFire: Boolean(p.dedicatedFire),
        aimAssist: p.aimAssist !== false,
      };
    }
  } catch { /* ignore */ }
  return {
    platformMode: 'auto',
    perfTier: 'auto',
    dedicatedFire: false,
    aimAssist: true,
  };
}

export function savePlatformPrefs(prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch { /* ignore */ }
}

/** 根据触摸能力、屏幕短边与手动覆盖决定当前运行形态 */
export function resolvePlatformProfile(forcedMode = 'auto') {
  if (forcedMode === 'phone' || forcedMode === 'tablet' || forcedMode === 'desktop') {
    return forcedMode;
  }
  const hasCoarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const maxTouch = navigator.maxTouchPoints || 0;
  const isTouchCapable = hasCoarse || maxTouch > 0;
  if (!isTouchCapable) return 'desktop';
  const shortSide = Math.min(window.innerWidth || 1280, window.innerHeight || 720);
  const longSide = Math.max(window.innerWidth || 1280, window.innerHeight || 720);
  if (shortSide < 600 || longSide < 920) return 'phone';
  return 'tablet';
}

/** 软磁吸辅助瞄准（12° 锥内轻度吸附视野内敌兵或高爆油桶，保留玩家手动控枪权） */
export function computeSoftAimAssist(game, aimAngle, maxRange = 22) {
  if (!game || !game.player || game._platformPrefs?.aimAssist === false) return aimAngle;
  const px = game.player.x;
  const pz = game.player.z;
  const coneRad = (12.5 * Math.PI) / 180;
  let bestScore = Infinity;
  let bestAngle = null;

  const evalTarget = (tx, tz, bonusWeight = 1.0) => {
    const dx = tx - px;
    const dz = tz - pz;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.7 || dist > maxRange) return;
    const ang = Math.atan2(dx, dz);
    let diff = ang - aimAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const absDiff = Math.abs(diff);
    if (absDiff > coneRad) return;
    // 若被高墙遮挡则不吸附，杜绝穿墙锁头
    if (typeof game.hasLineOfSight === 'function' && !game.hasLineOfSight(px, pz, tx, tz, true)) return;
    const score = absDiff * 1.45 + (dist / maxRange) * 0.35 * bonusWeight;
    if (score < bestScore) {
      bestScore = score;
      bestAngle = aimAngle + diff * 0.62;
    }
  };

  for (const e of game.enemies || []) {
    if (!e.alive || e.roomIndex !== game.activeRoomIndex) continue;
    evalTarget(e.x, e.z, 0.88);
  }
  for (const b of game.barrels || []) {
    if (!b.alive || b.roomIndex !== game.activeRoomIndex) continue;
    evalTarget(b.x, b.z, 1.05);
  }
  return bestAngle !== null ? bestAngle : aimAngle;
}

/** 依据设备算力与用户选择计算有效渲染档位 */
export function resolvePerfTier(game, forcedTier = 'auto') {
  if (forcedTier === 'low' || forcedTier === 'mid' || forcedTier === 'high') return forcedTier;
  const prof = game._platformProfile || 'desktop';
  const cores = navigator.hardwareConcurrency || 4;
  if (prof === 'phone') return cores <= 4 ? 'low' : 'mid';
  if (prof === 'tablet') return 'mid';
  return 'high';
}

/** 热切换 Three.js 渲染质量（DPR、PostFX Bloom、阴影、粒子倍率、视野锥更新频率） */
export function applyPerfTierToEngine(game, forcedTier = null) {
  const prefTier = forcedTier || game._platformPrefs?.perfTier || 'auto';
  const tier = resolvePerfTier(game, prefTier);
  game._activePerfTier = tier;

  const dpr = window.devicePixelRatio || 1;
  if (game.renderer) {
    const cap = tier === 'low' ? 1.0 : tier === 'mid' ? 1.25 : 1.5;
    game.renderer.setPixelRatio(Math.min(dpr, cap));
    if (game.renderer.shadowMap) {
      game.renderer.shadowMap.enabled = tier === 'low' ? false : !game.isSoftwareGL;
    }
  }
  if (game.sunLight?.shadow) {
    const targetSize = tier === 'mid' ? 1024 : 2048;
    if (game.sunLight.shadow.mapSize.width !== targetSize && tier !== 'low') {
      game.sunLight.shadow.mapSize.set(targetSize, targetSize);
      if (game.sunLight.shadow.map) {
        game.sunLight.shadow.map.dispose();
        game.sunLight.shadow.map = null;
      }
    }
  }
  if (game.postfx) {
    game.postfx.enabled = tier !== 'low';
  }
  game._perfParticleScale = tier === 'low' ? 0.45 : tier === 'mid' ? 0.75 : 1.0;
  game._visionConeFrameStep = tier === 'low' ? 4 : tier === 'mid' ? 3 : 2;
  return tier;
}

/** 注入暂停「设置」页内的极简多端与画质选项（2–4 字标签，无啰嗦说明） */
function injectPlatformSettingsUi(game) {
  const pane = document.getElementById('ptab-settings');
  if (!pane || document.getElementById('opt-perf-tier')) return;

  const prefs = game._platformPrefs;
  const makeSelectRow = (id, label, options, current) => {
    const row = document.createElement('label');
    row.className = 'opt-row';
    const optsHtml = options
      .map(([v, text]) => `<option value="${v}"${v === current ? ' selected' : ''}>${text}</option>`)
      .join('');
    row.innerHTML = `
      <span>${label}</span>
      <select id="${id}" style="background:#161e2b;color:#f8fafc;border:1px solid rgba(148,163,184,0.35);border-radius:6px;padding:4px 8px;font-size:12px;font-weight:700;">
        ${optsHtml}
      </select>
    `;
    return row;
  };

  const makeCheckRow = (id, label, checked) => {
    const row = document.createElement('label');
    row.className = 'opt-row';
    row.innerHTML = `<span>${label}</span><input id="${id}" type="checkbox"${checked ? ' checked' : ''} class="opt-switch">`;
    return row;
  };

  pane.appendChild(makeSelectRow('opt-platform-mode', '操控', [
    ['auto', '自动'],
    ['phone', '手机'],
    ['tablet', '平板'],
    ['desktop', '键鼠'],
  ], prefs.platformMode));

  pane.appendChild(makeSelectRow('opt-perf-tier', '画质', [
    ['auto', '自动'],
    ['low', '省电'],
    ['mid', '均衡'],
    ['high', '高画'],
  ], prefs.perfTier));

  pane.appendChild(makeCheckRow('opt-aim-assist', '辅瞄', prefs.aimAssist));
  pane.appendChild(makeCheckRow('opt-dedicated-fire', '开火键', prefs.dedicatedFire));

  document.getElementById('opt-platform-mode')?.addEventListener('change', e => {
    game.setPlatformMode?.(e.target.value);
  });
  document.getElementById('opt-perf-tier')?.addEventListener('change', e => {
    game.setPerfTier?.(e.target.value);
  });
  document.getElementById('opt-aim-assist')?.addEventListener('change', e => {
    game._platformPrefs.aimAssist = Boolean(e.target.checked);
    savePlatformPrefs(game._platformPrefs);
  });
  document.getElementById('opt-dedicated-fire')?.addEventListener('change', e => {
    game._platformPrefs.dedicatedFire = Boolean(e.target.checked);
    savePlatformPrefs(game._platformPrefs);
    game._syncTouchModeClasses?.();
  });
}

/** 轮询标准蓝牙手柄（Xbox / DualSense / Switch Pro）并无缝驱动全战术动作 */
function pollGamepadInput(game, dt) {
  if (typeof navigator.getGamepads !== 'function') return;
  const pads = navigator.getGamepads();
  let pad = null;
  for (let i = 0; i < (pads?.length || 0); i++) {
    if (pads[i]?.connected) { pad = pads[i]; break; }
  }
  const gp = game._gamepadState || (game._gamepadState = {
    connected: false,
    prevBtns: [],
    moveX: 0,
    moveZ: 0,
    aimActive: false,
    aimAngle: 0,
    firing: false,
    grenadeHolding: false,
  });

  if (!pad) {
    if (gp.connected) {
      gp.connected = false;
      gp.moveX = 0; gp.moveZ = 0; gp.aimActive = false; gp.firing = false;
    }
    return;
  }

  if (!gp.connected) {
    gp.connected = true;
    game.showRadioToast?.('手柄已连接', 1.8);
  }

  const dead = 0.17;
  const ax = v => (Math.abs(v || 0) < dead ? 0 : (v - Math.sign(v) * dead) / (1 - dead));
  gp.moveX = clamp(ax(pad.axes[0]), -1, 1);
  gp.moveZ = clamp(ax(pad.axes[1]), -1, 1);

  const rx = ax(pad.axes[2]);
  const rz = ax(pad.axes[3]);
  const rMag = Math.hypot(rx, rz);
  if (rMag > 0.18) {
    gp.aimActive = true;
    const rawAng = Math.atan2(rx, rz);
    const wCfg = game.currentWeaponCfg?.();
    gp.aimAngle = computeSoftAimAssist(game, rawAng, (wCfg?.maxRange || 20) + 2);
  } else {
    gp.aimActive = false;
  }

  const isDown = idx => Boolean(pad.buttons[idx]?.pressed || (pad.buttons[idx]?.value || 0) > 0.35);
  const justPressed = idx => isDown(idx) && !gp.prevBtns[idx];
  const justReleased = idx => !isDown(idx) && Boolean(gp.prevBtns[idx]);

  // Start (9) 暂停 / Back (8) 军械图鉴（全阶段有效）
  if (justPressed(9)) {
    game._togglePause?.();
  } else if (justPressed(8)) {
    game._toggleCodexModal?.();
  }

  if (game.phase === 'playing') {
    const p = game.player;
    // 右摇杆实时驱动世界准星坐标
    if (gp.aimActive && p) {
      const dist = 7.5;
      game.mouseWorld.set(p.x + Math.sin(gp.aimAngle) * dist, 0, p.z + Math.cos(gp.aimAngle) * dist);
      p.yaw = gp.aimAngle;
    }

    // RT (7) 开火；LT (6) 贴墙闪身探头
    const rt = isDown(7);
    const lt = isDown(6);
    if (lt && (p.action === 'COVER_HUG' || p.action === 'CORNER_READY') && p.cornerReady) {
      startCornerPeek(game, true, false);
    }
    gp.firing = rt;
    if (rt) {
      game.mouseDownL = true;
      const wCfg = game.currentWeaponCfg?.();
      if (wCfg && wCfg.actionType !== 'AUTO' && justPressed(7)) {
        game.tryFirePlayer?.();
      }
    } else if (justReleased(7)) {
      game.mouseDownL = false;
    }

    // A (0): 撑越或翻滚
    if (justPressed(0)) {
      const mLen = Math.hypot(gp.moveX, gp.moveZ);
      const dx = mLen > 0.15 ? gp.moveX / mLen : Math.sin(p.yaw);
      const dz = mLen > 0.15 ? gp.moveZ / mLen : Math.cos(p.yaw);
      if (probeLowCoverAhead(game, dx, dz)) {
        tryStartLowCoverVault(game, dx, dz);
      } else {
        game.triggerRoll?.();
      }
    }

    // B (1): 高速移动中滑铲，否则贴墙/脱离掩体
    if (justPressed(1)) {
      const speedNow = Math.hypot(p.vx || 0, p.vz || 0);
      if (speedNow > 2.4 && p.action === 'FREE') {
        tryStartTacticalSlide(game, gp.moveX, gp.moveZ);
      } else {
        toggleManualCover(game, gp.moveX, gp.moveZ);
      }
    }

    // X (2): 换弹 / 完美换弹
    if (justPressed(2)) {
      if (p.reloading) game.tryActiveReloadHit?.();
      else game.startReload?.();
    }

    // Y (3): 优先交互拾取，无交互则近战挥砍/暗杀
    if (justPressed(3)) {
      const hasPrompt = !document.getElementById('pickup-prompt')?.classList.contains('hidden');
      if (hasPrompt) game.tryInteractF?.();
      else game.triggerMelee?.(false);
    }

    // LB (4): 切换战术副具；RB (5): 按住预览/松手投掷
    if (justPressed(4)) {
      game.cycleGadget?.();
    }
    if (justPressed(5) && p.grenadeCount > 0) {
      gp.grenadeHolding = true;
      game.grenadeHolding = true;
      game.grenadeCharge = 0;
    } else if (justReleased(5) && gp.grenadeHolding) {
      gp.grenadeHolding = false;
      game.grenadeHolding = false;
      game.throwGrenade?.(game.grenadeCharge >= 0.22);
      game.grenadeCharge = 0;
    }

    // D-Pad 左(14)/右(15) 切枪；D-Pad 上(12) 切视野锥
    if (justPressed(14) || justPressed(15)) {
      const dir = justPressed(15) ? 1 : -1;
      for (let step = 1; step <= 5; step++) {
        const idx = (p.activeSlot + dir * step + 5) % 5;
        if (p.slots[idx]) { game.switchSlot?.(idx); break; }
      }
    }
    if (justPressed(12)) {
      game._toggleVisionCones?.();
    }
  } else if (game.phase === 'upgrade') {
    // 升级弹窗也支持手柄 X/A/B 选 1/2/3
    if (justPressed(2)) game.pendingBonusMode ? game.selectBingoBonus?.(0) : game.selectBaseUpgrade?.(0);
    else if (justPressed(0)) game.pendingBonusMode ? game.selectBingoBonus?.(1) : game.selectBaseUpgrade?.(1);
    else if (justPressed(1)) game.pendingBonusMode ? game.selectBingoBonus?.(2) : game.selectBaseUpgrade?.(2);
  }

  gp.prevBtns = pad.buttons.map((_, i) => isDown(i));
}

export function applyGamepadAndPerf(GameClass) {
  const proto = GameClass.prototype;
  if (proto._gamepadAndPerfPatched) return;
  proto._gamepadAndPerfPatched = true;

  const origInitThree = proto.initThree;
  const origBindUI = proto.bindUI;
  const origUpdateCamera = proto.updateCamera;
  const origStepSimulation = proto.stepSimulation;
  const origSpawnShell = proto.spawnShellCasing;
  const origExposeAgentHook = proto.exposeAgentHook;

  proto.initThree = function initThree(...args) {
    this._platformPrefs = loadPlatformPrefs();
    this._platformProfile = resolvePlatformProfile(this._platformPrefs.platformMode);
    const res = origInitThree.apply(this, args);
    applyPerfTierToEngine(this, this._platformPrefs.perfTier);
    return res;
  };

  proto._toggleVisionCones = function _toggleVisionCones() {
    this._alwaysShowVisionCones = !this._alwaysShowVisionCones;
    this.showRadioToast?.(this._alwaysShowVisionCones ? '视野锥：常驻' : '视野锥：智能', 1.4);
    for (const en of this.enemies || []) {
      if (en.alive && !en.cfg.isBoss) updateVisionConeVisual(this, en, Boolean(this._alwaysShowVisionCones));
    }
  };

  proto.setPerfTier = function setPerfTier(tier) {
    this._platformPrefs = this._platformPrefs || loadPlatformPrefs();
    this._platformPrefs.perfTier = ['auto', 'low', 'mid', 'high'].includes(tier) ? tier : 'auto';
    savePlatformPrefs(this._platformPrefs);
    const active = applyPerfTierToEngine(this, this._platformPrefs.perfTier);
    const sel = document.getElementById('opt-perf-tier');
    if (sel) sel.value = this._platformPrefs.perfTier;
    return active;
  };

  proto.setPlatformMode = function setPlatformMode(mode) {
    this._platformPrefs = this._platformPrefs || loadPlatformPrefs();
    this._platformPrefs.platformMode = ['auto', 'phone', 'tablet', 'desktop'].includes(mode) ? mode : 'auto';
    savePlatformPrefs(this._platformPrefs);
    this._platformProfile = resolvePlatformProfile(this._platformPrefs.platformMode);
    if (this._platformPrefs.perfTier === 'auto') {
      applyPerfTierToEngine(this, 'auto');
    }
    const sel = document.getElementById('opt-platform-mode');
    if (sel) sel.value = this._platformPrefs.platformMode;
    this._syncTouchModeClasses?.();
    return this._platformProfile;
  };

  proto.bindUI = function bindUI(...args) {
    this._platformPrefs = this._platformPrefs || loadPlatformPrefs();
    this._platformProfile = resolvePlatformProfile(this._platformPrefs.platformMode);
    origBindUI.apply(this, args);
    injectPlatformSettingsUi(this);
    window.addEventListener('resize', () => {
      this._platformProfile = resolvePlatformProfile(this._platformPrefs.platformMode);
      if (this._platformPrefs.perfTier === 'auto') applyPerfTierToEngine(this, 'auto');
      this._syncTouchModeClasses?.();
    });
  };

  // 响应式镜头 FOV & 抬高补偿（4:3 平板展宽横向视野，20:9 手机抬高避开拇指遮挡）
  proto.updateCamera = function updateCamera(dt) {
    origUpdateCamera.call(this, dt);
    if (!this.camera) return;
    const aspect = (window.innerWidth || 1280) / Math.max(1, window.innerHeight || 720);
    const prof = this._platformProfile || 'desktop';
    let extraFov = 0;
    let extraY = 0;
    let extraZ = 0;
    if (prof === 'tablet' || aspect < 1.48) {
      extraFov = clamp((1.62 - aspect) * 18, 0, 6);
      extraY = 1.6;
      extraZ = 0.8;
    } else if (prof === 'phone') {
      extraFov = 2.5;
      extraY = 2.2;
      extraZ = 1.4;
    }
    if (extraFov > 0 || extraY > 0) {
      this.camera.position.y += extraY;
      this.camera.position.z += extraZ;
      this.camera.fov += extraFov;
      this.camera.updateProjectionMatrix();
      this.camera.lookAt(this.camTarget.x, 0.5, this.camTarget.z);
    }
  };

  // 低画质档自动节流物理抛壳，降低移动 GPU DrawCall 峰值
  if (origSpawnShell) {
    proto.spawnShellCasing = function spawnShellCasing(...args) {
      if ((this._perfParticleScale ?? 1) < 0.6 && (this.tick % 2 === 1)) return;
      return origSpawnShell.apply(this, args);
    };
  }

  proto.stepSimulation = function stepSimulation(dt) {
    pollGamepadInput(this, dt);
    return origStepSimulation.call(this, dt);
  };

  proto.exposeAgentHook = function exposeAgentHook() {
    origExposeAgentHook.call(this);
    const hook = window.__omGame;
    if (!hook) return;

    const baseGetState = hook.getState;
    hook.getState = () => ({
      ...baseGetState(),
      platformProfile: this._platformProfile || 'desktop',
      perfTier: this._activePerfTier || 'high',
      gamepadConnected: Boolean(this._gamepadState?.connected),
    });

    const baseSendAction = hook.sendAction;
    hook.sendAction = action => {
      const t = action?.type || action?.name;
      if (t === 'setPlatformMode') {
        const prof = this.setPlatformMode(action.mode || 'auto');
        return { ok: true, platformProfile: prof };
      }
      if (t === 'setPerfTier') {
        const tier = this.setPerfTier(action.tier || 'auto');
        return { ok: true, perfTier: tier };
      }
      if (t === 'toggleVisionCones') {
        this._toggleVisionCones();
        return { ok: true, alwaysShowVisionCones: Boolean(this._alwaysShowVisionCones) };
      }
      return baseSendAction(action);
    };

    const baseRunSelfTests = hook.runSelfTests;
    if (baseRunSelfTests) {
      hook.runSelfTests = () => {
        const res = baseRunSelfTests();
        const prevTier = this._platformPrefs?.perfTier || 'auto';
        const tLow = this.setPerfTier('low');
        const lowOk = tLow === 'low' && (!this.postfx || this.postfx.enabled === false);
        const tHigh = this.setPerfTier('high');
        const highOk = tHigh === 'high' && (!this.postfx || this.postfx.enabled === true);
        this.setPerfTier(prevTier);

        let gpSafe = true;
        try { pollGamepadInput(this, 0.016); } catch { gpSafe = false; }

        return {
          ...res,
          perf_tier_switching_safe: Boolean(lowOk && highOk),
          gamepad_polling_safe: gpSafe,
        };
      };
    }
  };
}
