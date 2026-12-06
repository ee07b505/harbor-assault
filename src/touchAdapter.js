// 海港突击 · 手机与平板多端触控适配层（零侵入解耦）
// 1. 左浮移动摇杆（半推静步潜行 / 满推奔跑 / 靠墙 0.22s 自动贴墙）
// 2. 右瞄射摇杆（12.5° 软磁吸辅瞄 / 贴墙拖瞄自动闪身 / 自动连发 + 狙弩松手发射 / 可选独立开火键）
// 3. 4 枚情境拇指键（闪避撑越滑铲、智能拾取购买暗杀撬棍、副具拖投+短点切类、换弹完美QTE弧+滑切枪）
// 4. 手机/平板自适应安全区 HUD、竖屏旋转提示、右上角视野锥眼睛图标与完整 __omGame 回归自测
import { WEAPONS, TACTICAL_GADGETS } from './data.js';
import {
  probeNearestCoverSurface,
  probeLowCoverAhead,
  toggleManualCover,
  tryStartLowCoverVault,
  tryStartTacticalSlide,
  startCornerPeek,
  exitCoverHug,
} from './tacticalMoves.js';
import { computeSoftAimAssist } from './gamepadAndPerf.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function angleDiff(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function stepAngleToward(cur, target, maxStep) {
  const d = angleDiff(cur, target);
  if (Math.abs(d) <= maxStep) return target;
  return cur + Math.sign(d) * maxStep;
}

/** 将触控/手柄模拟的世界瞄准点投影回屏幕准星坐标，避免移动端准星滞留在底部触控按钮位置 */
function syncScreenCrosshairFromWorld(game) {
  if (!game?.camera || !game?.mouseWorld || !game?.mouseScreen) return;
  const v = game.mouseWorld.clone().project(game.camera);
  if (Number.isFinite(v.x) && Number.isFinite(v.y) && v.z >= -1 && v.z <= 1) {
    const w = Math.max(64, window.innerWidth || 1280);
    const h = Math.max(64, window.innerHeight || 720);
    game.mouseScreen.x = clamp((v.x * 0.5 + 0.5) * w, 24, w - 24);
    game.mouseScreen.y = clamp((-v.y * 0.5 + 0.5) * h, 24, h - 24);
  }
}

const RELEASE_FIRE_WEAPONS = new Set(['BasicCrossbow', 'M24', 'M79']);
const GADGET_SHORT_2 = { frag: '破片', smoke: '烟雾', flash: '震撼', molotov: '燃烧' };
const GADGET_CHAR_1 = { frag: '破', smoke: '烟', flash: '震', molotov: '燃' };

/** 注入触控样式、浮动双摇杆、4 枚情境拇指键与竖屏旋转提示（零修改 index.html / style.css） */
function ensureTouchDom() {
  if (!document.getElementById('touch-controls-style')) {
    const style = document.createElement('style');
    style.id = 'touch-controls-style';
    style.textContent = `
      body.platform-touch,
      body.platform-touch #game {
        touch-action: none !important;
        user-select: none !important;
        -webkit-user-select: none !important;
        -webkit-touch-callout: none !important;
        height: 100dvh;
      }

      /* 手机与平板端 HUD 避让：雷达左上移出左拇指区、平板 5 槽右上移出右拇指区、手机隐藏 5 槽改滑切 */
      body.platform-touch #hud-root .hud-bl-radar {
        bottom: auto !important;
        top: calc(74px + env(safe-area-inset-top, 0px)) !important;
        left: calc(10px + env(safe-area-inset-left, 0px)) !important;
        transform: scale(0.76);
        transform-origin: top left;
      }
      body.platform-tablet #hud-root .hud-bl-radar {
        transform: scale(0.84);
      }
      body.platform-phone #hud-root #slots-bar,
      body.platform-phone #hud-root .hud-br-weapons {
        display: none !important;
      }
      body.platform-phone #hud-root .hud-bc {
        bottom: calc(6px + env(safe-area-inset-bottom, 0px)) !important;
        transform: translateX(-50%) scale(0.82) !important;
        transform-origin: bottom center;
      }
      body.platform-tablet #hud-root .hud-bc {
        bottom: calc(8px + env(safe-area-inset-bottom, 0px)) !important;
        transform: translateX(-50%) scale(0.90) !important;
        transform-origin: bottom center;
      }
      body.platform-tablet #hud-root #slots-bar,
      body.platform-tablet #hud-root .hud-br-weapons {
        bottom: auto !important;
        top: calc(86px + env(safe-area-inset-top, 0px)) !important;
        right: calc(12px + env(safe-area-inset-right, 0px)) !important;
        transform: scale(0.84);
        transform-origin: top right;
      }
      body.platform-touch #pickup-prompt {
        bottom: auto !important;
        top: calc(56px + env(safe-area-inset-top, 0px)) !important;
      }
      body.platform-touch #hud-root .hud-tl {
        left: calc(10px + env(safe-area-inset-left, 0px)) !important;
        top: calc(8px + env(safe-area-inset-top, 0px)) !important;
      }
      body.platform-touch #hud-root .hud-tr {
        right: calc(10px + env(safe-area-inset-right, 0px)) !important;
        top: calc(8px + env(safe-area-inset-top, 0px)) !important;
      }

      #touch-layer {
        position: fixed; inset: 0; z-index: 28;
        pointer-events: none; display: none;
        font-family: system-ui, -apple-system, "PingFang SC", sans-serif;
      }
      body.platform-touch.phase-playing #touch-layer { display: block; }

      .touch-zone {
        position: absolute; top: 76px; bottom: 0;
        pointer-events: auto; touch-action: none;
      }
      #touch-left-zone {
        left: 0; width: 44%;
      }
      #touch-right-zone {
        right: 0; width: 56%;
      }

      /* 浮动摇杆视觉基底 */
      .tjoy-base {
        position: absolute; width: 112px; height: 112px; border-radius: 50%;
        margin-left: -56px; margin-top: -56px;
        background: rgba(12, 18, 28, 0.42);
        border: 2px solid rgba(226, 232, 240, 0.32);
        box-shadow: 0 0 18px rgba(0, 0, 0, 0.35);
        pointer-events: none; transition: opacity 0.14s ease;
        opacity: 0.42;
      }
      body.platform-tablet .tjoy-base {
        width: 126px; height: 126px; margin-left: -63px; margin-top: -63px;
      }
      .tjoy-base.active { opacity: 0.94; border-color: rgba(242, 169, 34, 0.85); }
      .tjoy-inner-ring {
        position: absolute; inset: 24%; border-radius: 50%;
        border: 1.5px dashed rgba(52, 211, 153, 0.52);
      }
      .tjoy-base.aim .tjoy-inner-ring {
        inset: 22%; border-color: rgba(242, 169, 34, 0.58);
      }
      .tjoy-base.firing { border-color: #f87171; box-shadow: 0 0 18px rgba(248, 113, 113, 0.45); }
      .tjoy-base.stealth { border-color: #34d399; }
      .tjoy-puck {
        position: absolute; left: 50%; top: 50%; width: 42px; height: 42px;
        margin-left: -21px; margin-top: -21px; border-radius: 50%;
        background: radial-gradient(circle at 35% 35%, #fcd34d, #d98212);
        border: 2px solid rgba(255, 255, 255, 0.72);
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.45);
      }
      .tjoy-base.stealth .tjoy-puck {
        background: radial-gradient(circle at 35% 35%, #6ee7b7, #059669);
      }
      .tjoy-tag {
        position: absolute; left: 50%; bottom: -20px; transform: translateX(-50%);
        font-size: 11px; font-weight: 800; color: rgba(248, 250, 252, 0.82);
        text-shadow: 0 1px 4px rgba(0, 0, 0, 0.85); white-space: nowrap;
      }

      /* 右手拇指弧线 4 枚情境按钮 */
      .tbtn {
        position: absolute; pointer-events: auto; touch-action: none;
        display: flex; flex-direction: column; align-items: center; justify-content: center;
        border-radius: 50%; color: #f8fafc; font-weight: 800;
        background: rgba(13, 20, 31, 0.78);
        border: 2px solid rgba(148, 163, 184, 0.48);
        box-shadow: 0 6px 16px rgba(0, 0, 0, 0.48);
        backdrop-filter: blur(4px);
        transition: transform 0.08s ease, border-color 0.12s ease, background 0.12s ease;
      }
      .tbtn:active, .tbtn.pressed { transform: scale(0.92); border-color: #fcd34d; }
      .tbtn-lbl { font-size: 12px; line-height: 1.05; letter-spacing: 0.3px; }
      .tbtn-sub { font-size: 10px; color: #cbd5e1; margin-top: 1px; font-weight: 700; }

      /* 闪避情境键（翻滚 / 撑越 / 滑铲） */
      #tb-dodge {
        width: 58px; height: 58px;
        right: calc(168px + env(safe-area-inset-right, 0px));
        bottom: calc(22px + env(safe-area-inset-bottom, 0px));
      }
      #tb-dodge.vault-ready { border-color: #38bdf8; background: rgba(12, 34, 52, 0.86); }
      #tb-dodge.cd { opacity: 0.56; }

      /* 智能主辅键（撬棍 / 暗杀 / 拾取 / 购买） */
      #tb-action {
        width: 58px; height: 58px;
        right: calc(158px + env(safe-area-inset-right, 0px));
        bottom: calc(92px + env(safe-area-inset-bottom, 0px));
      }
      #tb-action.ctx-loot {
        border-color: #fbbf24; background: rgba(48, 32, 8, 0.90); color: #fef08a;
        box-shadow: 0 0 16px rgba(251, 191, 36, 0.45);
      }
      #tb-action.ctx-assassinate {
        border-color: #f87171; background: rgba(54, 14, 18, 0.92); color: #fecaca;
        box-shadow: 0 0 16px rgba(248, 113, 113, 0.5);
      }

      /* 副具拖放键（按住拖投 / 短点切类） */
      #tb-gadget {
        width: 54px; height: 54px;
        right: calc(88px + env(safe-area-inset-right, 0px));
        bottom: calc(146px + env(safe-area-inset-bottom, 0px));
      }
      #tb-gadget.dragging { border-color: #fbbf24; background: rgba(54, 34, 8, 0.9); }
      #tb-gadget.empty { opacity: 0.45; }

      /* 换弹 + 完美换弹 QTE 弧 + 滑切武器键 */
      #tb-reload {
        width: 60px; height: 60px;
        right: calc(20px + env(safe-area-inset-right, 0px));
        bottom: calc(144px + env(safe-area-inset-bottom, 0px));
      }
      #tb-reload.reloading { border-color: rgba(56, 189, 248, 0.8); }
      #tb-reload.qte-sweet {
        border-color: #fcd34d; background: rgba(68, 45, 8, 0.95);
        box-shadow: 0 0 18px rgba(252, 211, 77, 0.65);
      }
      #tb-reload svg.qte-ring {
        position: absolute; inset: -3px; width: calc(100% + 6px); height: calc(100% + 6px);
        transform: rotate(-90deg); pointer-events: none;
      }

      /* 可选独立开火键（平板默认显示，手机可在设置中开启） */
      #tb-fire {
        width: 62px; height: 62px; display: none;
        right: calc(20px + env(safe-area-inset-right, 0px));
        bottom: calc(214px + env(safe-area-inset-bottom, 0px));
        border-color: rgba(248, 113, 113, 0.82);
        background: rgba(52, 16, 18, 0.82);
      }
      body.platform-tablet #tb-fire,
      body.dedicated-fire-on #tb-fire { display: flex; }

      /* 平板专属 4 副具一键直选微条 */
      #touch-tablet-gadgets {
        position: absolute; display: none; gap: 6px; pointer-events: auto;
        right: calc(152px + env(safe-area-inset-right, 0px));
        bottom: calc(162px + env(safe-area-inset-bottom, 0px));
      }
      body.platform-tablet #touch-tablet-gadgets { display: flex; }
      .tg-chip {
        width: 34px; height: 34px; border-radius: 8px;
        border: 1.5px solid rgba(148, 163, 184, 0.4);
        background: rgba(13, 20, 31, 0.82); color: #cbd5e1;
        font-size: 12px; font-weight: 800; cursor: pointer;
      }
      .tg-chip.active {
        border-color: #fbbf24; background: rgba(242, 169, 34, 0.24); color: #fef08a;
      }

      /* 平板专属更大间距，确保与 126px 摇杆基底零重叠 */
      body.platform-tablet #tb-dodge {
        right: calc(196px + env(safe-area-inset-right, 0px));
        bottom: calc(26px + env(safe-area-inset-bottom, 0px));
      }
      body.platform-tablet #tb-action {
        right: calc(188px + env(safe-area-inset-right, 0px));
        bottom: calc(102px + env(safe-area-inset-bottom, 0px));
      }
      body.platform-tablet #tb-gadget {
        right: calc(112px + env(safe-area-inset-right, 0px));
        bottom: calc(174px + env(safe-area-inset-bottom, 0px));
      }
      body.platform-tablet #tb-reload {
        right: calc(28px + env(safe-area-inset-right, 0px));
        bottom: calc(174px + env(safe-area-inset-bottom, 0px));
      }
      body.platform-tablet #tb-fire {
        right: calc(28px + env(safe-area-inset-right, 0px));
        bottom: calc(248px + env(safe-area-inset-bottom, 0px));
      }
      body.platform-tablet #touch-tablet-gadgets {
        right: calc(178px + env(safe-area-inset-right, 0px));
        bottom: calc(184px + env(safe-area-inset-bottom, 0px));
      }

      /* 竖屏旋转引导遮罩（仅手机竖屏且未手动忽略时出现） */
      #rotate-overlay {
        position: fixed; inset: 0; z-index: 90;
        display: none; flex-direction: column; align-items: center; justify-content: center; gap: 14px;
        background: rgba(7, 11, 18, 0.94); backdrop-filter: blur(8px);
        color: #f8fafc; font-family: system-ui, -apple-system, "PingFang SC", sans-serif;
      }
      #rotate-overlay.visible { display: flex; }
      .rot-title { font-size: 18px; font-weight: 800; letter-spacing: 0.6px; }
      .rot-skip {
        padding: 7px 18px; border-radius: 6px; border: 1px solid rgba(148, 163, 184, 0.45);
        background: rgba(30, 41, 59, 0.75); color: #e2e8f0; font-size: 13px; font-weight: 700;
      }
    `;
    document.head.appendChild(style);
  }

  let layer = document.getElementById('touch-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'touch-layer';
    layer.innerHTML = `
      <div id="touch-left-zone" class="touch-zone"></div>
      <div id="touch-right-zone" class="touch-zone"></div>

      <div id="tjoy-left" class="tjoy-base">
        <div class="tjoy-inner-ring"></div>
        <div id="tjoy-left-puck" class="tjoy-puck"></div>
        <span id="tjoy-left-tag" class="tjoy-tag">移动</span>
      </div>

      <div id="tjoy-right" class="tjoy-base aim">
        <div class="tjoy-inner-ring"></div>
        <div id="tjoy-right-puck" class="tjoy-puck"></div>
        <span id="tjoy-right-tag" class="tjoy-tag">瞄射</span>
      </div>

      <button type="button" id="tb-dodge" class="tbtn" aria-label="闪避">
        <span id="tb-dodge-lbl" class="tbtn-lbl">翻滚</span>
      </button>

      <button type="button" id="tb-action" class="tbtn" aria-label="交互近战">
        <span id="tb-action-lbl" class="tbtn-lbl">撬棍</span>
      </button>

      <button type="button" id="tb-gadget" class="tbtn" aria-label="战术副具">
        <span id="tb-gadget-lbl" class="tbtn-lbl">破片</span>
        <span id="tb-gadget-cnt" class="tbtn-sub">×2</span>
      </button>

      <button type="button" id="tb-reload" class="tbtn" aria-label="换弹与滑切">
        <svg class="qte-ring" viewBox="0 0 66 66">
          <circle id="qte-sweet-arc" cx="33" cy="33" r="30" fill="none" stroke="rgba(252,211,77,0.85)" stroke-width="4" stroke-dasharray="0 190" opacity="0"/>
          <circle id="qte-prog-arc" cx="33" cy="33" r="30" fill="none" stroke="#38bdf8" stroke-width="3" stroke-dasharray="0 190" opacity="0"/>
        </svg>
        <span id="tb-reload-lbl" class="tbtn-lbl">换弹</span>
        <span id="tb-reload-sub" class="tbtn-sub">⇄切枪</span>
      </button>

      <button type="button" id="tb-fire" class="tbtn" aria-label="开火">
        <span class="tbtn-lbl">开火</span>
      </button>

      <div id="touch-tablet-gadgets" aria-label="快捷副具">
        <button type="button" class="tg-chip" data-tg="frag">${GADGET_CHAR_1.frag}</button>
        <button type="button" class="tg-chip" data-tg="smoke">${GADGET_CHAR_1.smoke}</button>
        <button type="button" class="tg-chip" data-tg="flash">${GADGET_CHAR_1.flash}</button>
        <button type="button" class="tg-chip" data-tg="molotov">${GADGET_CHAR_1.molotov}</button>
      </div>
    `;
    document.body.appendChild(layer);
  }

  let rot = document.getElementById('rotate-overlay');
  if (!rot) {
    rot = document.createElement('div');
    rot.id = 'rotate-overlay';
    rot.innerHTML = `
      <svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="#f2a922" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <rect x="8" y="14" width="32" height="20" rx="4"/>
        <path d="M36 22v4M16 10a10 10 0 0 1 16 0"/>
      </svg>
      <div class="rot-title">横屏游玩</div>
      <button type="button" id="rotate-dismiss-btn" class="rot-skip">继续</button>
    `;
    document.body.appendChild(rot);
  }
  return { layer, rot };
}

/** 在右上角 HUD 插入紧凑的视野锥开关按钮（眼睛图标，三端均可用） */
function ensureHudVisionButton(game) {
  if (document.getElementById('btn-vision')) return;
  const actions = document.querySelector('#hud-root .util-btns') || document.getElementById('btn-codex')?.parentElement;
  if (!actions) return;
  const btn = document.createElement('button');
  btn.id = 'btn-vision';
  btn.type = 'button';
  btn.className = document.getElementById('btn-help')?.className || 'icon-btn';
  btn.title = '视野锥 (V)';
  btn.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
  btn.addEventListener('click', () => {
    game.audio?.playUiClick?.();
    game._toggleVisionCones?.();
  });
  const codexBtn = document.getElementById('btn-codex');
  if (codexBtn) actions.insertBefore(btn, codexBtn);
  else actions.appendChild(btn);
}

/** 将左右摇杆归位到默认静止锚点 */
function resetJoystickAnchorPos(game) {
  const w = window.innerWidth || 1280;
  const h = window.innerHeight || 720;
  const isTablet = game._platformProfile === 'tablet';
  const leftEl = document.getElementById('tjoy-left');
  const rightEl = document.getElementById('tjoy-right');
  const lX = isTablet ? 116 : 96;
  const lY = h - (isTablet ? 112 : 92);
  const rX = w - (isTablet ? 108 : 88);
  const rY = h - (isTablet ? 98 : 78);
  if (leftEl && !game._touchState?.left.active) {
    leftEl.style.left = `${lX}px`;
    leftEl.style.top = `${lY}px`;
  }
  if (rightEl && !game._touchState?.right.active) {
    rightEl.style.left = `${rX}px`;
    rightEl.style.top = `${rY}px`;
  }
}

/** 扫描当前最优先的智能交互情境（拾取 / 购买 / 信标 / 暗杀 / 撬棍） */
function evaluateActionContext(game) {
  const p = game.player;
  if (!p || game.phase !== 'playing') return { mode: 'melee', label: '撬棍' };

  for (const st of game.marketStalls || []) {
    if (!st.purchased && Math.hypot(st.worldX - p.x, st.worldZ - p.z) < 2.75) {
      return { mode: 'interact', label: '购买', css: 'ctx-loot' };
    }
  }
  for (const rb of game.rescueBeacons || []) {
    if (!rb.active && !rb.completed && Math.hypot(rb.worldX - p.x, rb.worldZ - p.z) < 2.9) {
      return { mode: 'interact', label: '信标', css: 'ctx-loot' };
    }
  }
  for (const lb of game.lootboxes || []) {
    if (!lb.opened && Math.hypot(lb.x - p.x, lb.z - p.z) < 2.7) {
      return { mode: 'interact', label: '开箱', css: 'ctx-loot' };
    }
  }
  for (const pk of game.pickups || []) {
    if (!pk.collected && pk.kind === 'weapon' && Math.hypot(pk.x - p.x, pk.z - p.z) < 2.7) {
      return { mode: 'interact', label: '拾取', css: 'ctx-loot' };
    }
  }
  for (const e of game.enemies || []) {
    if (!e.alive || e.cfg.isBoss || e.roomIndex !== game.activeRoomIndex) continue;
    if (e.aiState <= 1 && Math.hypot(e.x - p.x, e.z - p.z) < 3.05) {
      return { mode: 'assassinate', label: '暗杀', css: 'ctx-assassinate' };
    }
  }
  return { mode: 'melee', label: '撬棍', css: '' };
}

/** 循环切换已装备的枪械槽位（手机滑切手势专用） */
function cycleEquippedWeapon(game, dir = 1) {
  const p = game.player;
  if (!p?.slots) return;
  for (let step = 1; step <= 4; step++) {
    const idx = (p.activeSlot + dir * step + 4) % 4;
    if (p.slots[idx]) {
      game.switchSlot?.(idx);
      return;
    }
  }
}

export function applyTouchControls(GameClass) {
  const proto = GameClass.prototype;
  if (proto._touchControlsPatched) return;
  proto._touchControlsPatched = true;

  const origBindUI = proto.bindUI;
  const origLoadZone = proto.loadZone;
  const origUpdateMouseWorld = proto.updateMouseWorld;
  const origUpdatePlayer = proto.updatePlayer;
  const origDrawCrosshair = proto.drawCrosshair;
  const origSyncVisuals = proto.syncVisuals;
  const origExposeAgentHook = proto.exposeAgentHook;

  // 开局、重开与切换战区时：默认朝向正北推进方向 (Math.PI)，绝不因点击底部开始按钮而朝正下方瞅
  if (origLoadZone) {
    proto.loadZone = function loadZone(...args) {
      const res = origLoadZone.apply(this, args);
      const ts = this._touchState;
      if (ts) {
        ts.aimYaw = Math.PI;
        ts.right.angle = Math.PI;
        ts.threatHoldTimer = 0;
        ts.southBacktrackSec = 0;
      }
      this._desktopMouseActiveInPlay = false;
      if (this.player) {
        this.player.yaw = Math.PI;
        this.mouseWorld?.set?.(this.player.x, 0, this.player.z - 7.8);
        syncScreenCrosshairFromWorld(this);
      }
      return res;
    };
  }

  proto._syncTouchModeClasses = function _syncTouchModeClasses() {
    const prof = this._platformProfile || 'desktop';
    const isTouch = prof === 'phone' || prof === 'tablet';
    document.body.classList.toggle('platform-touch', isTouch);
    document.body.classList.toggle('platform-phone', prof === 'phone');
    document.body.classList.toggle('platform-tablet', prof === 'tablet');
    document.body.classList.toggle('dedicated-fire-on', Boolean(this._platformPrefs?.dedicatedFire));

    const rot = document.getElementById('rotate-overlay');
    if (rot) {
      const portraitPhone = prof === 'phone' && (window.innerHeight > window.innerWidth) && !this._rotateDismissed;
      rot.classList.toggle('visible', portraitPhone);
    }
    resetJoystickAnchorPos(this);
  };

  proto.bindUI = function bindUI(...args) {
    origBindUI.apply(this, args);
    ensureTouchDom();
    ensureHudVisionButton(this);

    const ts = this._touchState || (this._touchState = {
      left: { active: false, pointerId: null, originX: 0, originY: 0, dx: 0, dz: 0, mag: 0, wallPushSec: 0 },
      right: { active: false, pointerId: null, originX: 0, originY: 0, angle: Math.PI, mag: 0, firing: false, releaseReady: false },
      gadgetDrag: { active: false, pointerId: null, startX: 0, startY: 0, startTime: 0, dragging: false, tx: 0, tz: 0, cancelled: false },
      dodgeHold: { pointerId: null, timer: null, slid: false },
      reloadSwipe: { pointerId: null, startX: 0, startY: 0, swiped: false },
      dedicatedFireDown: false,
      actionCtx: { mode: 'melee', label: '撬棍', css: '' },
      aimYaw: Math.PI,
      threatHoldTimer: 0,
      southBacktrackSec: 0,
      hasUsedTouchAim: false,
    });

    // 首次触摸自动解锁移动端 Web Audio，并区分真实桌面鼠标移动与移动端触控合成事件
    window.addEventListener('pointerdown', e => {
      this.audio?.unlock?.();
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        this._lastTouchPointerTs = performance.now();
      }
    }, { passive: true });
    window.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        this._lastTouchPointerTs = performance.now();
        return;
      }
      if (
        e.pointerType === 'mouse' &&
        this.phase === 'playing' &&
        (this._platformProfile || 'desktop') === 'desktop' &&
        performance.now() - (this._lastTouchPointerTs || 0) > 650
      ) {
        this._desktopMouseActiveInPlay = true;
        ts.hasUsedTouchAim = false;
      }
    }, { passive: true });
    window.addEventListener('mousemove', () => {
      if (
        this.phase === 'playing' &&
        (this._platformProfile || 'desktop') === 'desktop' &&
        performance.now() - (this._lastTouchPointerTs || 0) > 650
      ) {
        this._desktopMouseActiveInPlay = true;
        ts.hasUsedTouchAim = false;
      }
    }, { passive: true });

    document.getElementById('rotate-dismiss-btn')?.addEventListener('click', () => {
      this._rotateDismissed = true;
      this._syncTouchModeClasses();
    });

    const maxR = () => (this._platformProfile === 'tablet' ? 60 : 52);

    // === 1. 左半屏浮动移动摇杆 ===
    const leftZone = document.getElementById('touch-left-zone');
    const leftBase = document.getElementById('tjoy-left');
    const leftPuck = document.getElementById('tjoy-left-puck');
    const leftTag = document.getElementById('tjoy-left-tag');

    const updateLeftVisual = () => {
      const L = ts.left;
      const r = maxR();
      leftBase?.classList.toggle('active', L.active);
      leftBase?.classList.toggle('stealth', L.active && L.mag > 0.08 && L.mag < 0.48);
      if (leftPuck) {
        leftPuck.style.transform = L.active ? `translate(${(L.dx * r).toFixed(1)}px, ${(L.dz * r).toFixed(1)}px)` : 'translate(0px, 0px)';
      }
      if (leftTag) {
        leftTag.textContent = L.active && L.mag > 0.08 && L.mag < 0.48 ? '静步' : '移动';
      }
    };

    leftZone?.addEventListener('pointerdown', e => {
      if (this.phase !== 'playing' || ts.left.active) return;
      e.preventDefault();
      leftZone.setPointerCapture?.(e.pointerId);
      ts.left.active = true;
      ts.left.pointerId = e.pointerId;
      ts.left.originX = e.clientX;
      ts.left.originY = e.clientY;
      ts.left.dx = 0; ts.left.dz = 0; ts.left.mag = 0; ts.left.wallPushSec = 0;
      if (leftBase) {
        leftBase.style.left = `${e.clientX}px`;
        leftBase.style.top = `${e.clientY}px`;
      }
      updateLeftVisual();
    });

    leftZone?.addEventListener('pointermove', e => {
      if (!ts.left.active || e.pointerId !== ts.left.pointerId) return;
      e.preventDefault();
      const r = maxR();
      const vx = e.clientX - ts.left.originX;
      const vy = e.clientY - ts.left.originY;
      const d = Math.hypot(vx, vy);
      const clamped = Math.min(d, r);
      ts.left.mag = clamped / r;
      ts.left.dx = d > 1 ? (vx / d) * ts.left.mag : 0;
      ts.left.dz = d > 1 ? (vy / d) * ts.left.mag : 0;
      updateLeftVisual();
    });

    const endLeft = e => {
      if (!ts.left.active || e.pointerId !== ts.left.pointerId) return;
      ts.left.active = false;
      ts.left.pointerId = null;
      ts.left.dx = 0; ts.left.dz = 0; ts.left.mag = 0; ts.left.wallPushSec = 0;
      updateLeftVisual();
      resetJoystickAnchorPos(this);
    };
    leftZone?.addEventListener('pointerup', endLeft);
    leftZone?.addEventListener('pointercancel', endLeft);

    // === 2. 右半屏瞄准开火摇杆（自动连发 + 狙弩松手发射 + 贴墙自动闪身） ===
    const rightZone = document.getElementById('touch-right-zone');
    const rightBase = document.getElementById('tjoy-right');
    const rightPuck = document.getElementById('tjoy-right-puck');
    const rightTag = document.getElementById('tjoy-right-tag');

    const updateRightVisual = (vx = 0, vy = 0) => {
      const R = ts.right;
      rightBase?.classList.toggle('active', R.active);
      rightBase?.classList.toggle('firing', R.active && R.firing);
      if (rightPuck) {
        rightPuck.style.transform = R.active ? `translate(${vx.toFixed(1)}px, ${vy.toFixed(1)}px)` : 'translate(0px, 0px)';
      }
      if (rightTag) {
        const wId = this.currentWeaponCfg?.()?.id;
        rightTag.textContent = R.active && RELEASE_FIRE_WEAPONS.has(wId)
          ? (R.mag >= 0.32 ? '松手发射' : '取消')
          : (R.firing ? '开火' : '瞄射');
      }
    };

    rightZone?.addEventListener('pointerdown', e => {
      if (this.phase !== 'playing' || ts.right.active) return;
      e.preventDefault();
      rightZone.setPointerCapture?.(e.pointerId);
      const keepYaw = Number.isFinite(ts.aimYaw) ? ts.aimYaw : (Number.isFinite(this.player?.yaw) ? this.player.yaw : Math.PI);
      ts.right.active = true;
      ts.right.pointerId = e.pointerId;
      ts.right.originX = e.clientX;
      ts.right.originY = e.clientY;
      ts.right.angle = keepYaw;
      ts.right.mag = 0;
      ts.right.firing = false;
      ts.right.releaseReady = false;
      ts.hasUsedTouchAim = true;
      ts.southBacktrackSec = 0;
      if (rightBase) {
        rightBase.style.left = `${e.clientX}px`;
        rightBase.style.top = `${e.clientY}px`;
      }
      updateRightVisual(0, 0);
    });

    rightZone?.addEventListener('pointermove', e => {
      if (!ts.right.active || e.pointerId !== ts.right.pointerId) return;
      e.preventDefault();
      const r = maxR();
      const vx = e.clientX - ts.right.originX;
      const vy = e.clientY - ts.right.originY;
      const d = Math.hypot(vx, vy);
      const clamped = Math.min(d, r);
      const mag = clamped / r;
      ts.right.mag = mag;
      if (d > 4) {
        const rawAng = Math.atan2(vx, vy);
        const wCfg = this.currentWeaponCfg?.();
        ts.right.angle = computeSoftAimAssist(this, rawAng, (wCfg?.maxRange || 20) + 2);
        ts.aimYaw = ts.right.angle;
        ts.threatHoldTimer = Math.max(ts.threatHoldTimer || 0, 2.8);
        ts.southBacktrackSec = 0;
      }
      const wCfg = this.currentWeaponCfg?.();
      const isReleaseWpn = wCfg && RELEASE_FIRE_WEAPONS.has(wCfg.id);
      if (isReleaseWpn) {
        ts.right.releaseReady = mag >= 0.32;
        ts.right.firing = false;
      } else {
        ts.right.releaseReady = false;
        ts.right.firing = mag >= 0.55;
      }
      if (ts.right.firing) {
        ts.threatHoldTimer = Math.max(ts.threatHoldTimer || 0, 3.2);
      }
      const cx = d > 1 ? (vx / d) * clamped : 0;
      const cy = d > 1 ? (vy / d) * clamped : 0;
      updateRightVisual(cx, cy);
    });

    const endRight = e => {
      if (!ts.right.active || e.pointerId !== ts.right.pointerId) return;
      const wasFiring = Boolean(ts.right.firing);
      const shouldReleaseShot = ts.right.releaseReady && this.phase === 'playing';
      const releaseAngle = Number.isFinite(ts.right.angle) ? ts.right.angle : (Number.isFinite(ts.aimYaw) ? ts.aimYaw : Math.PI);
      ts.aimYaw = releaseAngle;
      ts.right.angle = releaseAngle;
      ts.threatHoldTimer = Math.max(ts.threatHoldTimer || 0, (wasFiring || shouldReleaseShot) ? 3.2 : 2.2);
      ts.southBacktrackSec = 0;
      ts.right.active = false;
      ts.right.pointerId = null;
      ts.right.mag = 0;
      ts.right.firing = false;
      ts.right.releaseReady = false;
      if (!ts.dedicatedFireDown) this.mouseDownL = false;
      if (shouldReleaseShot && this.player) {
        this.player.yaw = releaseAngle;
        this.mouseWorld.set(this.player.x + Math.sin(releaseAngle) * 7.8, 0, this.player.z + Math.cos(releaseAngle) * 7.8);
        this.tryFirePlayer?.();
      }
      updateRightVisual(0, 0);
      resetJoystickAnchorPos(this);
    };
    rightZone?.addEventListener('pointerup', endRight);
    rightZone?.addEventListener('pointercancel', endRight);

    // === 3. 闪避情境键（翻滚 / 撑越 / 长按滑铲） ===
    const dodgeBtn = document.getElementById('tb-dodge');
    dodgeBtn?.addEventListener('pointerdown', e => {
      if (this.phase !== 'playing') return;
      e.preventDefault(); e.stopPropagation();
      dodgeBtn.classList.add('pressed');
      ts.dodgeHold.pointerId = e.pointerId;
      ts.dodgeHold.slid = false;
      clearTimeout(ts.dodgeHold.timer);
      ts.dodgeHold.timer = setTimeout(() => {
        if (ts.dodgeHold.pointerId !== e.pointerId || this.phase !== 'playing') return;
        const speedNow = Math.hypot(this.player.vx || 0, this.player.vz || 0);
        if (speedNow > 1.8 && this.player.action === 'FREE') {
          const dx = ts.left.mag > 0.15 ? ts.left.dx : Math.sin(this.player.yaw);
          const dz = ts.left.mag > 0.15 ? ts.left.dz : Math.cos(this.player.yaw);
          tryStartTacticalSlide(this, dx, dz);
          ts.dodgeHold.slid = true;
        }
      }, 175);
    });
    const endDodge = e => {
      if (ts.dodgeHold.pointerId !== e.pointerId) return;
      e.preventDefault(); e.stopPropagation();
      dodgeBtn?.classList.remove('pressed');
      clearTimeout(ts.dodgeHold.timer);
      ts.dodgeHold.pointerId = null;
      if (ts.dodgeHold.slid || this.phase !== 'playing') return;
      const p = this.player;
      const dx = ts.left.mag > 0.15 ? ts.left.dx : Math.sin(p.yaw);
      const dz = ts.left.mag > 0.15 ? ts.left.dz : Math.cos(p.yaw);
      if (probeLowCoverAhead(this, dx, dz)) {
        tryStartLowCoverVault(this, dx, dz);
      } else if (p.action === 'COVER_HUG' && p.coverKind === 'high') {
        exitCoverHug(this);
      } else {
        this.triggerRoll?.();
      }
    };
    dodgeBtn?.addEventListener('pointerup', endDodge);
    dodgeBtn?.addEventListener('pointercancel', endDodge);

    // === 4. 智能主辅键（拾取 / 购买 / 信标 / 暗杀 / 撬棍） ===
    const actionBtn = document.getElementById('tb-action');
    actionBtn?.addEventListener('pointerdown', e => {
      if (this.phase !== 'playing') return;
      e.preventDefault(); e.stopPropagation();
      actionBtn.classList.add('pressed');
      const ctx = evaluateActionContext(this);
      if (ctx.mode === 'interact') this.tryInteractF?.();
      else if (ctx.mode === 'assassinate') this.triggerMelee?.(true);
      else this.triggerMelee?.(false);
    });
    const endAction = () => actionBtn?.classList.remove('pressed');
    actionBtn?.addEventListener('pointerup', endAction);
    actionBtn?.addEventListener('pointercancel', endAction);

    // === 5. 副具拖放键（按住拖投 / 短点切换 4 种副具） ===
    const gadgetBtn = document.getElementById('tb-gadget');
    gadgetBtn?.addEventListener('pointerdown', e => {
      if (this.phase !== 'playing') return;
      e.preventDefault(); e.stopPropagation();
      gadgetBtn.setPointerCapture?.(e.pointerId);
      gadgetBtn.classList.add('pressed');
      ts.gadgetDrag = {
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startTime: performance.now(),
        dragging: false,
        tx: this.player.x,
        tz: this.player.z,
        cancelled: false,
      };
    });
    gadgetBtn?.addEventListener('pointermove', e => {
      const g = ts.gadgetDrag;
      if (!g.active || e.pointerId !== g.pointerId) return;
      e.preventDefault(); e.stopPropagation();
      const vx = e.clientX - g.startX;
      const vy = e.clientY - g.startY;
      const d = Math.hypot(vx, vy);
      if (d >= 18 && this.player.grenadeCount > 0) {
        g.dragging = true;
        g.cancelled = false;
        gadgetBtn.classList.add('dragging');
        const throwDist = clamp((d / 95) * 13.5, 2.4, 13.8);
        const ang = Math.atan2(vx, vy);
        g.tx = this.player.x + Math.sin(ang) * throwDist;
        g.tz = this.player.z + Math.cos(ang) * throwDist;
        ts.aimYaw = ang;
        ts.right.angle = ang;
        ts.threatHoldTimer = Math.max(ts.threatHoldTimer || 0, 2.0);
        ts.hasUsedTouchAim = true;
        this.mouseWorld.set(g.tx, 0, g.tz);
        this.grenadeHolding = true;
        this.grenadeCharge = clamp(d / 75, 0.15, 1.0);
      } else if (g.dragging && d < 14) {
        g.cancelled = true;
        this.grenadeHolding = false;
      }
    });
    const endGadget = e => {
      const g = ts.gadgetDrag;
      if (!g.active || e.pointerId !== g.pointerId) return;
      e.preventDefault(); e.stopPropagation();
      gadgetBtn?.classList.remove('pressed', 'dragging');
      g.active = false;
      g.pointerId = null;
      this.grenadeHolding = false;
      if (g.dragging) {
        if (!g.cancelled && this.player.grenadeCount > 0) {
          this.throwGrenade?.(this.grenadeCharge >= 0.25, g.tx, g.tz);
        }
        this.grenadeCharge = 0;
      } else if (performance.now() - g.startTime < 280) {
        this.cycleGadget?.();
      }
    };
    gadgetBtn?.addEventListener('pointerup', endGadget);
    gadgetBtn?.addEventListener('pointercancel', endGadget);

    // 平板快捷 4 副具直点条
    document.querySelectorAll('#touch-tablet-gadgets .tg-chip').forEach(btn => {
      btn.addEventListener('pointerdown', e => {
        e.preventDefault(); e.stopPropagation();
        if (this.phase !== 'playing') return;
        const gId = btn.dataset.tg;
        if (TACTICAL_GADGETS[gId] && this.player) {
          this.player.activeGadget = gId;
          this.audio?.playUiClick?.();
          this.updateHUD?.();
        }
      });
    });

    // === 6. 换弹 / 完美换弹 QTE + 左右滑切武器 ===
    const reloadBtn = document.getElementById('tb-reload');
    reloadBtn?.addEventListener('pointerdown', e => {
      if (this.phase !== 'playing') return;
      e.preventDefault(); e.stopPropagation();
      reloadBtn.setPointerCapture?.(e.pointerId);
      reloadBtn.classList.add('pressed');
      ts.reloadSwipe = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, swiped: false };
    });
    reloadBtn?.addEventListener('pointermove', e => {
      const sw = ts.reloadSwipe;
      if (sw.pointerId !== e.pointerId || sw.swiped) return;
      const dx = e.clientX - sw.startX;
      if (Math.abs(dx) >= 28) {
        sw.swiped = true;
        cycleEquippedWeapon(this, dx > 0 ? 1 : -1);
        this.audio?.playUiClick?.();
      }
    });
    const endReload = e => {
      const sw = ts.reloadSwipe;
      if (sw.pointerId !== e.pointerId) return;
      e.preventDefault(); e.stopPropagation();
      reloadBtn?.classList.remove('pressed');
      sw.pointerId = null;
      if (sw.swiped || this.phase !== 'playing') return;
      if (this.player.reloading) this.tryActiveReloadHit?.();
      else this.startReload?.();
    };
    reloadBtn?.addEventListener('pointerup', endReload);
    reloadBtn?.addEventListener('pointercancel', endReload);

    // === 7. 可选独立开火键（平板默认启用，四指玩家利器） ===
    const fireBtn = document.getElementById('tb-fire');
    fireBtn?.addEventListener('pointerdown', e => {
      if (this.phase !== 'playing') return;
      e.preventDefault(); e.stopPropagation();
      fireBtn.classList.add('pressed');
      ts.dedicatedFireDown = true;
      ts.hasUsedTouchAim = true;
      ts.threatHoldTimer = Math.max(ts.threatHoldTimer || 0, 3.2);
      this.mouseDownL = true;
      const wCfg = this.currentWeaponCfg?.();
      if (wCfg && wCfg.actionType !== 'AUTO') this.tryFirePlayer?.();
    });
    const endFire = e => {
      e.preventDefault(); e.stopPropagation();
      fireBtn?.classList.remove('pressed');
      ts.dedicatedFireDown = false;
      if (!ts.right.firing) this.mouseDownL = false;
    };
    fireBtn?.addEventListener('pointerup', endFire);
    fireBtn?.addEventListener('pointercancel', endFire);

    this._syncTouchModeClasses();
  };

  // 触控右摇杆 / 手柄右摇杆 / 副具拖拽 / 移动端松手后戒备朝向保留：彻底杜绝松手或开局被底部触控坐标拽往正下方
  proto.updateMouseWorld = function updateMouseWorld() {
    const ts = this._touchState;
    const gp = this._gamepadState;
    const p = this.player;
    const isTouchProfile = this._platformProfile === 'phone' || this._platformProfile === 'tablet';

    if (ts?.gadgetDrag?.active && ts.gadgetDrag.dragging) {
      this.mouseWorld.set(ts.gadgetDrag.tx, 0, ts.gadgetDrag.tz);
      return;
    }
    if (ts?.right?.active && p) {
      const ang = Number.isFinite(ts.right.angle) ? ts.right.angle : (Number.isFinite(ts.aimYaw) ? ts.aimYaw : Math.PI);
      const dist = 7.8;
      this.mouseWorld.set(p.x + Math.sin(ang) * dist, 0, p.z + Math.cos(ang) * dist);
      syncScreenCrosshairFromWorld(this);
      return;
    }
    if (gp?.aimActive && p) {
      const dist = 7.8;
      this.mouseWorld.set(p.x + Math.sin(gp.aimAngle) * dist, 0, p.z + Math.cos(gp.aimAngle) * dist);
      if (ts) {
        ts.aimYaw = gp.aimAngle;
        ts.right.angle = gp.aimAngle;
        ts.threatHoldTimer = Math.max(ts.threatHoldTimer || 0, 2.8);
      }
      syncScreenCrosshairFromWorld(this);
      return;
    }
    const useRetainedAim = Boolean(
      p && ts && (
        isTouchProfile ||
        ts.hasUsedTouchAim ||
        gp?.connected ||
        !this._desktopMouseActiveInPlay
      )
    );
    if (useRetainedAim) {
      const ang = Number.isFinite(ts.aimYaw) ? ts.aimYaw : Math.PI;
      const dist = 7.8;
      this.mouseWorld.set(p.x + Math.sin(ang) * dist, 0, p.z + Math.cos(ang) * dist);
      syncScreenCrosshairFromWorld(this);
      return;
    }
    return origUpdateMouseWorld.call(this);
  };

  // 接入 360° 模拟摇杆移动、静步潜行、靠墙自动贴墙与拖瞄自动闪身
  proto.updatePlayer = function updatePlayer(dt) {
    const ts = this._touchState;
    const gp = this._gamepadState;
    const p = this.player;

    let analogX = 0, analogZ = 0, analogMag = 0;
    if (ts?.left?.active && ts.left.mag > 0.08) {
      analogX = ts.left.dx;
      analogZ = ts.left.dz;
      analogMag = ts.left.mag;
    } else if (gp?.connected && Math.hypot(gp.moveX, gp.moveZ) > 0.1) {
      analogX = gp.moveX;
      analogZ = gp.moveZ;
      analogMag = Math.min(1, Math.hypot(analogX, analogZ));
    }

    // 右摇杆自动贴墙闪身探头 + 半自动/全自动连射驱动
    if (ts?.right?.active && p && this.phase === 'playing') {
      if ((p.action === 'COVER_HUG' || p.action === 'CORNER_READY') && p.cornerReady && ts.right.mag >= 0.34) {
        startCornerPeek(this, true, false);
      }
      if (ts.right.firing) {
        this.mouseDownL = true;
        const wCfg = this.currentWeaponCfg?.();
        if (wCfg && wCfg.actionType !== 'AUTO' && p.fireCooldown <= 0 && !p.reloading) {
          this.tryFirePlayer?.();
        }
      } else if (!ts.dedicatedFireDown) {
        this.mouseDownL = false;
      }
    }

    // 战术戒备朝向保持：射击松手后抽身依然警惕盯防威胁方向，前进推进时平滑保留前方视野
    const isTouchProfile = this._platformProfile === 'phone' || this._platformProfile === 'tablet';
    const useRetainedAimMode = Boolean(
      p && ts && this.phase === 'playing' && (
        isTouchProfile || ts.hasUsedTouchAim || gp?.connected || !this._desktopMouseActiveInPlay
      )
    );
    if (useRetainedAimMode && !ts.right.active && !gp?.aimActive && !ts.gadgetDrag?.dragging) {
      const activeRoom = this.layout?.rooms?.[this.activeRoomIndex];
      const hasRoomThreat = Boolean(
        activeRoom && (activeRoom.isCombatRoom || activeRoom.isBossRoom) && activeRoom.state === 'LOCKED' &&
        (this.enemies || []).some(e => e.alive && e.roomIndex === this.activeRoomIndex)
      );

      if (ts.right.firing || ts.dedicatedFireDown || gp?.firing) {
        ts.threatHoldTimer = Math.max(ts.threatHoldTimer || 0, 3.2);
      } else if ((ts.threatHoldTimer || 0) > 0) {
        const advancingClear = !hasRoomThreat && analogMag > 0.22 && analogZ < -0.35;
        ts.threatHoldTimer = Math.max(0, ts.threatHoldTimer - dt * (advancingClear ? 6.0 : 1.0));
      }

      if (analogMag > 0.16 && p.action === 'FREE') {
        const normLen = Math.hypot(analogX, analogZ) || 1;
        const mx = analogX / normLen;
        const mz = analogZ / normLen;
        const moveAng = Math.atan2(mx, mz);
        const curAim = Number.isFinite(ts.aimYaw) ? ts.aimYaw : Math.PI;
        const moveDotAim = mx * Math.sin(curAim) + mz * Math.cos(curAim);
        const isPullingBack = moveDotAim < -0.20 || mz > 0.35;

        if ((ts.threatHoldTimer || 0) > 0) {
          // 刚射击/瞄准松手后（含抽身/横移/后退）：坚决保留射击戒备角度，警惕盯防威胁方向
          ts.southBacktrackSec = 0;
        } else if (hasRoomThreat && isPullingBack) {
          // 房内仍有活敌且正在抽身后撤：保持当前警戒朝向，绝不背对敌人往下瞅
          ts.southBacktrackSec = 0;
        } else if (mz <= 0.35) {
          // 往前/向北/侧前方推进：平滑顺着前进方向保留前方视野
          ts.southBacktrackSec = 0;
          ts.aimYaw = stepAngleToward(curAim, moveAng, dt * 5.6);
          ts.right.angle = ts.aimYaw;
        } else {
          // 非战斗区持续向南折返（> 0.45s）才缓缓转向，短促微调后退仍保留前方视角
          ts.southBacktrackSec = (ts.southBacktrackSec || 0) + dt;
          if (ts.southBacktrackSec >= 0.45) {
            ts.aimYaw = stepAngleToward(curAim, moveAng, dt * 3.8);
            ts.right.angle = ts.aimYaw;
          }
        }
      } else {
        ts.southBacktrackSec = 0;
      }
    }

    // 为战术动作状态机临时注入数字方向（使贴墙平移、翻越与滑铲原生生效，用完立刻还原）
    const injected = [];
    const needDigital = analogMag > 0.14 && p && p.action !== 'FREE';
    if (needDigital && this.keys) {
      if (analogZ < -0.28 && !this.keys.has('w')) { this.keys.add('w'); injected.push('w'); }
      if (analogZ > 0.28 && !this.keys.has('s')) { this.keys.add('s'); injected.push('s'); }
      if (analogX < -0.28 && !this.keys.has('a')) { this.keys.add('a'); injected.push('a'); }
      if (analogX > 0.28 && !this.keys.has('d')) { this.keys.add('d'); injected.push('d'); }
    }

    const preX = p.x;
    const preZ = p.z;
    origUpdatePlayer.call(this, dt);

    for (const k of injected) this.keys.delete(k);

    // FREE 状态下应用平滑 360° 模拟摇杆速度（半推静步潜行 58% 速度）
    const hasKeyMove = this.keys && (
      this.keys.has('w') || this.keys.has('s') || this.keys.has('a') || this.keys.has('d') ||
      this.keys.has('arrowup') || this.keys.has('arrowdown') || this.keys.has('arrowleft') || this.keys.has('arrowright')
    );

    if (analogMag > 0.08 && !hasKeyMove && p.action === 'FREE') {
      const stealthMult = analogMag < 0.48 ? 0.58 : 1.0;
      p._touchStealthWalk = analogMag < 0.48;
      let speed = this.tuningValues.playerSpeed * stealthMult;
      if (p.momentumTimer > 0 && this.ownedUpgrades.has('Momentum')) speed *= 1.35;
      const normLen = Math.hypot(analogX, analogZ) || 1;
      const tvx = (analogX / normLen) * speed;
      const tvz = (analogZ / normLen) * speed;
      const alpha = Math.min(1, dt * 18);
      p.vx += (tvx - p.vx) * alpha;
      p.vz += (tvz - p.vz) * alpha;
      const moved = this.resolveCircleMove(preX, preZ, p.vx * dt, p.vz * dt, p.radius);
      p.x = moved.x;
      p.z = moved.z;
      if (Math.hypot(p.vx, p.vz) > 0.4) p.walkCycle += dt * (p._touchStealthWalk ? 6.4 : 10.5);
      const rIdx = this.getRoomAt?.(p.x, p.z) ?? -1;
      if (rIdx >= 0 && rIdx !== this.activeRoomIndex) {
        const targetRoom = this.layout?.rooms?.[rIdx];
        if (!targetRoom?.gateIn || p.z < targetRoom.gateIn.worldZ - (0.925 + (p.radius || 0.48) + 0.08)) {
          this.enterRoom?.(rIdx);
        }
      }

      // 触控靠墙自动贴墙（推动摇杆顶向掩体 0.22s 自动吸附，省去手动按 C 键）
      if (ts?.left?.active && analogMag > 0.52) {
        const surf = probeNearestCoverSurface(this, p.x, p.z, analogX / normLen, analogZ / normLen);
        if (surf) {
          ts.left.wallPushSec += dt;
          if (ts.left.wallPushSec >= 0.22) {
            ts.left.wallPushSec = 0;
            toggleManualCover(this, analogX / normLen, analogZ / normLen);
          }
        } else {
          ts.left.wallPushSec = 0;
        }
      }
    } else if (p) {
      p._touchStealthWalk = false;
    }

    // 触控开火但未拉右摇杆时自动面向保留警戒方向或最近锁敌，保证盲操不背射
    if (ts?.dedicatedFireDown && !ts.right.active && p && this.phase === 'playing') {
      const baseYaw = Number.isFinite(ts.aimYaw) ? ts.aimYaw : p.yaw;
      const assisted = computeSoftAimAssist(this, baseYaw, 18);
      ts.aimYaw = assisted;
      ts.right.angle = assisted;
      ts.threatHoldTimer = Math.max(ts.threatHoldTimer || 0, 3.2);
      p.yaw = assisted;
      this.mouseWorld.set(p.x + Math.sin(assisted) * 7.5, 0, p.z + Math.cos(assisted) * 7.5);
      syncScreenCrosshairFromWorld(this);
    }
  };

  // 为弩枪 / M24 / M79 拖拽松手发射绘制清晰瞄准射线预览
  proto.drawCrosshair = function drawCrosshair() {
    origDrawCrosshair.call(this);
    const ts = this._touchState;
    if (!ts?.right?.active || this.phase !== 'playing' || !this.crossCtx || !this.camera) return;
    const wCfg = this.currentWeaponCfg?.();
    if (!wCfg || !RELEASE_FIRE_WEAPONS.has(wCfg.id) || ts.right.mag < 0.22) return;

    const p = this.player;
    const ctx = this.crossCtx;
    const cw = this.crossCanvas.width;
    const ch = this.crossCanvas.height;
    const proj = (wx, wy, wz) => {
      const v = this.mouseWorld.clone().set(wx, wy, wz).project(this.camera);
      return { x: (v.x * 0.5 + 0.5) * cw, y: (-v.y * 0.5 + 0.5) * ch };
    };
    const p0 = proj(p.x, 1.05, p.z);
    const range = Math.min(wCfg.maxRange || 20, 18);
    const p1 = proj(p.x + Math.sin(ts.right.angle) * range, 1.05, p.z + Math.cos(ts.right.angle) * range);

    ctx.save();
    ctx.strokeStyle = ts.right.releaseReady ? 'rgba(252, 211, 77, 0.88)' : 'rgba(148, 163, 184, 0.5)';
    ctx.lineWidth = ts.right.releaseReady ? 2.4 : 1.5;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
    ctx.restore();
  };

  // 每帧同步触控层显隐、4 枚情境键状态、完美换弹 QTE 弧与平板副具选中态
  proto.syncVisuals = function syncVisuals(dt) {
    origSyncVisuals.call(this, dt);
    document.body.classList.toggle('phase-playing', this.phase === 'playing');
    if (this._platformProfile === 'desktop' || this.phase !== 'playing') return;

    const p = this.player;
    if (!p) return;

    // 1. 闪避键情境变形
    const dodgeBtn = document.getElementById('tb-dodge');
    const dodgeLbl = document.getElementById('tb-dodge-lbl');
    if (dodgeBtn && dodgeLbl) {
      const dx = this._touchState?.left?.mag > 0.15 ? this._touchState.left.dx : Math.sin(p.yaw);
      const dz = this._touchState?.left?.mag > 0.15 ? this._touchState.left.dz : Math.cos(p.yaw);
      const canVault = Boolean(probeLowCoverAhead(this, dx, dz));
      dodgeBtn.classList.toggle('vault-ready', canVault);
      dodgeBtn.classList.toggle('cd', p.rollCooldown > 0 && !canVault);
      dodgeLbl.textContent = canVault ? '撑越' : (p.action === 'COVER_HUG' && p.coverKind === 'high' ? '脱离' : '翻滚');
    }

    // 2. 智能主辅键情境变形
    const actionBtn = document.getElementById('tb-action');
    const actionLbl = document.getElementById('tb-action-lbl');
    if (actionBtn && actionLbl) {
      const ctx = evaluateActionContext(this);
      actionLbl.textContent = ctx.label;
      actionBtn.classList.toggle('ctx-loot', ctx.css === 'ctx-loot');
      actionBtn.classList.toggle('ctx-assassinate', ctx.css === 'ctx-assassinate');
    }

    // 3. 副具拖放键计数与当前品类
    const gKey = p.activeGadget || 'frag';
    const gBtn = document.getElementById('tb-gadget');
    const gLbl = document.getElementById('tb-gadget-lbl');
    const gCnt = document.getElementById('tb-gadget-cnt');
    if (gLbl) gLbl.textContent = GADGET_SHORT_2[gKey] || '破片';
    if (gCnt) gCnt.textContent = `×${p.grenadeCount ?? 0}`;
    if (gBtn) gBtn.classList.toggle('empty', (p.grenadeCount ?? 0) <= 0);
    if (this._platformProfile === 'tablet') {
      document.querySelectorAll('#touch-tablet-gadgets .tg-chip').forEach(ch => {
        ch.classList.toggle('active', ch.dataset.tg === gKey);
      });
    }

    // 4. 换弹按钮 + 完美换弹 QTE 金色弧区
    const rBtn = document.getElementById('tb-reload');
    const rLbl = document.getElementById('tb-reload-lbl');
    const rSub = document.getElementById('tb-reload-sub');
    const sweetArc = document.getElementById('qte-sweet-arc');
    const progArc = document.getElementById('qte-prog-arc');
    const circ = 2 * Math.PI * 30;
    const cfg = this.currentWeaponCfg?.();
    const slot = this.currentSlotObj?.();

    if (p.reloading && cfg && rBtn && sweetArc && progArc) {
      const prog = clamp(p.reloadElapsed / Math.max(0.1, p.reloadDuration), 0, 1);
      const inSweet = !p.activeReloadTried && prog >= cfg.activeReloadStart && prog <= cfg.activeReloadEnd;
      rBtn.classList.add('reloading');
      rBtn.classList.toggle('qte-sweet', inSweet);
      if (rLbl) rLbl.textContent = inSweet ? '完美!' : '换弹';
      if (rSub) rSub.textContent = `${Math.round(prog * 100)}%`;

      const sweetLen = Math.max(0.05, (cfg.activeReloadEnd - cfg.activeReloadStart)) * circ;
      sweetArc.setAttribute('opacity', '1');
      sweetArc.setAttribute('stroke-dasharray', `${sweetLen.toFixed(1)} ${circ.toFixed(1)}`);
      sweetArc.setAttribute('stroke-dashoffset', `${(-cfg.activeReloadStart * circ).toFixed(1)}`);

      progArc.setAttribute('opacity', '1');
      progArc.setAttribute('stroke-dasharray', `${(prog * circ).toFixed(1)} ${circ.toFixed(1)}`);
    } else if (rBtn) {
      rBtn.classList.remove('reloading', 'qte-sweet');
      if (sweetArc) sweetArc.setAttribute('opacity', '0');
      if (progArc) progArc.setAttribute('opacity', '0');
      if (rLbl) rLbl.textContent = '换弹';
      if (rSub) {
        rSub.textContent = slot && cfg ? `${slot.mag}/${slot.reserve}` : '⇄切枪';
      }
    }
  };

  // 扩展 Agent 钩子与专项触控自测
  proto.exposeAgentHook = function exposeAgentHook() {
    origExposeAgentHook.call(this);
    const hook = window.__omGame;
    if (!hook) return;

    const baseGetState = hook.getState;
    if (baseGetState) {
      hook.getState = () => ({
        ...baseGetState(),
        touchAimYaw: Number(((this._touchState?.aimYaw ?? Math.PI)).toFixed(2)),
        threatHoldTimer: Number(((this._touchState?.threatHoldTimer ?? 0)).toFixed(2)),
      });
    }

    const baseSendAction = hook.sendAction;
    hook.sendAction = action => {
      const t = action?.type || action?.name;
      if (t === 'simulateTouchStick') {
        const ts = this._touchState;
        if (!ts) return { ok: false, error: 'no_touch_state' };
        if (action.side === 'left') {
          ts.left.active = Boolean(action.active !== false);
          ts.left.dx = Number(action.dx) || 0;
          ts.left.dz = Number(action.dz) || 0;
          ts.left.mag = clamp(Math.hypot(ts.left.dx, ts.left.dz), 0, 1);
          if (ts.left.active) ts.hasUsedTouchAim = true;
        } else {
          const isActive = Boolean(action.active !== false);
          const nextAngle = Number.isFinite(action.angle)
            ? Number(action.angle)
            : (Number.isFinite(ts.aimYaw) ? ts.aimYaw : Math.PI);
          ts.right.active = isActive;
          ts.right.angle = nextAngle;
          ts.aimYaw = nextAngle;
          ts.hasUsedTouchAim = true;
          ts.right.mag = isActive ? clamp(Number(action.mag) || 0.7, 0, 1) : 0;
          ts.right.firing = isActive && Boolean(action.firing);
          ts.threatHoldTimer = Math.max(ts.threatHoldTimer || 0, isActive ? (ts.right.firing ? 3.2 : 2.4) : 3.0);
          ts.southBacktrackSec = 0;
          if (!ts.right.active && !ts.dedicatedFireDown) this.mouseDownL = false;
        }
        return { ok: true, aimYaw: ts.aimYaw, threatHoldTimer: ts.threatHoldTimer };
      }
      return baseSendAction(action);
    };

    const baseRunSelfTests = hook.runSelfTests;
    if (baseRunSelfTests) {
      hook.runSelfTests = () => {
        const res = baseRunSelfTests();
        const domOk = Boolean(
          document.getElementById('touch-layer') &&
          document.getElementById('tb-dodge') &&
          document.getElementById('tb-action') &&
          document.getElementById('tb-gadget') &&
          document.getElementById('tb-reload') &&
          document.getElementById('btn-vision') &&
          document.getElementById('rotate-overlay')
        );
        // 单元测试 12.5° 软磁吸辅瞄：锥内吸附、锥外不抢枪
        const fakeGame = {
          player: { x: 0, z: 0 },
          activeRoomIndex: 0,
          _platformPrefs: { aimAssist: true },
          enemies: [{ alive: true, roomIndex: 0, x: 1.0, z: 10.0 }],
          barrels: [],
          hasLineOfSight: () => true,
        };
        const snapped = computeSoftAimAssist(fakeGame, 0, 20);
        const untouched = computeSoftAimAssist(fakeGame, Math.PI * 0.5, 20);
        const aimAssistOk = snapped > 0.03 && snapped < 0.12 && Math.abs(untouched - Math.PI * 0.5) < 1e-6;

        // 专项回归自测：手游默认朝正北 (Math.PI)，且右摇杆松手后保留射击角度，不被底部 mouseScreen 拉回正下方
        let aimRetainOk = false;
        const ts = this._touchState;
        const p = this.player;
        if (ts && p && this.mouseScreen && this.mouseWorld) {
          const savedProfile = this._platformProfile;
          const savedAimYaw = ts.aimYaw;
          const savedRightAngle = ts.right.angle;
          const savedRightActive = ts.right.active;
          const savedHold = ts.threatHoldTimer;
          const savedHasTouch = ts.hasUsedTouchAim;
          const savedScreenX = this.mouseScreen.x;
          const savedScreenY = this.mouseScreen.y;
          const savedWorldX = this.mouseWorld.x;
          const savedWorldZ = this.mouseWorld.z;
          try {
            this._platformProfile = 'phone';
            // 模拟手游底部按钮刚被点过，mouseScreen 停留在屏幕最下方
            this.mouseScreen.x = (window.innerWidth || 1280) * 0.5;
            this.mouseScreen.y = (window.innerHeight || 720) * 0.94;
            ts.right.active = false;
            ts.aimYaw = Math.PI;
            ts.right.angle = Math.PI;
            this.updateMouseWorld();
            const defaultNorthOk = this.mouseWorld.z < p.z - 5.0;

            // 模拟向东北方 (2.35 rad) 射击后松手，mouseScreen 仍在最下方，朝向必须保持 2.35 rad 不跳回正下方
            ts.aimYaw = 2.35;
            ts.right.angle = 2.35;
            ts.right.active = false;
            ts.threatHoldTimer = 3.0;
            this.mouseScreen.y = (window.innerHeight || 720) * 0.94;
            this.updateMouseWorld();
            const retainedAng = Math.atan2(this.mouseWorld.x - p.x, this.mouseWorld.z - p.z);
            const retainAfterReleaseOk = Math.abs(angleDiff(retainedAng, 2.35)) < 0.05;
            aimRetainOk = defaultNorthOk && retainAfterReleaseOk;
          } finally {
            this._platformProfile = savedProfile;
            ts.aimYaw = savedAimYaw;
            ts.right.angle = savedRightAngle;
            ts.right.active = savedRightActive;
            ts.threatHoldTimer = savedHold;
            ts.hasUsedTouchAim = savedHasTouch;
            this.mouseScreen.x = savedScreenX;
            this.mouseScreen.y = savedScreenY;
            this.mouseWorld.set(savedWorldX, 0, savedWorldZ);
          }
        }
        return {
          ...res,
          touch_controls_dom_ready: domOk,
          touch_aim_assist_valid: aimAssistOk,
          touch_aim_retains_on_release_and_defaults_north: aimRetainOk,
        };
      };
    }
  };
}
