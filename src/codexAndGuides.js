// 海港突击 · 实战体验增强适配层（零侵入解耦）
// 1. 高爆油桶重做：1枪瞬爆 + 6.4m 大半径 272 核心爆伤 + 击退眩晕点燃（旁敌必杀/重甲重创，玩家自伤友好）
// 2. 黑市营地 / 救援房显眼化：3D 入口发光引导箭头 + 清房精简播报 + 实时屏幕/世界指引箭头 + 摊位直显标牌
// 3. 地面枪械与补给清晰标识：3D 彩色光柱 + 远距可辨武器名称/静音标签（近距 < 2.6m 高亮显示 [F]）
// 4. Tab 键极简军械图鉴面板：严格遵循去啰嗦规范（无双标题、2-4 字按钮、单行列表、详情渐进披露）
import * as THREE from '../vendor/three.module.min.js';
import {
  WEAPONS,
  MELEE_SPEC,
  TACTICAL_GADGETS,
  ADRENALINE_SPEC,
  BASE_UPGRADES,
  BINGO_BONUSES,
  ENEMY_TYPES,
  ZONES,
} from './data.js';
import { getWeaponSilhouette, getUpgradeIcon, HUD_ICONS } from './pobgIcons.js';
import { WEAPON_NOISE_RADIUS, QUIET_AMBUSH_WEAPONS } from './stealthSense.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

const CAT_LABEL = {
  Pistol: '手枪',
  SMG: '冲锋枪',
  AR: '突击步枪',
  Shotgun: '霰弹枪',
  DMR_SR: '精确/狙击',
  Heavy: '重火力',
};

const CAT_COLOR = {
  Heavy:   { hex: 0xfbbf24, css: '#fbbf24' },
  DMR_SR:  { hex: 0xf59e0b, css: '#f59e0b' },
  AR:      { hex: 0x38bdf8, css: '#38bdf8' },
  SMG:     { hex: 0x34d399, css: '#34d399' },
  Shotgun: { hex: 0xf97316, css: '#fb923c' },
  Pistol:  { hex: 0x94a3b8, css: '#cbd5e1' },
};

const WEAPON_NOTES = {
  BasicSawedOff: '单发 8 颗弹丸近距高爆发；2 发弹匣，声纹高。',
  BasicPistol: '初始副武器，低散布、快换弹，中近距稳定输出。',
  BasicCrossbow: '4.2m 极静穿甲弩箭，单发 380 伤，潜行命中触发 2× 暗杀暴击。',
  AK74M: '全自动主力步枪，60 单发伤、30 发弹匣，持续压制力强。',
  MP7: '8.2m 低噪冲锋枪，高射速高机动，支持潜行 2× 暗杀暴击。',
  M870: '泵动 12 弹丸霰弹，单发总伤 360，近距爆发与破甲突出。',
  M24: '栓动重型狙击，240 单发伤，子弹可直线穿透多名目标。',
  M249: '75 发弹链机枪，高弹幕压制令敌兵缩头，联动「火力倾泻」。',
  MP9: '全枪最高射速（1034 发/分），8.2m 低噪，瞬时破甲极快。',
  Vector45: '极低后座 .45 冲锋枪，8.4m 低噪，移动与闪身点射极稳。',
  AUG: '高精准突击步枪，25m 远射程、低散布，中远距点射稳定。',
  VSS: '消音连狙，仅 5.2m 声纹；未警觉命中触发 2× 暗杀暴击（176+）。',
  AA12: '全自动 10 发连喷，单发 9 弹丸（225 总伤），近距清场极快。',
  M79: '单发高爆榴弹，范围爆破且无视正面防爆盾牌。',
  MK14: '138 伤半自动精确步枪，10 发弹匣，穿透且兼顾连射。',
  DP28: '47 发大盘机枪，66 高单发伤，贴墙/矮掩体架枪触发稳准加成。',
};

const GADGET_NOTES = {
  frag: '高爆破片雷，短按近抛、长按远投；支持墙角盲投，迫使范围内敌兵散开。',
  smoke: '5.5 秒浓密烟幕，完全隔断敌军与激光狙视线。',
  flash: '5.4m 致盲 1.8 秒 + 迟缓 5.2 秒，可打断通讯兵呼叫并触发「趁虚而入」必暴。',
  molotov: '引爆并铺设 5.5 秒燃烧火海，持续灼烧并驱离掩体内敌军。',
};

const ENEMY_NOTES = {
  sailor: '基础巡逻兵，压制玩家最后目击位置（LKP），空仓缩回掩体换弹。',
  raider: '登船冲锋兵，受小队导演调度沿 ≥60° 侧翼包抄。',
  heavy: '360 HP + 80 护甲，免疫轻火力压制；击杀必掉高级武器。',
  sapper: '中远距爆破手，玩家同掩体停留超 2 秒即投燃烧雷逼位。',
  drone: '高速自爆机，贴近蓄力 0.55 秒引爆；击毁爆炸波及周围目标。',
  shield: '正面盾牌减免 80% 子弹伤害；高爆油桶、榴弹、手雷与侧背绕杀无视盾牌。',
  sniper: '窄长视野激光狙，红线锁定 0.58 秒后高伤狙击；烟幕与翻滚可规避。',
  boss: '终局双阶段 Boss：P1 机炮扇射/三连雷/冲锋；半血进 P2 开启收缩激光圈与迫击炮齐射。',
};

/** 注入 Tab 装备图鉴面板 CSS 与 DOM（零修改 index.html / style.css） */
function ensureCodexModalDom() {
  if (!document.getElementById('codex-style')) {
    const style = document.createElement('style');
    style.id = 'codex-style';
    style.textContent = `
      #codex-modal {
        position: fixed; inset: 0; z-index: 65;
        display: flex; align-items: center; justify-content: center;
        background: rgba(6, 10, 16, 0.78); backdrop-filter: blur(8px);
        font-family: system-ui, -apple-system, "PingFang SC", sans-serif;
      }
      #codex-modal.hidden { display: none; }
      .codex-card {
        width: min(940px, 94vw); height: min(620px, 88vh);
        background: linear-gradient(180deg, rgba(16, 22, 32, 0.97), rgba(11, 15, 22, 0.98));
        border: 1.5px solid rgba(242, 169, 34, 0.65); border-radius: 10px;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
        display: flex; flex-direction: column; overflow: hidden; color: #e2e8f0;
      }
      .codex-head {
        display: flex; align-items: center; justify-content: space-between; gap: 12px;
        padding: 12px 18px; border-bottom: 1px solid rgba(148, 163, 184, 0.16);
        background: rgba(10, 14, 21, 0.65);
      }
      .codex-title { font-size: 18px; font-weight: 800; color: #f8fafc; letter-spacing: 0.5px; }
      .codex-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
      .codex-tab {
        padding: 6px 12px; border-radius: 6px; border: 1px solid rgba(148, 163, 184, 0.25);
        background: rgba(30, 41, 59, 0.55); color: #cbd5e1; font-size: 12px; font-weight: 700;
        cursor: pointer; transition: all 0.14s ease;
      }
      .codex-tab:hover { border-color: rgba(242, 169, 34, 0.6); color: #fff; }
      .codex-tab.active {
        background: linear-gradient(180deg, #f2a922, #d98212);
        border-color: #fcd34d; color: #0f172a;
      }
      .codex-body {
        flex: 1; min-height: 0; display: grid; grid-template-columns: 290px 1fr;
      }
      .codex-list {
        border-right: 1px solid rgba(148, 163, 184, 0.15);
        overflow-y: auto; padding: 10px; display: flex; flex-direction: column; gap: 5px;
        background: rgba(9, 13, 20, 0.55);
      }
      .codex-sec {
        font-size: 10px; font-weight: 800; letter-spacing: 0.8px; color: #94a3b8;
        padding: 8px 6px 3px; text-transform: uppercase;
      }
      .codex-row {
        display: flex; align-items: center; gap: 10px; width: 100%;
        padding: 8px 10px; border-radius: 7px; text-align: left; cursor: pointer;
        border: 1px solid rgba(148, 163, 184, 0.12); background: rgba(22, 30, 43, 0.68);
        color: #e2e8f0; transition: all 0.12s ease;
      }
      .codex-row:hover { border-color: rgba(242, 169, 34, 0.5); background: rgba(30, 41, 59, 0.85); }
      .codex-row.active {
        border-color: #f2a922; background: rgba(242, 169, 34, 0.16);
        box-shadow: inset 3px 0 0 #f2a922;
      }
      .codex-row-ico {
        width: 44px; height: 26px; display: flex; align-items: center; justify-content: center;
        flex-shrink: 0; color: #e2e8f0;
      }
      .codex-row-ico svg { max-width: 42px; max-height: 24px; }
      .codex-row-meta { flex: 1; min-width: 0; }
      .codex-row-name { font-size: 13px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .codex-row-sub { font-size: 11px; color: #94a3b8; display: flex; align-items: center; gap: 6px; min-width: 0; }
      .codex-row-sub > span:first-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .codex-badge {
        font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 4px;
        white-space: nowrap; flex-shrink: 0;
        background: rgba(52, 211, 153, 0.16); color: #34d399; border: 1px solid rgba(52, 211, 153, 0.35);
      }
      .codex-badge.gold { background: rgba(251, 191, 36, 0.16); color: #fbbf24; border-color: rgba(251, 191, 36, 0.4); }
      .codex-badge.blue { background: rgba(56, 189, 248, 0.16); color: #7dd3fc; border-color: rgba(56, 189, 248, 0.4); }
      .codex-badge.red { background: rgba(248, 113, 113, 0.16); color: #fca5a5; border-color: rgba(248, 113, 113, 0.4); }
      .codex-detail {
        overflow-y: auto; padding: 20px 24px; display: flex; flex-direction: column; gap: 16px;
      }
      .cd-hero {
        display: flex; align-items: center; gap: 18px;
        padding: 14px 16px; border-radius: 9px;
        background: rgba(22, 30, 44, 0.8); border: 1px solid rgba(148, 163, 184, 0.18);
      }
      .cd-art {
        width: 112px; height: 64px; display: flex; align-items: center; justify-content: center;
        border-radius: 7px; background: rgba(9, 13, 20, 0.72); border: 1px solid rgba(148, 163, 184, 0.16);
        color: #f8fafc; flex-shrink: 0;
      }
      .cd-art svg { max-width: 96px; max-height: 52px; }
      .cd-h-title { font-size: 20px; font-weight: 800; color: #fff; margin-bottom: 4px; }
      .cd-h-tags { display: flex; flex-wrap: wrap; gap: 6px; }
      .cd-desc {
        font-size: 14px; line-height: 1.65; color: #cbd5e1;
        padding: 12px 14px; border-radius: 8px;
        background: rgba(15, 23, 42, 0.55); border-left: 3px solid #f2a922;
      }
      .cd-stats {
        display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px;
      }
      .cd-stat { display: flex; flex-direction: column; gap: 4px; }
      .cd-stat-top { display: flex; justify-content: space-between; font-size: 12px; color: #94a3b8; }
      .cd-stat-top strong { color: #f8fafc; font-weight: 700; }
      .cd-bar { height: 6px; border-radius: 3px; background: rgba(51, 65, 85, 0.7); overflow: hidden; }
      .cd-bar > i { display: block; height: 100%; border-radius: 3px; background: linear-gradient(90deg, #38bdf8, #f2a922); }
      .codex-foot {
        display: flex; align-items: center; justify-content: space-between;
        padding: 10px 18px; border-top: 1px solid rgba(148, 163, 184, 0.15);
        background: rgba(10, 14, 21, 0.72); font-size: 12px; color: #94a3b8;
      }
      .codex-close {
        padding: 7px 18px; border-radius: 6px; border: none; cursor: pointer;
        background: linear-gradient(180deg, #f2a922, #d98212); color: #0f172a;
        font-size: 13px; font-weight: 800;
      }
      .codex-close:hover { filter: brightness(1.08); }
      @media (max-width: 720px) {
        .codex-body { grid-template-columns: 1fr; }
        .codex-list { max-height: 210px; border-right: none; border-bottom: 1px solid rgba(148,163,184,0.15); }
      }
    `;
    document.head.appendChild(style);
  }

  let modal = document.getElementById('codex-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'codex-modal';
    modal.className = 'hidden';
    modal.innerHTML = `
      <div class="codex-card">
        <div class="codex-head">
          <span class="codex-title">军械图鉴</span>
          <div class="codex-tabs" id="codex-tabs">
            <button type="button" class="codex-tab active" data-ctab="loadout">当前装备</button>
            <button type="button" class="codex-tab" data-ctab="arsenal">枪械道具</button>
            <button type="button" class="codex-tab" data-ctab="matrix">战术矩阵</button>
            <button type="button" class="codex-tab" data-ctab="intel">敌军情报</button>
          </div>
        </div>
        <div class="codex-body">
          <div class="codex-list" id="codex-list"></div>
          <div class="codex-detail" id="codex-detail"></div>
        </div>
        <div class="codex-foot">
          <span><kbd>Tab</kbd> 开关 · <kbd>↑↓</kbd> 翻阅 · <kbd>1-4</kbd> 切页</span>
          <button type="button" class="codex-close" id="codex-close-btn" title="返回战斗 (Tab)">继续</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
  }
  return modal;
}

/** 在右上角 HUD 功能按钮栏中插入紧凑的 [Tab] 图鉴入口 */
function ensureHudCodexButton(game) {
  if (document.getElementById('btn-codex')) return;
  const actions = document.querySelector('#hud .hud-actions') || document.getElementById('btn-help')?.parentElement;
  if (!actions) return;
  const btn = document.createElement('button');
  btn.id = 'btn-codex';
  btn.type = 'button';
  btn.className = document.getElementById('btn-help')?.className || 'icon-btn';
  btn.title = '军械图鉴 (Tab)';
  btn.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M8 7h8M8 11h6"/></svg>`;
  btn.addEventListener('click', () => {
    game.audio?.playUiClick?.();
    game._toggleCodexModal?.();
  });
  const helpBtn = document.getElementById('btn-help');
  if (helpBtn) actions.insertBefore(btn, helpBtn);
  else actions.appendChild(btn);
}

/** 为地面掉落武器挂载彩色垂直光柱，全房一眼识别枪械掉落位置 */
function attachWeaponLootBeam(pickup) {
  if (!pickup || pickup.kind !== 'weapon' || !pickup.mesh || pickup._lootBeam) return;
  const wCfg = WEAPONS[pickup.weaponId];
  const col = (CAT_COLOR[wCfg?.category] || CAT_COLOR.AR).hex;
  const geo = new THREE.CylinderGeometry(0.05, 0.24, 2.35, 12, 1, true);
  const mat = new THREE.MeshBasicMaterial({
    color: col,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const beam = new THREE.Mesh(geo, mat);
  beam.position.set(0, 1.15, 0);
  beam.userData.noShadow = true;
  pickup.mesh.add(beam);
  pickup._lootBeam = beam;
}

/** 在黑市营地 / 救援信标入口铺设 3 枚动态呼吸发光地面指引箭标 */
function buildEventEntranceChevrons(game, evRoom) {
  if (!game.worldGroup || !evRoom) return null;
  const isMarket = evRoom.eventType === 'market';
  const color = isMarket ? 0xfbbf24 : 0x38bdf8;
  const hub = game.layout?.rooms?.[1];
  const doorX = evRoom.doorWorldX ?? ((evRoom.worldCx + (hub?.worldCx ?? evRoom.worldCx)) * 0.5);
  const doorZ = evRoom.doorWorldZ ?? evRoom.worldCz;
  const dirX = evRoom.sideDir ?? (evRoom.worldCx >= (hub?.worldCx ?? 0) ? 1 : -1);

  const g = new THREE.Group();
  g.userData.noShadow = true;
  const chevrons = [];

  const shape = new THREE.Shape();
  shape.moveTo(-0.45, -0.55);
  shape.lineTo(0.18, 0);
  shape.lineTo(-0.45, 0.55);
  shape.lineTo(-0.15, 0.55);
  shape.lineTo(0.48, 0);
  shape.lineTo(-0.15, -0.55);
  shape.closePath();
  const chevGeo = new THREE.ShapeGeometry(shape);

  for (let i = 0; i < 3; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const m = new THREE.Mesh(chevGeo, mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = dirX > 0 ? 0 : Math.PI;
    m.position.set(doorX + dirX * (-1.9 + i * 1.15), 0.075, doorZ);
    g.add(m);
    chevrons.push({ mesh: m, mat, phase: i * 0.9 });
  }

  game.worldGroup.add(g);
  return { group: g, chevrons, evRoom };
}

/** 生成油桶高爆冲击波地面扩散光环 */
function spawnBarrelShockRing(game, x, z, radius) {
  if (!game.dynamicGroup) return;
  game._barrelShockRings = game._barrelShockRings || [];
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.8, 1.15, 0.25),
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.RingGeometry(0.84, 1.0, 40), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, 0.11, z);
  mesh.scale.setScalar(0.5);
  game.dynamicGroup.add(mesh);
  game._barrelShockRings.push({ mesh, mat, maxR: radius, elapsed: 0, duration: 0.36 });
}

function updateBarrelShockRings(game, dt) {
  const list = game._barrelShockRings;
  if (!list || list.length === 0) return;
  for (let i = list.length - 1; i >= 0; i--) {
    const r = list[i];
    r.elapsed += dt;
    const t = clamp(r.elapsed / r.duration, 0, 1);
    const ease = 1 - Math.pow(1 - t, 2.5);
    r.mesh.scale.setScalar(0.5 + ease * r.maxR);
    r.mat.opacity = 0.85 * (1 - t);
    if (t >= 1) {
      game.dynamicGroup.remove(r.mesh);
      r.mesh.geometry.dispose();
      r.mat.dispose();
      list.splice(i, 1);
    }
  }
}

/** 渲染地面武器/医疗标识、黑市摊位标牌与清房后黑市/下一区域动态指引箭头 */
function drawWorldLabelsAndGuides(game) {
  const ctx = game.crossCtx;
  if (!ctx || game.phase !== 'playing' || !game.camera || !game.layout) return;

  const cw = game.crossCanvas.width;
  const ch = game.crossCanvas.height;
  const tmp = new THREE.Vector3();
  const px = game.player.x;
  const pz = game.player.z;

  const project = (wx, wy, wz) => {
    tmp.set(wx, wy, wz).project(game.camera);
    const inFront = tmp.z >= -1 && tmp.z <= 1;
    return {
      x: (tmp.x * 0.5 + 0.5) * cw,
      y: (-tmp.y * 0.5 + 0.5) * ch,
      inFront,
    };
  };

  ctx.save();

  // 1. 地面武器常驻清晰标识（远距 19m 可辨品类与静音标签，走近 < 2.6m 高亮显示 [F] 拾取提示）
  for (const pk of game.pickups || []) {
    if (pk.collected) continue;
    const room = game.layout.rooms[pk.roomIndex];
    if (room && !room.explored) continue;
    const dist = Math.hypot(pk.x - px, pk.z - pz);

    if (pk.kind === 'weapon' && dist <= 19.5) {
      const w = WEAPONS[pk.weaponId];
      if (!w) continue;
      const pt = project(pk.x, 1.42, pk.z);
      if (!pt.inFront || pt.x < -70 || pt.x > cw + 70 || pt.y < -30 || pt.y > ch + 30) continue;

      const catCol = (CAT_COLOR[w.category] || CAT_COLOR.AR).css;
      const isQuiet = QUIET_AMBUSH_WEAPONS.has(w.id);
      const near = dist < 2.6;
      const slots = game.player?.slots || [];
      const owned = slots.some((s, i) => i <= 2 && s && s.id === w.id);
      const bothFull = Boolean(slots[0] && slots[1]);
      const swapSlot = game.player?.activeSlot === 1 ? 1 : 0;
      const swapCfg = bothFull && !owned ? WEAPONS[slots[swapSlot]?.id] : null;
      const prefix = near ? '[F] ' : '';
      const tail = near && owned
        ? '补弹'
        : near && swapCfg
          ? `换下${swapCfg.shortName || swapCfg.name}`
          : `${CAT_LABEL[w.category] || w.category}${isQuiet ? ' [静]' : ''}`;
      const label = `${prefix}${w.shortName || w.name} · ${tail}`;
      ctx.font = near ? '900 12px system-ui, sans-serif' : '800 11px system-ui, sans-serif';
      const tw = Math.max(76, ctx.measureText(label).width + 18);
      const th = near ? 22 : 20;
      const rx = pt.x - tw / 2;
      const ry = pt.y - th / 2;
      ctx.fillStyle = near ? 'rgba(20, 16, 8, 0.94)' : 'rgba(10, 15, 24, 0.88)';
      ctx.fillRect(rx, ry, tw, th);
      ctx.fillStyle = catCol;
      ctx.fillRect(rx, ry, 4, th);
      ctx.strokeStyle = near ? '#fbbf24' : 'rgba(148, 163, 184, 0.42)';
      ctx.lineWidth = near ? 1.5 : 1;
      ctx.strokeRect(rx, ry, tw, th);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = near ? '#fef08a' : '#f8fafc';
      ctx.fillText(label, pt.x + 2, pt.y + 0.5);
    } else if ((pk.kind === 'firstaid' || pk.kind === 'bandage' || pk.kind === 'adrenaline') && dist >= 1.8 && dist <= 12.0) {
      const pt = project(pk.x, 0.98, pk.z);
      if (!pt.inFront) continue;
      const isAdr = pk.kind === 'adrenaline';
      const text = isAdr ? '肾上腺素 +35' : pk.kind === 'firstaid' ? '急救包 +50%' : '绷带 +25%';
      ctx.font = '700 10px system-ui, sans-serif';
      const tw = ctx.measureText(text).width + 12;
      ctx.fillStyle = isAdr ? 'rgba(28, 18, 6, 0.84)' : 'rgba(10, 22, 18, 0.82)';
      ctx.fillRect(pt.x - tw / 2, pt.y - 8, tw, 16);
      ctx.strokeStyle = isAdr ? 'rgba(251, 191, 36, 0.78)' : 'rgba(52, 211, 153, 0.65)';
      ctx.lineWidth = 1;
      ctx.strokeRect(pt.x - tw / 2, pt.y - 8, tw, 16);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isAdr ? '#fde68a' : '#6ee7b7';
      ctx.fillText(text, pt.x, pt.y);
    }
  }

  // 2. 未开启补给箱精简标牌
  for (const lb of game.lootboxes || []) {
    if (lb.opened) continue;
    const room = game.layout.rooms[lb.roomIndex];
    if (room && !room.explored) continue;
    const dist = Math.hypot(lb.x - px, lb.z - pz);
    if (dist < 2.65 || dist > 12.0) continue;
    const pt = project(lb.x, 1.35, lb.z);
    if (!pt.inFront) continue;
    const text = '军械补给箱';
    ctx.font = '700 10px system-ui, sans-serif';
    const tw = ctx.measureText(text).width + 12;
    ctx.fillStyle = 'rgba(14, 22, 18, 0.80)';
    ctx.fillRect(pt.x - tw / 2, pt.y - 8, tw, 16);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
    ctx.lineWidth = 1;
    ctx.strokeRect(pt.x - tw / 2, pt.y - 8, tw, 16);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fde68a';
    ctx.fillText(text, pt.x, pt.y);
  }

  // 3. 黑市摊位清晰标牌（展示摊位武器名与筹码/血契价格）
  for (const st of game.marketStalls || []) {
    if (st.purchased) continue;
    const dist = Math.hypot(st.worldX - px, st.worldZ - pz);
    if (dist < 2.65 || dist > 15.0) continue;
    const pt = project(st.worldX, 1.95, st.worldZ);
    if (!pt.inFront) continue;
    const title = st.kind === 'weapon'
      ? `${WEAPONS[st.weaponId]?.shortName || st.weaponId} · ${st.costChips}筹码`
      : st.kind === 'supply'
        ? `全能补给 · ${st.costChips}筹码`
        : `血契强化 · -${st.costHp}HP`;
    ctx.font = '800 11px system-ui, sans-serif';
    const tw = ctx.measureText(title).width + 16;
    ctx.fillStyle = 'rgba(24, 16, 8, 0.88)';
    ctx.fillRect(pt.x - tw / 2, pt.y - 9, tw, 18);
    ctx.strokeStyle = st.kind === 'blood_matrix' ? '#f87171' : '#fbbf24';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(pt.x - tw / 2, pt.y - 9, tw, 18);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = st.kind === 'blood_matrix' ? '#fecaca' : '#fef08a';
    ctx.fillText(title, pt.x, pt.y);
  }

  // 4. 清房后动态导航箭头：1 号房肃清优先直指黑市营地/救援信标；全区肃清后同屏指示撤离闸口 + 未探访黑市
  const curRoom = game.layout.rooms[game.activeRoomIndex];
  const roomCleared = curRoom && curRoom.state === 'CLEARED';
  if (roomCleared) {
    const targets = [];
    const evRoom = game.layout.rooms.find(r => r.isEventRoom);
    const evUnvisited = Boolean(evRoom && !evRoom.explored);

    if (game.layout.exitPortal?.active) {
      targets.push({
        x: game.layout.exitPortal.worldX,
        z: game.layout.exitPortal.worldZ,
        label: '撤离闸口',
        color: '#34d399',
        bg: 'rgba(6, 26, 18, 0.92)',
      });
      if (evUnvisited) {
        const isMkt = evRoom.eventType === 'market';
        targets.push({
          x: evRoom.doorWorldX ?? evRoom.worldCx,
          z: evRoom.doorWorldZ ?? evRoom.worldCz,
          label: isMkt ? '黑市营地(未访)' : '救援信标(未访)',
          color: isMkt ? '#fbbf24' : '#38bdf8',
          bg: isMkt ? 'rgba(28, 19, 6, 0.92)' : 'rgba(8, 22, 34, 0.92)',
        });
      }
    } else if (evUnvisited && game.activeRoomIndex === 1) {
      const isMkt = evRoom.eventType === 'market';
      targets.push({
        x: evRoom.doorWorldX ?? evRoom.worldCx,
        z: evRoom.doorWorldZ ?? evRoom.worldCz,
        label: isMkt ? '黑市营地' : '救援信标',
        color: isMkt ? '#fbbf24' : '#38bdf8',
        bg: isMkt ? 'rgba(28, 19, 6, 0.92)' : 'rgba(8, 22, 34, 0.92)',
      });
    } else {
      const nextCombat = game.layout.rooms.find(r => !r.isEventRoom && r.state === 'UNVISITED');
      if (nextCombat?.gateIn) {
        targets.push({
          x: nextCombat.gateIn.worldX,
          z: nextCombat.gateIn.worldZ,
          label: nextCombat.isBossRoom ? 'Boss 船坞' : '下一防区',
          color: nextCombat.isBossRoom ? '#f87171' : '#34d399',
          bg: 'rgba(10, 18, 26, 0.90)',
        });
      }
    }

    const pulse = Math.sin(performance.now() * 0.008) * 5;
    targets.forEach((navTarget, idx) => {
      const dist = Math.hypot(navTarget.x - px, navTarget.z - pz);
      if (dist <= 2.4) return;
      const pt = project(navTarget.x, 1.5, navTarget.z);
      const padX = 86, padY = 82;
      const onScreen = pt.inFront && pt.x > padX && pt.x < cw - padX && pt.y > padY && pt.y < ch - padY;
      const text = `${navTarget.label} ${Math.round(dist)}m`;

      ctx.font = '800 12px system-ui, sans-serif';
      const tw = ctx.measureText(text).width + 32;
      const th = 26;

      if (onScreen) {
        const ax = pt.x;
        const ay = pt.y - 18 + pulse - idx * 32;
        ctx.fillStyle = navTarget.bg;
        ctx.fillRect(ax - tw / 2, ay - th / 2, tw, th);
        ctx.strokeStyle = navTarget.color;
        ctx.lineWidth = 1.6;
        ctx.strokeRect(ax - tw / 2, ay - th / 2, tw, th);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = navTarget.color;
        ctx.fillText(`◆ ${text}`, ax, ay);

        ctx.beginPath();
        ctx.moveTo(ax - 7, ay + th / 2 + 2);
        ctx.lineTo(ax + 7, ay + th / 2 + 2);
        ctx.lineTo(ax, ay + th / 2 + 10);
        ctx.closePath();
        ctx.fill();
      } else {
        const cx = cw * 0.5, cy = ch * 0.5;
        let dirX = pt.x - cx, dirY = pt.y - cy;
        if (!pt.inFront) { dirX = -dirX; dirY = -dirY; }
        const ang = Math.atan2(dirY, dirX);
        const rx = cw * 0.5 - 104;
        const ry = ch * 0.5 - 108;
        const cos = Math.cos(ang), sin = Math.sin(ang);
        const scale = Math.min(Math.abs(rx / (cos || 1e-4)), Math.abs(ry / (sin || 1e-4)));
        const ex = clamp(cx + cos * scale, 102, cw - 106);
        const ey = clamp(cy + sin * scale + idx * 34, 112, ch - 96);

        ctx.fillStyle = navTarget.bg;
        ctx.fillRect(ex - tw / 2, ey - th / 2, tw, th);
        ctx.strokeStyle = navTarget.color;
        ctx.lineWidth = 1.8;
        ctx.strokeRect(ex - tw / 2, ey - th / 2, tw, th);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = navTarget.color;
        ctx.fillText(`◆ ${text}`, ex, ey);

        ctx.save();
        ctx.translate(ex + cos * (tw * 0.5 + 10), ey + sin * (th * 0.5 + 10));
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(9, 0);
        ctx.lineTo(-5, -6);
        ctx.lineTo(-5, 6);
        ctx.closePath();
        ctx.fillStyle = navTarget.color;
        ctx.fill();
        ctx.restore();
      }
    });
  }

  ctx.restore();
}

/** 构造 Tab 图鉴详情渲染逻辑 */
function renderCodexContent(game, activeTab, selectedKey) {
  const listEl = document.getElementById('codex-list');
  const detailEl = document.getElementById('codex-detail');
  if (!listEl || !detailEl) return;

  const items = [];
  const p = game.player;

  const statRow = (label, valText, pct) => `
    <div class="cd-stat">
      <div class="cd-stat-top"><span>${label}</span><strong>${valText}</strong></div>
      <div class="cd-bar"><i style="width:${clamp(pct, 4, 100)}%"></i></div>
    </div>
  `;

  const makeWeaponItem = (w, extraSub = '', liveSlot = null) => {
    const totalDmg = w.damage * (w.pellets || 1);
    const rpm = Math.round(60 / Math.max(0.05, w.fireRate));
    const noiseR = WEAPON_NOISE_RADIUS[w.id] ?? w.noiseRange ?? 16;
    const isQuiet = QUIET_AMBUSH_WEAPONS.has(w.id);
    const noiseTag = noiseR <= 5.5 ? '极静暗杀' : noiseR <= 8.5 ? '低噪潜行' : noiseR <= 11 ? '中等声纹' : '高噪警报';
    const noiseCls = noiseR <= 8.5 ? '' : noiseR <= 11 ? 'gold' : 'red';
    return {
      key: `wpn:${w.id}`,
      section: extraSub || (CAT_LABEL[w.category] || w.category),
      icon: getWeaponSilhouette(w.id, 0),
      name: w.name,
      sub: liveSlot ? `弹药 ${liveSlot.mag}/${liveSlot.reserve}` : `${CAT_LABEL[w.category] || w.category} · ${w.tagline || ''}`,
      badge: isQuiet ? '静音2×' : '',
      renderDetail: () => `
        <div class="cd-hero">
          <div class="cd-art">${getWeaponSilhouette(w.id, 0)}</div>
          <div>
            <div class="cd-h-title">${w.name}</div>
            <div class="cd-h-tags">
              <span class="codex-badge blue">${CAT_LABEL[w.category] || w.category}</span>
              <span class="codex-badge gold">${w.actionType === 'AUTO' ? '全自动' : w.actionType === 'BOLT' ? '栓动' : '半自动'}</span>
              <span class="codex-badge ${noiseCls}">${noiseTag} (${noiseR}m)</span>
              ${isQuiet ? '<span class="codex-badge">潜行暗杀 2× 暴击</span>' : ''}
              ${w.pierce ? `<span class="codex-badge blue">穿透 ×${w.pierce}</span>` : ''}
              ${w.explosiveRadius ? `<span class="codex-badge red">爆破半径 ${w.explosiveRadius}m</span>` : ''}
            </div>
          </div>
        </div>
        <div class="cd-desc">${WEAPON_NOTES[w.id] || w.tagline || '海港突击制式武器。'}</div>
        <div class="cd-stats">
          ${statRow('单发威力', w.pellets > 1 ? `${w.damage} × ${w.pellets} (${totalDmg})` : `${w.damage}`, (totalDmg / 380) * 100)}
          ${statRow('射速', `${rpm} 发/分`, (rpm / 1050) * 100)}
          ${statRow('弹匣 / 扩容', `${w.mag} / ${w.extMag || w.mag} 发`, (w.mag / 75) * 100)}
          ${statRow('有效射程', `${w.maxRange} m`, (w.maxRange / 32) * 100)}
          ${statRow('换弹耗时', `${w.reloadTime} 秒`, (1 - clamp((w.reloadTime - 0.8) / 3.2, 0, 0.92)) * 100)}
          ${statRow('声波警戒半径', `${noiseR} m`, (noiseR / 24) * 100)}
        </div>
      `,
    };
  };

  if (activeTab === 'loadout') {
    for (let i = 0; i < 5; i++) {
      const s = p?.slots?.[i];
      if (!s) continue;
      if (s.id === 'MELEE') {
        items.push({
          key: 'slot:MELEE',
          section: '装备栏',
          icon: getWeaponSilhouette('MELEE', 3),
          name: `[4] ${MELEE_SPEC.name}`,
          sub: '近战 · 背刺 2×',
          badge: '静音',
          renderDetail: () => `
            <div class="cd-hero">
              <div class="cd-art">${getWeaponSilhouette('MELEE', 3)}</div>
              <div>
                <div class="cd-h-title">${MELEE_SPEC.name}</div>
                <div class="cd-h-tags">
                  <span class="codex-badge">声波 3.8m</span>
                  <span class="codex-badge gold">背刺 2× 暴击</span>
                </div>
              </div>
            </div>
            <div class="cd-desc">右键挥砍，4 号槽右键突刺冲锋。声纹仅 3.8m，未警觉目标触发 2× 暗杀暴击并可打断通讯兵增援呼叫。</div>
            <div class="cd-stats">
              ${statRow('挥砍伤害', `${MELEE_SPEC.swingDamage}`, 45)}
              ${statRow('突刺伤害', `${MELEE_SPEC.lungeDamage}`, 90)}
            </div>
          `,
        });
      } else if (s.id === 'GRENADE') {
        const gKey = p.activeGadget || 'frag';
        const g = TACTICAL_GADGETS[gKey] || TACTICAL_GADGETS.frag;
        items.push({
          key: `slot:GADGET`,
          section: '装备栏',
          icon: getWeaponSilhouette('GRENADE', 4),
          name: `[5] ${g.name} ×${p.grenadeCount ?? 0}`,
          sub: 'T 切换 · G 投掷',
          badge: 'T切',
          renderDetail: () => `
            <div class="cd-hero">
              <div class="cd-art">${getWeaponSilhouette('GRENADE', 4)}</div>
              <div>
                <div class="cd-h-title">${g.name}</div>
                <div class="cd-h-tags">
                  <span class="codex-badge gold">余量 ${p.grenadeCount ?? 0}</span>
                  <span class="codex-badge blue">T 切换 · G 投掷</span>
                </div>
              </div>
            </div>
            <div class="cd-desc">${GADGET_NOTES[g.id] || ''}</div>
            <div class="cd-stats">
              ${statRow('作用半径', `${g.radius} m`, (g.radius / 6) * 100)}
              ${statRow('核心伤害', `${g.damage}`, (g.damage / 100) * 100)}
            </div>
          `,
        });
      } else if (WEAPONS[s.id]) {
        const wi = makeWeaponItem(WEAPONS[s.id], '装备栏', s);
        wi.name = `[${i + 1}] ${wi.name}`;
        items.push(wi);
      }
    }

    const ownedList = [...BASE_UPGRADES, ...BINGO_BONUSES].filter(u => game.ownedUpgrades?.has(u.id));
    for (const u of ownedList) {
      const isBonus = BINGO_BONUSES.some(b => b.id === u.id);
      items.push({
        key: `perk:${u.id}`,
        section: '已激活',
        icon: getUpgradeIcon(u.id),
        name: u.title,
        sub: isBonus ? '连线激能' : '基础模块',
        badge: isBonus ? '激能' : '已激活',
        renderDetail: () => `
          <div class="cd-hero">
            <div class="cd-art">${getUpgradeIcon(u.id)}</div>
            <div>
              <div class="cd-h-title">${u.title}</div>
              <div class="cd-h-tags">
                <span class="codex-badge ${isBonus ? 'gold' : ''}">${isBonus ? '★ 四连线激能' : '基础模块'}</span>
              </div>
            </div>
          </div>
          <div class="cd-desc">${u.desc}</div>
        `,
      });
    }
  } else if (activeTab === 'arsenal') {
    const catOrder = ['Pistol', 'SMG', 'AR', 'Shotgun', 'DMR_SR', 'Heavy'];
    const sortedWeapons = [...Object.values(WEAPONS)].sort((a, b) => {
      const ia = catOrder.indexOf(a.category);
      const ib = catOrder.indexOf(b.category);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    for (const w of sortedWeapons) {
      items.push(makeWeaponItem(w, CAT_LABEL[w.category] || '枪械'));
    }
    for (const g of Object.values(TACTICAL_GADGETS)) {
      items.push({
        key: `gad:${g.id}`,
        section: '战术副具',
        icon: getWeaponSilhouette('GRENADE', 4),
        name: g.name,
        sub: `半径 ${g.radius}m · ${g.damage > 0 ? `${g.damage}伤` : '功能'}`,
        badge: 'T切',
        renderDetail: () => `
          <div class="cd-hero">
            <div class="cd-art">${getWeaponSilhouette('GRENADE', 4)}</div>
            <div>
              <div class="cd-h-title">${g.name}</div>
              <div class="cd-h-tags">
                <span class="codex-badge blue">T 切换 · G 投掷</span>
                <span class="codex-badge gold">半径 ${g.radius}m</span>
              </div>
            </div>
          </div>
          <div class="cd-desc">${GADGET_NOTES[g.id] || ''}</div>
          <div class="cd-stats">
            ${statRow('作用半径', `${g.radius} m`, (g.radius / 6) * 100)}
            ${statRow('爆发伤害', `${g.damage}`, (g.damage / 100) * 100)}
          </div>
        `,
      });
    }
    items.push({
      key: 'gad:adrenaline',
      section: '拾取增益',
      icon: HUD_ICONS.bolt,
      name: ADRENALINE_SPEC.name,
      sub: `+${ADRENALINE_SPEC.healAmount} HP · ${ADRENALINE_SPEC.duration}s 加速`,
      badge: '拾取',
      renderDetail: () => `
        <div class="cd-hero">
          <div class="cd-art">${HUD_ICONS.bolt}</div>
          <div>
            <div class="cd-h-title">${ADRENALINE_SPEC.name}</div>
            <div class="cd-h-tags"><span class="codex-badge">拾取生效</span><span class="codex-badge gold">持续 ${ADRENALINE_SPEC.duration}s</span></div>
          </div>
        </div>
        <div class="cd-desc">木箱、重装兵及救援信标掉落。拾取立即回复 ${ADRENALINE_SPEC.healAmount} 生命，${ADRENALINE_SPEC.duration} 秒内移速 +22%、换弹 +32%。</div>
      `,
    });
  } else if (activeTab === 'matrix') {
    for (const u of BASE_UPGRADES) {
      const owned = Boolean(game.ownedUpgrades?.has(u.id));
      items.push({
        key: `m:${u.id}`,
        section: '基础模块',
        icon: getUpgradeIcon(u.id),
        name: u.title,
        sub: owned ? '已激活' : '未激活',
        badge: owned ? '✓' : '',
        renderDetail: () => `
          <div class="cd-hero">
            <div class="cd-art">${getUpgradeIcon(u.id)}</div>
            <div>
              <div class="cd-h-title">${u.title}</div>
              <div class="cd-h-tags"><span class="codex-badge ${owned ? '' : 'blue'}">${owned ? '✓ 已激活' : '基础模块'}</span></div>
            </div>
          </div>
          <div class="cd-desc">${u.desc}</div>
        `,
      });
    }
    for (const b of BINGO_BONUSES) {
      const owned = Boolean(game.ownedUpgrades?.has(b.id));
      items.push({
        key: `b:${b.id}`,
        section: '连线激能',
        icon: getUpgradeIcon(b.id),
        name: `★ ${b.title}`,
        sub: owned ? '已解锁' : '4 格连线',
        badge: owned ? '★' : '',
        renderDetail: () => `
          <div class="cd-hero">
            <div class="cd-art">${getUpgradeIcon(b.id)}</div>
            <div>
              <div class="cd-h-title">★ ${b.title}</div>
              <div class="cd-h-tags"><span class="codex-badge gold">${owned ? '★ 已解锁' : '四连线激能'}</span></div>
            </div>
          </div>
          <div class="cd-desc">${b.desc}</div>
        `,
      });
    }
  } else {
    // 敌军与战区设施情报
    const specials = [
      {
        key: 'sys:barrel',
        section: '战场设施',
        icon: HUD_ICONS.bolt,
        name: '高爆燃油桶',
        sub: '1 枪瞬爆 · 272 伤',
        badge: '必杀',
        renderDetail: () => `
          <div class="cd-hero">
            <div class="cd-art">${HUD_ICONS.bolt}</div>
            <div><div class="cd-h-title">高爆燃油桶</div><div class="cd-h-tags"><span class="codex-badge red">1 枪瞬爆</span><span class="codex-badge gold">6.4m · 272 伤</span></div></div>
          </div>
          <div class="cd-desc">任意枪械 1 发引爆，6.4m 范围造成最高 272 无视盾牌伤害，秒杀常规敌兵、震晕重甲并留 5 秒火场，支持连锁引爆。</div>
        `,
      },
      {
        key: 'sys:market',
        section: '战场设施',
        icon: HUD_ICONS.trophy,
        name: '黑市营地 / 救援信标',
        sub: '1 号房侧翼 · 筹码交易',
        badge: '支线',
        renderDetail: () => `
          <div class="cd-hero">
            <div class="cd-art">${HUD_ICONS.trophy}</div>
            <div><div class="cd-h-title">黑市营地 / 救援信标</div><div class="cd-h-tags"><span class="codex-badge gold">海港筹码</span><span class="codex-badge red">血契强化</span></div></div>
          </div>
          <div class="cd-desc">1 号房北端顺路侧翼开放，清房后箭头直指。黑市以筹码购枪/补给，或 20 HP 血契抽矩阵；救援房坚守信标 15 秒得高额补给。</div>
        `,
      },
      {
        key: 'sys:stealth',
        section: '战场设施',
        icon: HUD_ICONS.helmet,
        name: '视野锥与通讯兵',
        sub: '双层视野 · 断增援',
        badge: '潜行',
        renderDetail: () => `
          <div class="cd-hero">
            <div class="cd-art">${HUD_ICONS.helmet}</div>
            <div><div class="cd-h-title">视野锥与通讯兵</div><div class="cd-h-tags"><span class="codex-badge">V 切换显示</span><span class="codex-badge gold">1.8s 呼叫可打断</span></div></div>
          </div>
          <div class="cd-desc">实心内锥（0–6.5m）直接暴露，斜纹外锥（6.5–12.5m）在 C 贴墙/沙袋蹲伏时隐蔽。静音武器暗杀 2× 暴击；先杀橘天线通讯兵可切断空降增援。</div>
        `,
      },
    ];
    items.push(...specials);
    for (const en of Object.values(ENEMY_TYPES)) {
      items.push({
        key: `en:${en.id}`,
        section: '敌军兵种',
        icon: HUD_ICONS.skull,
        name: en.name,
        sub: `HP ${en.hp}${en.armor ? ` + 护甲 ${en.armor}` : ''} · ${en.weaponName}`,
        badge: en.isBoss ? 'BOSS' : '',
        renderDetail: () => `
          <div class="cd-hero">
            <div class="cd-art">${HUD_ICONS.skull}</div>
            <div>
              <div class="cd-h-title">${en.name}</div>
              <div class="cd-h-tags">
                <span class="codex-badge red">武器：${en.weaponName}</span>
                <span class="codex-badge blue">生命 ${en.hp}${en.armor ? ` / 护甲 ${en.armor}` : ''}</span>
              </div>
            </div>
          </div>
          <div class="cd-desc">${ENEMY_NOTES[en.id] || '海港走私武装战斗人员。'}</div>
          <div class="cd-stats">
            ${statRow('生命值', `${en.hp}`, (en.hp / 400) * 100)}
            ${statRow('护甲值', `${en.armor || 0}`, ((en.armor || 0) / 120) * 100)}
            ${statRow('移动速度', `${en.speed} m/s`, (en.speed / 5) * 100)}
            ${statRow('单发基础伤害', `${en.damage}`, (en.damage / 60) * 100)}
          </div>
        `,
      });
    }
  }

  let curKey = selectedKey;
  if (!items.some(it => it.key === curKey)) {
    curKey = items[0]?.key || null;
  }

  listEl.innerHTML = '';
  let lastSec = null;
  for (const it of items) {
    if (it.section !== lastSec) {
      lastSec = it.section;
      const sec = document.createElement('div');
      sec.className = 'codex-sec';
      sec.textContent = it.section;
      listEl.appendChild(sec);
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `codex-row${it.key === curKey ? ' active' : ''}`;
    btn.innerHTML = `
      <span class="codex-row-ico">${it.icon || ''}</span>
      <span class="codex-row-meta">
        <div class="codex-row-name">${it.name}</div>
        <div class="codex-row-sub"><span>${it.sub}</span>${it.badge ? `<span class="codex-badge">${it.badge}</span>` : ''}</div>
      </span>
    `;
    btn.addEventListener('click', () => {
      game.audio?.playUiClick?.();
      renderCodexContent(game, activeTab, it.key);
    });
    listEl.appendChild(btn);
  }

  const chosen = items.find(it => it.key === curKey);
  detailEl.innerHTML = chosen
    ? chosen.renderDetail()
    : '<div class="cd-desc">暂无条目</div>';
  game._codexNav = {
    activeTab,
    keys: items.map(it => it.key),
    curKey,
  };
  listEl.querySelector('.codex-row.active')?.scrollIntoView?.({ block: 'nearest' });
}

export function applyCodexAndGuides(GameClass) {
  const proto = GameClass.prototype;
  if (proto._codexAndGuidesPatched) return;
  proto._codexAndGuidesPatched = true;

  const origClearWorld = proto.clearWorld;
  const origRenderZoneGeometry = proto.renderZoneGeometry;
  const origSpawnPickup = proto.spawnPickup;
  const origCollectPickup = proto.collectPickup;
  const origRebuildLive = proto.rebuildLiveVisualsAfterAssets;
  const origExplodeBarrel = proto.explodeBarrel;
  const origDamagePlayer = proto.damagePlayer;
  const origCheckRoomClear = proto.checkRoomClear;
  const origStepSimulation = proto.stepSimulation;
  const origSyncVisuals = proto.syncVisuals;
  const origDrawCrosshair = proto.drawCrosshair;
  const origBindUI = proto.bindUI;
  const origBindInputs = proto.bindInputs;
  const origExposeAgentHook = proto.exposeAgentHook;

  // 1. 清理动态冲击波与引导箭头引用
  proto.clearWorld = function clearWorld(...args) {
    this._eventChevrons = [];
    if (this._barrelShockRings) {
      for (const r of this._barrelShockRings) {
        this.dynamicGroup?.remove(r.mesh);
        r.mesh?.geometry?.dispose?.();
        r.mat?.dispose?.();
      }
      this._barrelShockRings = [];
    }
    return origClearWorld.apply(this, args);
  };

  // 2. 战区构建后：将油桶设为 1 枪瞬爆（15 HP），并在黑市/救援房入口铺设 3D 动态发光指引箭标
  proto.renderZoneGeometry = function renderZoneGeometry(layout, opts) {
    const res = origRenderZoneGeometry.call(this, layout, opts);
    for (const b of this.barrels || []) {
      b.hp = 15;
    }
    this._eventChevrons = [];
    for (const r of layout?.rooms || []) {
      if (r.isEventRoom) {
        const chev = buildEventEntranceChevrons(this, r);
        if (chev) this._eventChevrons.push(chev);
      }
    }
    return res;
  };

  // 3. 地面掉落武器挂载彩色 3D 垂直光柱，全房一眼识别枪械掉落
  proto.spawnPickup = function spawnPickup(...args) {
    const res = origSpawnPickup.apply(this, args);
    const last = this.pickups?.[this.pickups.length - 1];
    if (last?.kind === 'weapon') attachWeaponLootBeam(last);
    return res;
  };

  proto.rebuildLiveVisualsAfterAssets = function rebuildLiveVisualsAfterAssets(...args) {
    const res = origRebuildLive.apply(this, args);
    for (const pk of this.pickups || []) {
      if (!pk.collected && pk.kind === 'weapon') attachWeaponLootBeam(pk);
    }
    return res;
  };

  // 3b. F 键替换武器时将旧枪丢回地面（保留剩余弹匣/备弹 + 3D 光柱与铭牌，支持随时按 F 换回）
  proto.collectPickup = function collectPickup(p) {
    if (!p || p.collected || p.kind !== 'weapon' || !p.weaponId) {
      return origCollectPickup.call(this, p);
    }
    const cfg = WEAPONS[p.weaponId];
    if (!cfg || !this.player?.slots) {
      return origCollectPickup.call(this, p);
    }

    const capMult = this.ownedUpgrades?.has('Backpack') ? 2.5 : 1.0;
    const magCap = this.ownedUpgrades?.has('ExtMagazine') ? cfg.extMag : cfg.mag;
    const maxRes = Math.round(cfg.maxReserve * capMult);
    const existingIdx = this.player.slots.findIndex((s, i) => i <= 2 && s && s.id === cfg.id);

    if (existingIdx >= 0) {
      if (Number.isFinite(p.savedMag) || Number.isFinite(p.savedReserve)) {
        p.collected = true;
        this.dynamicGroup?.remove(p.mesh);
        const s = this.player.slots[existingIdx];
        const total = Math.max(0, Math.round((p.savedMag || 0) + (p.savedReserve || 0)));
        const toMag = Math.min(Math.max(0, magCap - s.mag), total);
        s.mag += toMag;
        s.reserve = Math.min(maxRes, s.reserve + Math.max(0, total - toMag));
        this.audio?.playPickup?.('ammo');
        this.showRadioToast?.(`${cfg.shortName || cfg.name} 余弹已回收`, 1.5);
        this.updateHUD?.();
        return;
      }
      return origCollectPickup.call(this, p);
    }

    const slots = this.player.slots;
    const targetSlot = !slots[0] ? 0 : !slots[1] ? 1 : (this.player.activeSlot === 1 ? 1 : 0);
    const replaced = slots[targetSlot] ? { ...slots[targetSlot] } : null;
    const hadSavedAmmo = Number.isFinite(p.savedMag) && Number.isFinite(p.savedReserve);
    const dropBaseX = Number.isFinite(p.x) ? p.x : this.player.x;
    const dropBaseZ = Number.isFinite(p.z) ? p.z : this.player.z;
    const dropRoom = Number.isFinite(p.roomIndex) ? p.roomIndex : this.activeRoomIndex;

    const out = origCollectPickup.call(this, p);

    const equipped = this.player.slots[targetSlot];
    if (hadSavedAmmo && equipped && equipped.id === cfg.id) {
      equipped.mag = Math.max(0, Math.min(magCap, Math.round(p.savedMag)));
      equipped.reserve = Math.max(0, Math.min(maxRes, Math.round(p.savedReserve)));
    }

    if (replaced && replaced.id && replaced.id !== cfg.id && WEAPONS[replaced.id]) {
      let dx = dropBaseX;
      let dz = dropBaseZ;
      const overlapsOther = (cx, cz) => (this.pickups || []).some(
        pk => !pk.collected && pk.kind === 'weapon' && Math.hypot(pk.x - cx, pk.z - cz) < 0.55
      );
      if (!Number.isFinite(p.x) || overlapsOther(dx, dz)) {
        const offsets = [
          [0, 0.55], [0.55, 0], [-0.55, 0], [0, -0.55],
          [0.5, 0.5], [-0.5, 0.5], [0.5, -0.5], [-0.5, -0.5],
        ];
        for (const [ox, oz] of offsets) {
          const cx = dropBaseX + ox;
          const cz = dropBaseZ + oz;
          const clear = this._isCircleClear
            ? this._isCircleClear(cx, cz, 0.35)
            : !this.isBlockedTile?.(this.worldToTileX(cx), this.worldToTileY(cz));
          if (clear && !overlapsOther(cx, cz)) {
            dx = cx;
            dz = cz;
            break;
          }
        }
      }

      this.spawnPickup('weapon', dx, dz, dropRoom, replaced.id);
      const dropped = this.pickups?.[this.pickups.length - 1];
      if (dropped && dropped.kind === 'weapon' && dropped.weaponId === replaced.id) {
        dropped.savedMag = replaced.mag;
        dropped.savedReserve = replaced.reserve;
        dropped.droppedByPlayer = true;
      }
      const oldCfg = WEAPONS[replaced.id];
      this.showRadioToast?.(`装备 ${cfg.shortName || cfg.name} · 卸下 ${oldCfg.shortName || oldCfg.name}`, 1.8);
    }

    this.updateHUD?.();
    return out;
  };

  // 4. 高爆燃油桶重做：6.4m 范围、165×1.65=272 核心必杀爆伤 + 击退眩晕点燃，且玩家自伤友好可控
  proto.explodeBarrel = function explodeBarrel(b) {
    if (!b || !b.alive) return;
    const bRoom = this.layout?.rooms?.[b.roomIndex];
    if (bRoom && (bRoom.isCombatRoom || bRoom.isBossRoom) && bRoom.state === 'UNVISITED') {
      b.hp = 15;
      return;
    }
    b.alive = false;
    this.dynamicGroup?.remove(b.mesh);
    spawnBarrelShockRing(this, b.x, b.z, 6.4);
    this.spawnDamageNumber(b.x, 2.25, b.z, '高爆油桶!', 'crit');

    this._barrelBlastDepth = (this._barrelBlastDepth || 0) + 1;
    try {
      this.explodeAt(b.x, b.z, 6.4, 165, true, true, true, true);
    } finally {
      this._barrelBlastDepth = Math.max(0, (this._barrelBlastDepth || 1) - 1);
    }

    // 对爆炸边缘侥幸存活的重甲敌兵施加明显震退、0.85s 眩晕与 5.5s 强燃烧
    for (const e of this.enemies || []) {
      if (!e.alive) continue;
      const eRoom = this.layout?.rooms?.[e.roomIndex];
      if (eRoom && (eRoom.isCombatRoom || eRoom.isBossRoom) && eRoom.state === 'UNVISITED') continue;
      const dx = e.x - b.x;
      const dz = e.z - b.z;
      const d = Math.hypot(dx, dz);
      if (d <= 6.4 + (e.cfg?.radius || 0.6)) {
        e.burnTimer = Math.max(e.burnTimer || 0, 5.5);
        if (!e.cfg.isBoss) {
          e.stunTimer = Math.max(e.stunTimer || 0, 0.85);
          const len = d > 0.05 ? d : 1;
          const pushed = this.resolveCircleMove(e.x, e.z, (dx / len) * 1.15, (dz / len) * 1.15, e.cfg.radius);
          e.x = pushed.x;
          e.z = pushed.z;
        }
      }
    }
  };

  proto.damagePlayer = function damagePlayer(rawDamage, killerName, weaponName, sourceX = null, sourceZ = null) {
    let dmg = rawDamage;
    if ((this._barrelBlastDepth || 0) > 0) {
      // 玩家被自己引爆的油桶（含连锁引爆）波及时减半自伤，保证“炸怪爽、不误秒自己”
      dmg = Math.min(48, Math.round(rawDamage * 0.45));
    }
    return origDamagePlayer.call(this, dmg, killerName, weaponName, sourceX, sourceZ);
  };

  // 5. 清房后（待选完强化返回战斗瞬间）主动弹出黑市营地 / 救援信标精简播报
  proto.checkRoomClear = function checkRoomClear(roomIdx) {
    const room = this.layout?.rooms?.[roomIdx];
    const wasCleared = room?.state === 'CLEARED';
    origCheckRoomClear.call(this, roomIdx);
    if (!wasCleared && room?.state === 'CLEARED' && !room.isBossRoom) {
      const evRoom = this.layout?.rooms?.find(r => r.isEventRoom && !r.explored);
      if (evRoom && roomIdx === 1) {
        const sideText = evRoom.sideDir > 0 ? '右侧翼' : '左侧翼';
        const msg = evRoom.eventType === 'market'
          ? `${sideText}黑市已开`
          : `${sideText}救援已亮`;
        this._pendingMarketToast = { msg, dur: 3.4 };
      } else if (evRoom && this.layout?.exitPortal?.active) {
        const msg = evRoom.eventType === 'market'
          ? '闸口已开 · 黑市未访'
          : '闸口已开 · 救援未访';
        this._pendingMarketToast = { msg, dur: 3.4 };
      }
    }
  };

  // 6. 更新油桶冲击波与地面指引箭标动态脉冲，并在重返战斗时立即弹出黑市指引播报
  proto.stepSimulation = function stepSimulation(dt) {
    updateBarrelShockRings(this, dt);
    return origStepSimulation.call(this, dt);
  };

  proto.syncVisuals = function syncVisuals(dt) {
    origSyncVisuals.call(this, dt);
    if (this.phase === 'playing' && this._pendingMarketToast) {
      const toast = this._pendingMarketToast;
      this._pendingMarketToast = null;
      this.showRadioToast(toast.msg, toast.dur);
    }
    const t = performance.now() * 0.006;
    for (const group of this._eventChevrons || []) {
      const done = Boolean(group.evRoom?.explored);
      for (const ch of group.chevrons) {
        const wave = 0.5 + 0.5 * Math.sin(t - ch.phase);
        ch.mat.opacity = done ? (0.16 + wave * 0.14) : (0.38 + wave * 0.52);
      }
    }
  };

  // 7. 绘制地面武器名称标签、黑市摊位标牌与清房后动态导航箭头
  proto.drawCrosshair = function drawCrosshair() {
    origDrawCrosshair.call(this);
    drawWorldLabelsAndGuides(this);
  };

  // 8. 绑定 Tab 装备与全军械图鉴面板
  proto.bindUI = function bindUI(...args) {
    origBindUI.apply(this, args);
    const modal = ensureCodexModalDom();
    ensureHudCodexButton(this);

    let activeTab = 'loadout';
    const openCodex = (tab = 'loadout') => {
      if (this.phase !== 'playing') return;
      activeTab = tab;
      this._codexOpen = true;
      this.phase = 'paused';
      this.mouseDownL = false;
      this.keys?.clear?.();
      this.hideLiveOverlays?.();
      document.body.classList.remove('playing-cursor');
      modal.querySelectorAll('.codex-tab').forEach(b => b.classList.toggle('active', b.dataset.ctab === activeTab));
      renderCodexContent(this, activeTab, null);
      modal.classList.remove('hidden');
    };

    const closeCodex = () => {
      if (!this._codexOpen) return;
      this._codexOpen = false;
      modal.classList.add('hidden');
      if (this.phase === 'paused') {
        this.phase = 'playing';
        document.body.classList.add('playing-cursor');
      }
    };

    this._toggleCodexModal = (forcedTab = null) => {
      if (this._codexOpen && !forcedTab) closeCodex();
      else if (this._codexOpen && forcedTab) {
        activeTab = forcedTab;
        modal.querySelectorAll('.codex-tab').forEach(b => b.classList.toggle('active', b.dataset.ctab === activeTab));
        renderCodexContent(this, activeTab, null);
      } else if (this.phase === 'playing') openCodex(forcedTab || 'loadout');
    };

    modal.querySelectorAll('.codex-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        this.audio?.playUiClick?.();
        activeTab = btn.dataset.ctab;
        modal.querySelectorAll('.codex-tab').forEach(b => b.classList.toggle('active', b.dataset.ctab === activeTab));
        renderCodexContent(this, activeTab, null);
      });
    });

    document.getElementById('codex-close-btn')?.addEventListener('click', () => {
      this.audio?.playUiClick?.();
      closeCodex();
    });

    modal.addEventListener('click', e => {
      if (e.target === modal) closeCodex();
    });

    // 若用户在图鉴打开时按 Esc，优先关图鉴而非叠开暂停窗
    const baseTogglePause = this._togglePause;
    if (typeof baseTogglePause === 'function') {
      this._togglePause = (...tArgs) => {
        if (this._codexOpen) {
          closeCodex();
          return;
        }
        return baseTogglePause(...tArgs);
      };
    }
  };

  proto.bindInputs = function bindInputs() {
    origBindInputs.call(this);
    window.addEventListener('keydown', e => {
      if (e.key === 'Tab') {
        if (this.phase === 'playing' || this._codexOpen) {
          e.preventDefault();
          this._toggleCodexModal?.();
        }
        return;
      }
      if (!this._codexOpen) return;
      const tabOrder = ['loadout', 'arsenal', 'matrix', 'intel'];
      if (e.key >= '1' && e.key <= '4') {
        e.preventDefault();
        this._toggleCodexModal?.(tabOrder[Number(e.key) - 1]);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const nav = this._codexNav;
        if (!nav || !nav.keys.length) return;
        e.preventDefault();
        const cur = Math.max(0, nav.keys.indexOf(nav.curKey));
        const next = (cur + (e.key === 'ArrowDown' ? 1 : -1) + nav.keys.length) % nav.keys.length;
        renderCodexContent(this, nav.activeTab, nav.keys[next]);
      }
    });
  };

  // 9. 补充专项自测：高爆油桶 1 枪引爆、Tab 图鉴 & F 换枪旧枪原位掉落保余弹
  proto.exposeAgentHook = function exposeAgentHook() {
    origExposeAgentHook.call(this);
    const hook = window.__omGame;
    if (!hook) return;

    const baseGetState = hook.getState;
    if (baseGetState) {
      hook.getState = () => {
        const st = baseGetState();
        const slots = this.player?.slots || [];
        return {
          ...st,
          primarySlots: [
            slots[0] ? { id: slots[0].id, mag: slots[0].mag, reserve: slots[0].reserve } : null,
            slots[1] ? { id: slots[1].id, mag: slots[1].mag, reserve: slots[1].reserve } : null,
          ],
          groundWeapons: (this.pickups || [])
            .filter(pk => !pk.collected && pk.kind === 'weapon')
            .map(pk => ({ id: pk.weaponId, x: Number(pk.x.toFixed(2)), z: Number(pk.z.toFixed(2)), savedMag: pk.savedMag ?? null, savedReserve: pk.savedReserve ?? null })),
        };
      };
    }

    const baseSendAction = hook.sendAction;
    hook.sendAction = action => {
      const t = action?.type || action?.name;
      if (t === 'toggleCodex') {
        this._toggleCodexModal?.(action.tab || null);
        return { ok: true, codexOpen: Boolean(this._codexOpen), tab: this._codexNav?.activeTab || null };
      }
      if (t === 'detonateNearestBarrel') {
        const aliveBarrels = (this.barrels || []).filter(b => b.alive && b.roomIndex === this.activeRoomIndex);
        const target = aliveBarrels[0] || (this.barrels || []).find(b => b.alive);
        if (!target) return { ok: false, error: 'no_barrel' };
        this.explodeBarrel(target);
        return { ok: true, x: target.x, z: target.z };
      }
      if (t === 'dropTestWeapon') {
        const wId = action.weaponId || 'VSS';
        const rx = this.player.x + (action.dx ?? 2.8);
        const rz = this.player.z + (action.dz ?? -1.2);
        this.spawnPickup('weapon', rx, rz, this.activeRoomIndex, wId);
        return { ok: true, weaponId: wId };
      }
      if (t === 'equipTestPair') {
        const w0 = WEAPONS[action.w0 || 'AK74M'];
        const w1 = WEAPONS[action.w1 || 'MP7'];
        if (!w0 || !w1 || !this.player?.slots) return { ok: false };
        this.player.slots[0] = { id: w0.id, mag: action.mag0 ?? 17, reserve: action.res0 ?? 51 };
        this.player.slots[1] = { id: w1.id, mag: w1.mag, reserve: w1.mag * 3 };
        this.player.activeSlot = 0;
        this.player.lastGunSlot = 0;
        this.syncWeaponVisual?.();
        this.updateHUD?.();
        return { ok: true, slot0: this.player.slots[0], slot1: this.player.slots[1] };
      }
      return baseSendAction(action);
    };

    const baseRunSelfTests = hook.runSelfTests;
    if (baseRunSelfTests) {
      hook.runSelfTests = () => {
        const res = baseRunSelfTests();
        const barrelOneShotOk = (this.barrels || []).every(b => !b.alive || b.hp <= 15);
        const codexDomOk = Boolean(document.getElementById('codex-modal') && document.getElementById('btn-codex'));
        const evRoom = (this.layout?.rooms || []).find(r => r.isEventRoom);
        const marketLayoutOk = !evRoom || (typeof evRoom.doorWorldX === 'number' && typeof evRoom.sideDir === 'number');
        // 专项回归自测：双主槽满时 F 换枪必须将旧枪丢回地面并精确保留余弹，再次拾取可无损换回
        let weaponSwapDropOk = false;
        if (this.player?.slots && this.pickups && this.dynamicGroup) {
          const savedSlots = this.player.slots.map(s => (s ? { ...s } : null));
          const savedActive = this.player.activeSlot;
          const savedLastGun = this.player.lastGunSlot;
          const savedToast = this.showRadioToast;
          const beforeCount = this.pickups.length;
          this.showRadioToast = () => {};
          try {
            this.player.slots[0] = { id: 'AK74M', mag: 17, reserve: 51 };
            this.player.slots[1] = { id: 'MP7', mag: 25, reserve: 75 };
            this.player.activeSlot = 0;
            this.spawnPickup('weapon', this.player.x + 1.1, this.player.z, this.activeRoomIndex, 'VSS');
            const vssPk = this.pickups[this.pickups.length - 1];
            this.collectPickup(vssPk);
            const droppedAk = this.pickups.slice(beforeCount).find(pk => !pk.collected && pk.kind === 'weapon' && pk.weaponId === 'AK74M');
            const step1Ok = Boolean(
              this.player.slots[0]?.id === 'VSS' &&
              droppedAk &&
              droppedAk.savedMag === 17 &&
              droppedAk.savedReserve === 51
            );
            let step2Ok = false;
            if (droppedAk) {
              this.collectPickup(droppedAk);
              const droppedVss = this.pickups.slice(beforeCount).find(pk => !pk.collected && pk.kind === 'weapon' && pk.weaponId === 'VSS');
              step2Ok = Boolean(
                this.player.slots[0]?.id === 'AK74M' &&
                this.player.slots[0]?.mag === 17 &&
                this.player.slots[0]?.reserve === 51 &&
                droppedVss
              );
            }
            weaponSwapDropOk = step1Ok && step2Ok;
          } finally {
            this.showRadioToast = savedToast;
            for (let i = this.pickups.length - 1; i >= beforeCount; i--) {
              const pk = this.pickups[i];
              if (pk?.mesh) this.dynamicGroup.remove(pk.mesh);
              this.pickups.pop();
            }
            this.player.slots = savedSlots;
            this.player.activeSlot = savedActive;
            this.player.lastGunSlot = savedLastGun;
            this.syncWeaponVisual?.();
            this.updateHUD?.();
          }
        }
        return {
          ...res,
          barrel_oneshot_lethal: barrelOneShotOk,
          codex_modal_ready: codexDomOk,
          market_guide_anchors_ready: marketLayoutOk,
          weapon_swap_drops_old_to_ground: weaponSwapDropOk,
        };
      };
    }
  };
}
