// 海港突击 · HARBOR ASSAULT — POBG 风格极简图标化 UI 适配层（兼容最新 3D 引擎特性）
import * as THREE from '../vendor/three.module.min.js';
import {
  DIFFICULTIES,
  WEAPONS,
  MELEE_SPEC,
  GRENADE_SPEC,
  TACTICAL_GADGETS,
  BASE_UPGRADES,
  BINGO_BONUSES,
  ZONES,
  MISSIONS,
} from './data.js';
import {
  getWeaponSilhouette,
  AMMO_ICONS,
  HUD_ICONS,
  MISSION_ICONS,
  getUpgradeIcon,
  UPGRADE_SHORT_DESC,
  UPGRADE_SHORT_TITLE,
} from './pobgIcons.js';

const DIFF_SHORT = { easy: '新兵', normal: '标准', hard: '老兵' };
const ZONE_SHORT = { yard: '堆场', fuel: '油库', customs: '货仓', berth: '泊位' };
const STARTER_SHORT = { BasicSawedOff: '短喷', BasicPistol: '手枪', BasicCrossbow: '弩枪' };

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function formatTime(sec) {
  const cs = Math.floor(Math.max(0, sec) * 100 + 1e-6);
  const mins = Math.floor(cs / 6000);
  const secs = Math.floor((cs % 6000) / 100);
  const rem = cs % 100;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(rem).padStart(2, '0')}`;
}

function shortenBanner(main, sub) {
  if (!main) return [main, sub];
  if (main.includes('破甲硬直')) return ['铁锚统领破甲', '警戒封锁圈收紧'];
  if (main.includes('呼叫空降增援')) return ['空降增援抵达', ''];
  if (main.includes('终局泊位')) return ['深水泊位', '终局船坞'];
  if (main.startsWith('装备 ')) return [main.replace('装备 ', '').split(' ')[0], '已装备'];
  if (main.startsWith('解锁 ')) return [main.replace('解锁 ', '').split('//')[0].trim(), '连线激能'];
  return [main, sub];
}

export function applyPobgUi(GameClass) {
  const proto = GameClass.prototype;
  const origStartNewRun = proto.startNewRun;
  const origShowBanner = proto.showBanner;
  const origUpdatePickups = proto.updatePickups;

  proto.resetUiCache = function resetUiCache() {
    this._lastBuffSig = null;
    this._lastZonePipSig = null;
    this._lastAmmoIco = null;
    this._lastSlotSig = null;
    this._lastPromptSig = null;
  };

  proto.startNewRun = function startNewRun(...args) {
    this.resetUiCache();
    return origStartNewRun.apply(this, args);
  };

  proto.showBanner = function showBanner(main, sub, dur = 1.8) {
    const [m, s] = shortenBanner(main, sub);
    return origShowBanner.call(this, m, s, dur);
  };

  proto.updateStarterPreview = function updateStarterPreview() {
    const el = document.getElementById('starter-preview');
    if (!el) return;
    const w = WEAPONS[this.starterId];
    if (!w) return;
    const mk = (lbl, v) => `${lbl} ${'●'.repeat(v)}${'○'.repeat(5 - v)}`;
    el.textContent = w.stats
      ? `${w.name} · ${w.tagline} · ${mk('威', w.stats.power)}  ${mk('速', w.stats.rate)}`
      : `${w.name} · ${w.tagline || ''}`;
  };

  // POBG 初始武器三格横排剪影按钮
  proto.buildStarterCards = function buildStarterCards() {
    const wrap = document.getElementById('starter-picker');
    if (!wrap) return;
    const starters = ['BasicSawedOff', 'BasicPistol', 'BasicCrossbow'];
    wrap.innerHTML = starters.map(id => {
      const w = WEAPONS[id];
      const active = id === this.starterId ? ' active' : '';
      return `<button type="button" class="starter-card${active}" data-starter="${id}" title="${w?.name || id}">${getWeaponSilhouette(id, 2)}<span>${STARTER_SHORT[id] || w?.shortName || id}</span></button>`;
    }).join('');
    wrap.querySelectorAll('.starter-card').forEach(btn => {
      btn.addEventListener('mouseenter', () => this.audio?.playUiHover?.());
      btn.addEventListener('click', () => {
        this.audio?.unlock?.();
        this.audio?.playUiClick?.();
        wrap.querySelectorAll('.starter-card').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.starterId = btn.dataset.starter;
        this.playerVisual?.setWeaponModel?.(WEAPONS[this.starterId]?.modelType || 'pistol');
        this.updateStarterPreview();
      });
    });
    this.updateStarterPreview();
  };

  proto.refreshTitleUI = function refreshTitleUI() {
    const nBest = this.save.bestTime.normal !== null ? formatTime(this.save.bestTime.normal) : '--:--';
    const hBest = this.save.bestTime.hard !== null ? formatTime(this.save.bestTime.hard) : '--:--';
    const bestEl = document.getElementById('best-record');
    if (bestEl) bestEl.textContent = this.save.bestTime.hard !== null ? `${nBest} / ${hBest}` : nBest;

    const stripEl = document.getElementById('missions-strip');
    if (stripEl) {
      stripEl.innerHTML = MISSIONS.map(m => {
        const val = Math.min(m.target, this.save.missions[m.id] || 0);
        const done = val >= m.target;
        const ico = MISSION_ICONS[m.id] || HUD_ICONS.trophy;
        return `<span class="medal-ico${done ? ' done' : ''}" title="${m.label} (${val}/${m.target})">${ico}</span>`;
      }).join('');
    }
    this.updateStarterPreview();
  };

  // 拾取提示：紧凑图标 + 武器对比箭标 + 黑市摊位/救援信标交互提示
  proto.updatePickups = function updatePickups(dt) {
    origUpdatePickups.call(this, dt);
    const promptEl = document.getElementById('pickup-prompt');
    if (!promptEl || promptEl.classList.contains('hidden')) {
      this._lastPromptSig = null;
      return;
    }

    // 优先展示黑市摊位与救援信标提示（不被补给箱默认文案覆写）
    for (const st of this.marketStalls || []) {
      if (!st.purchased && Math.hypot(st.worldX - this.player.x, st.worldZ - this.player.z) < 2.65) {
        const costBadge = st.costChips > 0
          ? `<em style="font-style:normal;color:#fcd34d;margin-left:6px;font-weight:800;">${st.costChips}筹码</em>`
          : `<em style="font-style:normal;color:#fb7185;margin-left:6px;font-weight:800;">-${st.costHp}生命</em>`;
        let html;
        if (st.kind === 'weapon' && WEAPONS[st.weaponId]) {
          const w = WEAPONS[st.weaponId];
          const cur = this.currentWeaponCfg() || WEAPONS[this.starterId];
          const cmp = (lbl, a, b) => `<em style="font-style:normal;font-size:10px;color:${a > b ? '#34d399' : a < b ? '#f87171' : '#94a3b8'};margin-left:4px;">${lbl}${a > b ? '▲' : a < b ? '▼' : '·'}</em>`;
          html = `<kbd>F</kbd>${getWeaponSilhouette(w.id)}<span>${w.shortName}</span>${cmp('威', w.damage * (w.pellets || 1), (cur?.damage || 40) * (cur?.pellets || 1))}${cmp('速', 1 / w.fireRate, 1 / (cur?.fireRate || 0.2))}${costBadge}`;
        } else if (st.kind === 'supply') {
          html = `<kbd>F</kbd>${HUD_ICONS.syringe}<span>战术补给包</span>${costBadge}`;
        } else {
          html = `<kbd>F</kbd>${HUD_ICONS.bingo}<span>黑市矩阵模块</span>${costBadge}`;
        }
        if (promptEl.innerHTML !== html) promptEl.innerHTML = html;
        return;
      }
    }
    for (const rb of this.rescueBeacons || []) {
      if (!rb.active && !rb.completed && Math.hypot(rb.worldX - this.player.x, rb.worldZ - this.player.z) < 2.8) {
        const html = `<kbd>F</kbd>${HUD_ICONS.bolt}<span>启动海难信标 · 坚守 15s</span>`;
        if (promptEl.innerHTML !== html) promptEl.innerHTML = html;
        return;
      }
    }

    let html = `<kbd>F</kbd>${HUD_ICONS.crate}<span>军械补给箱</span>`;
    for (const p of this.pickups) {
      if (!p.collected && p.kind === 'weapon' && Math.hypot(this.player.x - p.x, this.player.z - p.z) < 2.6) {
        const w = WEAPONS[p.weaponId];
        const heldSame = this.player.slots.some((s, i) => i <= 2 && s && s.id === p.weaponId);
        const cur = this.currentWeaponCfg() || WEAPONS[this.starterId];
        if (heldSame) {
          html = `<kbd>F</kbd>${getWeaponSilhouette(p.weaponId)}<span>${w?.shortName || p.weaponId} · 补充满弹</span>`;
        } else if (w) {
          const cmp = (lbl, a, b) => {
            const col = a > b ? '#34d399' : a < b ? '#f87171' : '#94a3b8';
            const arrow = a > b ? '▲' : a < b ? '▼' : '·';
            return `<em style="font-style:normal;font-size:10px;color:${col};margin-left:5px;">${lbl}${arrow}</em>`;
          };
          const nDps = w.damage * (w.pellets || 1);
          const cDps = (cur?.damage || 40) * (cur?.pellets || 1);
          html = `<kbd>F</kbd>${getWeaponSilhouette(p.weaponId)}<span>${w.shortName || w.name}</span>${cmp('威', nDps, cDps)}${cmp('速', 1 / w.fireRate, 1 / (cur?.fireRate || 0.2))}${cmp('匣', w.mag, cur?.mag || 15)}`;
        }
        break;
      }
    }
    if (promptEl.innerHTML !== html) {
      promptEl.innerHTML = html;
    }
  };

  // POBG 布局局内 HUD（左上计时 / 右上残敌 / 中下核心弹药血条 / 右下竖排5槽剪影 / 左下紧凑雷达）
  proto.updateHUD = function updateHUD() {
    if (this.phase === 'title') return;
    const p = this.player;

    const hpPct = clamp((p.hp / p.maxHp) * 100, 0, 100);
    if (typeof this.hpLagDisplay === 'number') {
      this.hpLagDisplay = Math.max(hpPct, this.hpLagDisplay - 1.6);
    }
    const hpFill = document.getElementById('hp-fill');
    hpFill.style.width = `${hpPct}%`;
    hpFill.classList.toggle('low', hpPct <= 33);
    hpFill.classList.toggle('mid', hpPct > 33 && hpPct <= 60);
    hpFill.parentElement.classList.toggle('dark-num', hpPct < 46);
    const hpLagEl = document.getElementById('hp-lag');
    if (hpLagEl) hpLagEl.style.width = `${this.hpLagDisplay ?? hpPct}%`;
    document.getElementById('hp-text').textContent = `${Math.ceil(p.hp)}`;

    const lowHpEl = document.getElementById('lowhp-vignette');
    if (lowHpEl) lowHpEl.classList.toggle('active', hpPct <= 32 && p.hp > 0);

    const armPct = clamp((p.armor / p.maxArmor) * 100, 0, 100);
    document.getElementById('armor-fill').style.width = `${armPct}%`;
    document.getElementById('armor-text').textContent = `${Math.ceil(p.armor)}`;
    const armorRow = document.getElementById('armor-row');
    if (armorRow) armorRow.classList.toggle('zero', p.armor <= 0);

    // 底部微图标状态（翻滚 / 防弹板 / 增伤触发）
    const rollMax = this.ownedUpgrades.has('ShoulderPads') ? this.tuningValues.rollCooldown * 0.5 : this.tuningValues.rollCooldown;
    const rollPct = p.rollCooldown > 0 ? clamp((1 - p.rollCooldown / Math.max(0.1, rollMax)) * 100, 0, 100) : 100;
    const chipRoll = document.getElementById('chip-roll');
    if (chipRoll) chipRoll.classList.toggle('cd', p.rollCooldown > 0);
    const rollBar = document.getElementById('chip-roll-bar');
    if (rollBar) rollBar.style.width = `${rollPct}%`;

    const chipPan = document.getElementById('chip-pan');
    if (chipPan) {
      if (this.ownedUpgrades.has('LuckyPan')) {
        chipPan.classList.remove('hidden');
        chipPan.classList.toggle('cd', p.luckyPanCd > 0);
        const panBar = document.getElementById('chip-pan-bar');
        if (panBar) panBar.style.width = `${p.luckyPanCd > 0 ? clamp((1 - p.luckyPanCd / 7.0) * 100, 0, 100) : 100}%`;
      } else {
        chipPan.classList.add('hidden');
      }
    }

    const bingoNum = document.getElementById('chip-bingo-num');
    if (bingoNum) bingoNum.textContent = String(this.completedLines.size);
    const chipsEl = document.getElementById('hud-chips');
    if (chipsEl) chipsEl.textContent = String(p.chips || 0);

    const buffTags = [];
    if ((p.adrenalineTimer || 0) > 0) buffTags.push('激昂');
    if (p.tacticalRollReady && this.ownedUpgrades.has('TacticalRoll')) buffTags.push('×1.5');
    if (this.ownedUpgrades.has('Patience') && p.idleNoAttackSec >= 2.8) buffTags.push('CRIT');
    const buffEl = document.getElementById('chip-buffs');
    if (buffEl) {
      if (buffTags.length) {
        const bSig = buffTags.join('+');
        if (this._lastBuffSig !== bSig) {
          buffEl.innerHTML = `${HUD_ICONS.bolt}<span>${bSig}</span>`;
          this._lastBuffSig = bSig;
        }
        buffEl.classList.remove('hidden');
      } else {
        buffEl.classList.add('hidden');
      }
    }

    // 左上：计时 + 难度简称 + 4 点战区进度
    const diffEl = document.getElementById('hud-diff');
    if (diffEl) diffEl.textContent = DIFF_SHORT[this.difficultyId] || '普通';
    if (this.layout) {
      const zoneEl = document.getElementById('hud-zone');
      if (zoneEl) zoneEl.textContent = ZONE_SHORT[this.layout.zone.id] || this.layout.zone.name;
      const roomEl = document.getElementById('hud-room');
      if (roomEl) {
        const mainRooms = this.layout.rooms.filter(r => !r.isEventRoom);
        const curRoom = this.layout.rooms[this.activeRoomIndex];
        roomEl.textContent = curRoom?.isEventRoom
          ? (curRoom.eventType === 'market' ? '黑市' : '救援')
          : `${Math.min(this.activeRoomIndex + 1, mainRooms.length)}/${mainRooms.length}`;
      }
      const pipSig = `${this.zoneIndex}`;
      if (this._lastZonePipSig !== pipSig) {
        const pipsEl = document.getElementById('hud-zone-pips');
        if (pipsEl) {
          pipsEl.innerHTML = ZONES.map((z, idx) => {
            const cls = idx < this.zoneIndex ? 'done' : (idx === this.zoneIndex ? 'active' : '');
            return `<i class="zpip ${cls}${z.isBossZone ? ' boss' : ''}" title="${z.name}"></i>`;
          }).join('');
        }
        this._lastZonePipSig = pipSig;
      }
    }
    const timerEl = document.getElementById('hud-timer');
    if (timerEl) timerEl.textContent = formatTime(this.elapsedSec);

    // 中上：Boss 血条（仅在踏入 Boss 战房后显现，尊重战争迷雾，不在整备房提前剧透）
    const boss = this.enemies.find(e => e.alive && e.cfg.isBoss && this.layout?.rooms[e.roomIndex]?.explored);
    const bossWrap = document.getElementById('boss-bar-wrap');
    if (bossWrap) {
      if (boss) {
        bossWrap.classList.remove('hidden');
        document.getElementById('boss-name').textContent = boss.cfg.name.split('//')[0].trim();
        document.getElementById('boss-phase-tag').textContent = boss.bossPhase === 2 ? 'P2 · 缩圈' : 'P1';
        const bPct = clamp((boss.hp / boss.maxHp) * 100, 0, 100);
        const bLag = clamp(((boss.hpLag ?? boss.hp) / boss.maxHp) * 100, 0, 100);
        document.getElementById('boss-hp-fill').style.width = `${bPct}%`;
        const bLagEl = document.getElementById('boss-hp-lag');
        if (bLagEl) bLagEl.style.width = `${bLag}%`;
        document.getElementById('boss-armor-fill').style.width = `${clamp((boss.armor / Math.max(1, boss.maxArmor)) * 100, 0, 100)}%`;
      } else {
        bossWrap.classList.add('hidden');
      }
    }

    // 中下：弹药口径图标 + 弹匣/备弹 + 手雷数
    const slot = this.currentSlotObj();
    const ammoIconEl = document.getElementById('hud-ammo-icon');
    const ammoEl = document.getElementById('weapon-ammo');
    if (slot) {
      let icoKey = 'smg';
      if (slot.id === 'MELEE') {
        icoKey = 'melee';
        document.getElementById('weapon-name').textContent = MELEE_SPEC.name;
        ammoEl.textContent = '∞';
        ammoEl.classList.remove('low');
      } else if (slot.id === 'GRENADE') {
        icoKey = 'grenade';
        const gCfg = TACTICAL_GADGETS[p.activeGadget || 'frag'] || TACTICAL_GADGETS.frag;
        document.getElementById('weapon-name').textContent = gCfg.name;
        ammoEl.innerHTML = `${p.grenadeCount} <small>/ ${GRENADE_SPEC.maxCarried}</small>`;
        ammoEl.classList.toggle('low', p.grenadeCount <= 0);
      } else {
        const cfg = WEAPONS[slot.id];
        icoKey = cfg?.ammoType || 'smg';
        document.getElementById('weapon-name').textContent = cfg?.shortName || cfg?.name || slot.id;
        ammoEl.innerHTML = `${slot.mag} <small>/ ${slot.reserve}</small>`;
        const cap = this.ownedUpgrades.has('ExtMagazine') ? (cfg?.extMag || 1) : (cfg?.mag || 1);
        ammoEl.classList.toggle('low', cap >= 4 && slot.mag / cap <= 0.25);
      }
      if (ammoIconEl && this._lastAmmoIco !== icoKey) {
        ammoIconEl.innerHTML = AMMO_ICONS[icoKey] || AMMO_ICONS.smg;
        this._lastAmmoIco = icoKey;
      }
    }
    const gCfgNow = TACTICAL_GADGETS[p.activeGadget || 'frag'] || TACTICAL_GADGETS.frag;
    const gTagEl = document.getElementById('hud-gadget-tag');
    if (gTagEl) gTagEl.textContent = gCfgNow.shortName;
    const nadeNumEl = document.getElementById('hud-nade-count');
    if (nadeNumEl) {
      nadeNumEl.textContent = String(p.grenadeCount);
      nadeNumEl.parentElement.classList.toggle('empty', p.grenadeCount <= 0);
    }

    // 右下：POBG 竖排 5 槽武器剪影堆叠（槽位 5 随当前战术副具实时切换图标，重复按 5 / T 循环切换）
    const slotSig = `${p.activeSlot}|${p.grenadeCount}|${gCfgNow.id}|${p.slots.map(s => (s ? s.id : '-')).join(',')}`;
    if (this._lastSlotSig !== slotSig) {
      this._lastSlotSig = slotSig;
      const bar = document.getElementById('slots-bar');
      bar.innerHTML = '';
      for (let i = 0; i < 5; i++) {
        const s = p.slots[i];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `slot-item${p.activeSlot === i ? ' active' : ''}${!s ? ' empty' : ''}`;
        const label = !s ? '未装备' : (s.id === 'MELEE' ? MELEE_SPEC.name : (s.id === 'GRENADE' ? `${gCfgNow.name} (T切换)` : (WEAPONS[s.id]?.shortName || s.id)));
        btn.title = `[${i + 1}] ${label}`;
        const qtyHtml = s && s.id === 'GRENADE' ? `<span class="slot-qty">×${p.grenadeCount}</span>` : '';
        const silId = s?.id === 'GRENADE' ? (gCfgNow.id === 'frag' ? 'GRENADE' : `GADGET_${gCfgNow.id}`) : s?.id;
        btn.innerHTML = `${qtyHtml}${getWeaponSilhouette(silId, i)}<span class="slot-key">${i + 1}</span>`;
        if (s) btn.addEventListener('click', () => this.switchSlot(i));
        bar.appendChild(btn);
      }
    }

    // 右上残敌数（仅统计已侦察区域的活跃敌兵，尊重战争迷雾）
    const aliveTotal = this.enemies.filter(e => e.alive && this.layout?.rooms[e.roomIndex]?.explored).length + (this.parachutes || []).filter(pc => this.layout?.rooms[pc.roomIndex]?.explored).length;
    const aliveEl = document.getElementById('hud-alive');
    if (aliveEl) {
      aliveEl.textContent = String(aliveTotal);
      aliveEl.parentElement.classList.toggle('clear', aliveTotal === 0);
    }
    const metaEl = document.getElementById('minimap-meta');
    if (metaEl) metaEl.textContent = `✓ ${this.runStats.roomsCleared}`;
  };

  // 图标化战术矩阵升级界面（零设计术语 + 悬停预连线发光与悬停音效）
  proto.renderBingoModal = function renderBingoModal() {
    const gridEl = document.getElementById('bingo-grid');
    const choicesEl = document.getElementById('upgrade-choices');
    const bonusEl = document.getElementById('bonus-choices');
    const boardWrap = document.getElementById('bingo-board-wrap');

    document.getElementById('bingo-counter').innerHTML =
      `${HUD_ICONS.bingo}<span>已连线 ${this.completedLines.size}</span>`;

    if (this.pendingBonusMode) {
      document.getElementById('bingo-title').textContent = '★ 连线激能';
      document.getElementById('bingo-kicker').textContent = '1 / 2 / 3';
      boardWrap.classList.add('hidden');
      bonusEl.classList.remove('hidden');
      bonusEl.innerHTML = '';
      this.pendingBonusChoices.forEach((b, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-card bonus';
        const title = b.title;
        const desc = b.desc;
        btn.innerHTML = `
          <div class="choice-ico"><span class="choice-key">${idx + 1}</span>${getUpgradeIcon(b.id)}</div>
          <div class="choice-body">
            <div class="choice-top"><span>${title}</span></div>
            <div class="choice-desc">${desc}</div>
          </div>
        `;
        btn.addEventListener('mouseenter', () => this.audio?.playUiHover?.());
        btn.addEventListener('click', () => this.selectBingoBonus(idx));
        bonusEl.appendChild(btn);
      });
      return;
    }

    document.getElementById('bingo-title').textContent = '战术矩阵';
    document.getElementById('bingo-kicker').textContent = '1 / 2 / 3';
    boardWrap.classList.remove('hidden');
    bonusEl.classList.add('hidden');

    gridEl.innerHTML = '';
    const cellDomMap = new Map();
    const candMap = new Map(this.pendingCandidates.map((c, i) => [c.id, i + 1]));

    const clearPreview = () => {
      for (const el of cellDomMap.values()) el.classList.remove('preview-target', 'preview-line');
    };
    const highlightCandidate = (cell) => {
      clearPreview();
      this.audio?.playUiHover?.();
      cellDomMap.get(cell.id)?.classList.add('preview-target');
      if (typeof this.wouldCompleteLine === 'function') {
        const preview = this.wouldCompleteLine(cell);
        if (preview?.triggers) {
          for (const id of preview.lineIds) cellDomMap.get(id)?.classList.add('preview-line');
        }
      }
    };

    for (const cell of this.bingoBoard) {
      const div = document.createElement('div');
      const cIdx = candMap.get(cell.id);
      const unifiedName = cell.title;
      div.className = `bcell${cell.owned ? ' owned' : ''}${cell.inBingoLine ? ' bingo-line' : ''}${cIdx ? ' candidate' : ''}`;
      div.title = `${unifiedName} · ${cell.desc}`;
      div.innerHTML = `${cIdx ? `<span class="cand-idx">${cIdx}</span>` : ''}${cell.owned ? '<span class="owned-dot">✓</span>' : ''}${getUpgradeIcon(cell.id)}<span class="bcell-name">${unifiedName}</span>`;
      if (cIdx) {
        div.addEventListener('mouseenter', () => highlightCandidate(cell));
        div.addEventListener('mouseleave', clearPreview);
        div.addEventListener('click', () => this.selectBaseUpgrade(cIdx - 1));
      }
      gridEl.appendChild(div);
      cellDomMap.set(cell.id, div);
    }

    choicesEl.innerHTML = '';
    this.pendingCandidates.forEach((c, idx) => {
      const preview = typeof this.wouldCompleteLine === 'function' ? this.wouldCompleteLine(c) : { triggers: false };
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice-card';
      btn.innerHTML = `
        <div class="choice-ico"><span class="choice-key">${idx + 1}</span>${getUpgradeIcon(c.id)}</div>
        <div class="choice-body">
          <div class="choice-top"><span>${c.title}</span>${preview?.triggers ? '<span class="choice-tag">即将连线</span>' : ''}</div>
          <div class="choice-desc">${c.desc}</div>
        </div>
      `;
      btn.addEventListener('mouseenter', () => highlightCandidate(c));
      btn.addEventListener('mouseleave', clearPreview);
      btn.addEventListener('click', () => this.selectBaseUpgrade(idx));
      choicesEl.appendChild(btn);
    });
  };

  // 暂停面板矩阵页使用统一名称与彩色图标库
  proto.renderPauseBuild = function renderPauseBuild() {
    const mEl = document.getElementById('pause-matrix');
    const bEl = document.getElementById('pause-bonuses');
    if (!mEl || !bEl) return;
    mEl.innerHTML = this.bingoBoard.map(cell => `
      <div class="pm-cell${cell.inBingoLine ? ' line' : cell.owned ? ' owned' : ''}" title="${cell.desc}">
        ${getUpgradeIcon(cell.id)}
        <span>${cell.title}</span>
      </div>
    `).join('');
    const unlockedBonuses = BINGO_BONUSES.filter(b => this.ownedUpgrades.has(b.id));
    bEl.innerHTML = unlockedBonuses.length
      ? unlockedBonuses.map(b => `<span class="bonus-chip">${getUpgradeIcon(b.id)}<span>${b.title}</span></span>`).join('')
      : '<span style="font-size:11px;color:var(--muted);">暂无激能</span>';
  };

  // 行动战报结算界面（进度条 + 致命来源 + 完整战报统计 + 强化徽章）
  proto.showEndModal = function showEndModal(won, isNewRecord) {
    const kickerEl = document.getElementById('end-kicker');
    if (kickerEl) { kickerEl.textContent = ''; kickerEl.style.display = 'none'; }
    document.getElementById('end-title').textContent = won ? '港口肃清' : '突击受挫';
    const killerEl = document.getElementById('end-killer');
    killerEl.classList.toggle('win', won);
    killerEl.innerHTML = won
      ? `${HUD_ICONS.trophy}<span>${DIFF_SHORT[this.difficultyId] || '标准'}难度 · 全四区突破</span>`
      : `${HUD_ICONS.skull}<span>${this.runStats.killer} · ${this.runStats.killerWeapon}</span>`;

    const progEl = document.getElementById('end-progress');
    if (progEl) {
      progEl.innerHTML = ZONES.map((z, i) => {
        const isDone = won || i < this.zoneIndex;
        const isHere = !won && i === this.zoneIndex;
        const icon = isHere ? HUD_ICONS.helmet : (z.isBossZone ? HUD_ICONS.skull : (isDone ? '✓' : String(i + 1)));
        const line = i < ZONES.length - 1 ? `<div class="ep-line${won || i < this.zoneIndex ? ' done' : ''}"></div>` : '';
        return `<div class="ep-node${isDone ? ' done' : ''}${isHere ? ' here' : ''}"><div class="ep-dot">${icon}</div><span>${ZONE_SHORT[z.id] || z.name}</span></div>${line}`;
      }).join('');
    }

    document.getElementById('end-stats').innerHTML = `
      <div class="stat-tile"><span class="st-ico">${HUD_ICONS.clock}</span><strong>${formatTime(this.elapsedSec)}</strong></div>
      <div class="stat-tile"><span class="st-ico">${HUD_ICONS.skull}</span><strong>${this.runStats.kills}</strong></div>
      <div class="stat-tile"><span class="st-ico">${HUD_ICONS.bingo}</span><strong>${this.completedLines.size}</strong></div>
    `;

    const perksEl = document.getElementById('end-perks');
    if (perksEl) {
      const allPerks = [...BASE_UPGRADES, ...BINGO_BONUSES].filter(u => this.ownedUpgrades.has(u.id));
      perksEl.innerHTML = allPerks
        .map(u => `<span class="end-perk-ico" title="${UPGRADE_SHORT_TITLE[u.id] || u.title}">${getUpgradeIcon(u.id)}</span>`)
        .join('');
    }

    document.getElementById('end-record-badge').classList.toggle('hidden', !isNewRecord);
    document.getElementById('btn-end-zone-retry').classList.toggle('hidden', won || !DIFFICULTIES[this.difficultyId].allowZoneRetry);
    document.getElementById('end-modal').classList.remove('hidden');
  };

  // 实机通关修复 1：将龙门吊/炼油塔/巨型货轮等高大背景设施严格置于可玩甲板北侧与外海，根除斜俯视镜头遮挡
  const origRenderZoneGeometry = proto.renderZoneGeometry;
  if (origRenderZoneGeometry) {
    proto.renderZoneGeometry = function renderZoneGeometry(layout, opts) {
      origRenderZoneGeometry.call(this, layout, opts);
      if (!layout || !this.worldGroup) return;
      const minPlayX = layout.toWorldX(layout.bounds.minTx);
      const maxPlayX = layout.toWorldX(layout.bounds.maxTx);
      const mainRooms = layout.rooms.filter(r => !r.isEventRoom);
      const northHorizonZ = mainRooms[mainRooms.length - 1]?.worldCz ?? layout.toWorldZ(layout.bounds.minTy);
      const box = new THREE.Box3();
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      this.worldGroup.updateMatrixWorld(true);
      for (const child of this.worldGroup.children) {
        if (!child.isGroup || child === this.gulls?.root) continue;
        box.setFromObject(child);
        if (box.isEmpty() || box.max.y <= 9.0) continue;
        box.getSize(size);
        box.getCenter(center);
        if (size.z > 35) {
          if (child.position.x < maxPlayX + 18.5) child.position.x = maxPlayX + 19.5;
          continue;
        }
        if (box.max.y > 16.0) {
          child.position.x = minPlayX - 20.0;
          child.position.z = northHorizonZ - 14.0;
          child.scale.set(0.86, 0.78, 0.86);
          continue;
        }
        if (box.max.y > 11.5) {
          const isLeft = center.x < (minPlayX + maxPlayX) * 0.5;
          child.position.x = isLeft ? (minPlayX - 18.5) : (maxPlayX + 18.5);
          child.position.z = northHorizonZ - (isLeft ? 10.0 : 6.0);
          child.rotation.y = isLeft ? 0.08 : (Math.PI - 0.08);
          child.scale.setScalar(0.80);
        }
      }
    };
  }

  // 实机通关修复 2：空降伞兵降低初高、轻量化半透明伞冠并在 IK 前强制刷新伞组世界矩阵（杜绝遮镜与 T-Pose）
  const origSpawnParachuteDrop = proto.spawnParachuteDrop;
  if (origSpawnParachuteDrop) {
    proto.spawnParachuteDrop = function spawnParachuteDrop(...args) {
      origSpawnParachuteDrop.apply(this, args);
      const pc = this.parachutes?.[this.parachutes.length - 1];
      if (!pc?.canopy) return;
      for (const child of pc.canopy.children) {
        if (child === pc.previewVis?.root || !child.isMesh) continue;
        if (child.position.y > 2.8) {
          child.scale.setScalar(0.72);
          child.position.y = 2.55;
          child.castShadow = false;
          child.receiveShadow = false;
          if (child.material) {
            const mat = child.material.clone();
            mat.transparent = true;
            mat.opacity = 0.78;
            mat.side = THREE.DoubleSide;
            child.material = mat;
          }
        } else if (child.position.y > 1.5) {
          child.scale.y *= 0.68;
          child.position.y = 1.98;
        }
      }
      pc.canopy.position.y = 9.5;
      pc.canopy.updateMatrixWorld(true);
      pc.previewVis?.updateAnim?.(0.016, { speed: 1.5, walkCycle: 0.2, action: 'FREE' });
    };
  }

  const origUpdateParachutes = proto.updateParachutes;
  if (origUpdateParachutes) {
    proto.updateParachutes = function updateParachutes(dt) {
      origUpdateParachutes.call(this, dt);
      for (const pc of this.parachutes || []) {
        const t = clamp(pc.elapsed / Math.max(0.01, pc.duration), 0, 1);
        pc.canopy.position.y = 9.5 * Math.pow(1 - t, 1.35);
        pc.canopy.rotation.z *= 0.72;
        pc.canopy.updateMatrixWorld(true);
        pc.previewVis?.updateAnim?.(0, { speed: 1.5, walkCycle: pc.elapsed * 3.4, action: 'FREE' });
      }
    };
  }

  // 实机通关修复 3：放宽撤离闸口触发半径至 2.75m（防止被门柱轻微卡脚），并在标准/新兵清房且低血时保底掉落 1 个绷带
  const origUpdatePlayer = proto.updatePlayer;
  if (origUpdatePlayer) {
    proto.updatePlayer = function updatePlayer(dt) {
      origUpdatePlayer.call(this, dt);
      if (this.phase === 'playing' && this.layout?.exitPortal?.active && !this.zoneTransitioning) {
        const ep = this.layout.exitPortal;
        if (Math.hypot(this.player.x - ep.worldX, this.player.z - ep.worldZ) < 2.75 && this.zoneIndex + 1 < ZONES.length) {
          this.transitionToZone(this.zoneIndex + 1);
        }
      }
    };
  }

  const origCheckRoomClear = proto.checkRoomClear;
  if (origCheckRoomClear) {
    proto.checkRoomClear = function checkRoomClear(roomIdx) {
      const room = this.layout?.rooms?.[roomIdx];
      const wasCleared = room?.state === 'CLEARED';
      origCheckRoomClear.call(this, roomIdx);
      if (!wasCleared && room?.state === 'CLEARED' && room.isCombatRoom && !room.isBossRoom) {
        const diff = DIFFICULTIES[this.difficultyId];
        if (diff && diff.medkitDropScale > 0 && this.player.hp < this.player.maxHp * 0.65) {
          const hasHeal = this.pickups.some(pk => !pk.collected && pk.roomIndex === roomIdx && (pk.kind === 'bandage' || pk.kind === 'firstaid'));
          if (!hasHeal) {
            this.spawnPickup('bandage', room.worldCx, room.worldCz, roomIdx);
          }
        }
      }
    };
  }

  // 实机通关修复 4：升级/暂停弹窗弹出时清空按键状态防卡键，并同步空降敌兵到 enemiesAlive
  const origOpenUpgradeModal = proto.openUpgradeModal;
  if (origOpenUpgradeModal) {
    proto.openUpgradeModal = function openUpgradeModal(...args) {
      origOpenUpgradeModal.apply(this, args);
      if (this.phase === 'upgrade') this.keys?.clear?.();
    };
  }

  const origBindUI = proto.bindUI;
  if (origBindUI) {
    proto.bindUI = function bindUI(...args) {
      origBindUI.apply(this, args);
      if (typeof this._togglePause === 'function') {
        const baseToggle = this._togglePause;
        this._togglePause = (...tArgs) => {
          baseToggle(...tArgs);
          if (this.phase === 'paused') this.keys?.clear?.();
        };
      }
    };
  }

  const origExposeAgentHook = proto.exposeAgentHook;
  if (origExposeAgentHook) {
    proto.exposeAgentHook = function exposeAgentHook(...args) {
      origExposeAgentHook.apply(this, args);
      const hook = window.__omGame;
      if (!hook?.getState) return;
      const baseGetState = hook.getState;
      hook.getState = () => {
        const st = baseGetState();
        return {
          ...st,
          enemiesAlive: this.enemies.filter(e => e.alive).length + (this.parachutes?.length || 0),
        };
      };
    };
  }
}
