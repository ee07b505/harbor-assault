// 海港突击 · 《F.E.A.R. / Intravenous 2》小队战术导演、真实 LKP 搜角、压制包抄、躲雷换弹与战术气泡
import * as THREE from '../vendor/three.module.min.js';

export const ENEMY_MAG_SIZES = {
  sailor: 6,
  raider: 12,
  heavy: 3,
  shield: 6,
  sniper: 3,
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function isAdjacentToCover(grid, width, height, tx, ty) {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [dx, dy] of dirs) {
    const nx = tx + dx, ny = ty + dy;
    if (nx >= 0 && ny >= 0 && nx < width && ny < height && grid[ny][nx] === 4) {
      return true;
    }
  }
  return false;
}

/** 创建 3D 地面 LKP（最后目击位置）全息指示环：玩家可一眼看出敌军以为自己躲在哪 */
function createLkpMarker() {
  const g = new THREE.Group();
  g.visible = false;
  g.userData.noShadow = true;

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.58, 24), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.085;

  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const diamond = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.24, 4), innerMat);
  diamond.rotation.x = -Math.PI / 2;
  diamond.position.y = 0.09;

  g.add(ring, diamond);
  return { group: g, ring, diamond, ringMat, innerMat };
}

export class RoomSquadBlackboard {
  constructor(roomIndex, dynamicGroup) {
    this.roomIndex = roomIndex;
    this.alarmState = 'STEALTH'; // STEALTH -> LOCAL -> FULL
    this.hasLkp = false;
    this.lkpX = 0;
    this.lkpZ = 0;
    this.lkpAge = 99;
    this.lkpStaySec = 0; // 玩家停留在 LKP 附近掩体的持续时间（触发爆破工兵逼位）
    this.squadHasLOS = false;
    this.roles = new Map(); // enemyId -> 'SUPPRESS' | 'FLANK_L' | 'FLANK_R' | 'FLUSH' | 'SEARCH'
    this.suppressorX = 0;
    this.suppressorZ = 0;
    this.roleTimer = 0;
    this.radioTriggered = false;
    this.radioCut = false;
    this.lastBarkTime = -10;
    this.lkpMarker = createLkpMarker();
    if (dynamicGroup) dynamicGroup.add(this.lkpMarker.group);
  }

  updateLkp(x, z, fromDirectSight = true) {
    const moved = this.hasLkp ? Math.hypot(x - this.lkpX, z - this.lkpZ) : 99;
    this.lkpX = x;
    this.lkpZ = z;
    this.hasLkp = true;
    this.lkpAge = 0;
    if (fromDirectSight) this.squadHasLOS = true;
    if (moved > 2.8) this.lkpStaySec = 0;
  }

  dispose(dynamicGroup) {
    if (this.lkpMarker?.group && dynamicGroup) {
      dynamicGroup.remove(this.lkpMarker.group);
      this.lkpMarker.ring?.geometry?.dispose?.();
      this.lkpMarker.diamond?.geometry?.dispose?.();
      this.lkpMarker.ringMat?.dispose?.();
      this.lkpMarker.innerMat?.dispose?.();
    }
  }
}

export function getRoomBlackboard(game, roomIndex) {
  if (!game._squadBoards) game._squadBoards = new Map();
  let bb = game._squadBoards.get(roomIndex);
  if (!bb) {
    bb = new RoomSquadBlackboard(roomIndex, game.dynamicGroup);
    game._squadBoards.set(roomIndex, bb);
  }
  return bb;
}

export function cleanupSquadBoards(game) {
  if (game._squadBoards) {
    for (const bb of game._squadBoards.values()) {
      bb.dispose(game.dynamicGroup);
    }
    game._squadBoards.clear();
  }
  game._tacticalBarks = [];
}

/** 发布敌兵头顶战术气泡（限流防刷屏，同时最多展示 3 条） */
export function pushTacticalBark(game, enemy, text, tone = 'warn', force = false) {
  if (!enemy || !enemy.alive || !text) return;
  game._tacticalBarks = game._tacticalBarks || [];
  const now = game.elapsedSec || 0;
  const bb = getRoomBlackboard(game, enemy.roomIndex);
  if (!force && now - bb.lastBarkTime < 1.15) return;
  if (!force && enemy._lastSelfBark && now - enemy._lastSelfBark < 2.2) return;

  bb.lastBarkTime = now;
  enemy._lastSelfBark = now;

  // 同一个敌兵只保留最新一条气泡
  const idx = game._tacticalBarks.findIndex(b => b.enemyId === enemy.id);
  if (idx >= 0) game._tacticalBarks.splice(idx, 1);
  if (game._tacticalBarks.length >= 3) game._tacticalBarks.shift();

  game._tacticalBarks.push({
    enemyId: enemy.id,
    enemy,
    text,
    tone, // 'suspect' | 'combat' | 'flank' | 'radio' | 'evade' | 'reload' | 'stealth'
    life: 1.75,
    maxLife: 1.75,
  });
}

export function updateTacticalBarks(game, dt) {
  const list = game._tacticalBarks;
  if (!list || list.length === 0) return;
  for (let i = list.length - 1; i >= 0; i--) {
    list[i].life -= dt;
    if (list[i].life <= 0 || !list[i].enemy?.alive) {
      list.splice(i, 1);
    }
  }
}

/**
 * 小队战术导演每 0.85s 重新评估房间内已接敌单位：
 * - 1~2 名正面火力压制 LKP（SUPPRESS）
 * - 1 名机动单位走侧翼夹角 ≥ 60° 绕后包抄（FLANK_L / FLANK_R）
 * - 爆破工兵针对持续掩体躲藏的 LKP 抛雷逼位（FLUSH）
 * - 断视线超过 1.8s 时派 1 名单位推进 LKP 扇形搜角（SEARCH）
 */
export function stepRoomSquadDirector(game, roomIndex, dt) {
  const bb = getRoomBlackboard(game, roomIndex);
  const room = game.layout?.rooms?.[roomIndex];
  if (!room || room.isBossRoom || room.state === 'CLEARED') {
    bb.lkpMarker.group.visible = false;
    return bb;
  }

  const combatAllies = game.enemies.filter(
    e => e.alive && !e.cfg.isBoss && e.roomIndex === roomIndex && e.aiState >= 2
  );

  // 检测小队是否有任一成员当前直视玩家
  let anySee = false;
  for (const e of combatAllies) {
    if (e._canSeePlayer) {
      anySee = true;
      bb.updateLkp(game.player.x, game.player.z, true);
      break;
    }
  }
  bb.squadHasLOS = anySee;

  if (!anySee && bb.hasLkp) {
    bb.lkpAge += dt;
  }

  // 记录玩家在 LKP 附近掩体的滞留时间（触发爆破工兵扔雷逼位）
  if (bb.hasLkp && Math.hypot(game.player.x - bb.lkpX, game.player.z - bb.lkpZ) < 3.4) {
    bb.lkpStaySec += dt;
  } else {
    bb.lkpStaySec = Math.max(0, bb.lkpStaySec - dt * 1.2);
  }

  // 更新 3D LKP 全息环显示：仅当小队在交火/搜索中且断开直视线时显现
  const showLkp =
    room.explored &&
    combatAllies.length > 0 &&
    bb.hasLkp &&
    !bb.squadHasLOS &&
    bb.lkpAge < 11.0;

  bb.lkpMarker.group.visible = showLkp;
  if (showLkp) {
    bb.lkpMarker.group.position.set(bb.lkpX, 0, bb.lkpZ);
    const pulse = 1 + Math.sin((game.elapsedSec || 0) * 6.5) * 0.1;
    bb.lkpMarker.ring.scale.setScalar(pulse);
    bb.lkpMarker.diamond.rotation.z = (game.elapsedSec || 0) * 2.2;
    const fade = clamp(1 - Math.max(0, bb.lkpAge - 7.5) / 3.5, 0.25, 1);
    bb.lkpMarker.ringMat.opacity = 0.72 * fade;
    bb.lkpMarker.innerMat.opacity = 0.58 * fade;
  }

  if (combatAllies.length === 0) return bb;

  bb.roleTimer -= dt;
  if (bb.roleTimer > 0) return bb;
  bb.roleTimer = 0.85;

  bb.roles.clear();

  // 1. 优先选出正面压制者（重装/盾卫/水手）
  const suppressCandidates = combatAllies
    .filter(e => !e.cfg.kamikaze && !e.cfg.isLaserSniper && !e.cfg.throwsGrenade)
    .sort((a, b) => {
      const w = r => (r.type === 'shield' ? 0 : r.type === 'heavy' ? 1 : r.type === 'sailor' ? 2 : 3);
      return w(a) - w(b);
    });

  let suppressor = null;
  if (suppressCandidates.length > 0) {
    suppressor = suppressCandidates[0];
    bb.roles.set(suppressor.id, 'SUPPRESS');
    bb.suppressorX = suppressor.x;
    bb.suppressorZ = suppressor.z;
    if (bb.lkpAge > 0.3 && bb.lkpAge < 3.5 && combatAllies.length >= 2) {
      pushTacticalBark(game, suppressor, '压制他!', 'combat');
    }
  }

  // 2. 分配爆破工兵逼位
  for (const e of combatAllies) {
    if (e.cfg.throwsGrenade) {
      bb.roles.set(e.id, 'FLUSH');
    }
  }

  // 3. 当小队 ≥ 2 人时，分配 1 名机动兵（冲锋兵优先）走侧翼包抄，或断线时推进 LKP 搜角
  const flankCandidates = combatAllies.filter(
    e => !bb.roles.has(e.id) && !e.cfg.kamikaze && !e.cfg.isLaserSniper
  );
  flankCandidates.sort((a, b) => (a.type === 'raider' ? 0 : 1) - (b.type === 'raider' ? 0 : 1));

  if (flankCandidates.length > 0) {
    const flanker = flankCandidates[0];
    if (!bb.squadHasLOS && bb.lkpAge >= 1.6) {
      bb.roles.set(flanker.id, 'SEARCH');
      if (flanker._lastRole !== 'SEARCH') {
        pushTacticalBark(game, flanker, '搜查两侧!', 'flank');
      }
    } else {
      const side = ((flanker.id.charCodeAt(flanker.id.length - 1) + Math.floor(game.elapsedSec / 6)) % 2 === 0)
        ? 'FLANK_L'
        : 'FLANK_R';
      bb.roles.set(flanker.id, side);
      if (flanker._lastRole !== side) {
        pushTacticalBark(game, flanker, side === 'FLANK_L' ? '包抄左侧!' : '包抄右侧!', 'flank');
      }
    }
    flanker._lastRole = bb.roles.get(flanker.id);
  }

  // 其余成员默认辅助压制或自由侧翼
  for (const e of flankCandidates.slice(1)) {
    bb.roles.set(e.id, (!bb.squadHasLOS && bb.lkpAge >= 2.2) ? 'SEARCH' : 'SUPPRESS');
  }

  return bb;
}

/**
 * 真实非作弊小队站位评分器：
 * - 失去视线时完全基于 LKP 评分，绝不偷看玩家真实坐标
 * - 根据小队导演分配的角色（SUPPRESS / FLANK_L / FLANK_R / FLUSH / SEARCH / RELOAD_COVER）计算最优落位
 */
export function chooseSquadTacticalPosition({
  layout,
  enemy,
  targetX,
  targetZ,
  role,
  bb,
  allies,
  hasLOSFn,
  isBlockedFn,
  rng,
}) {
  const room = layout.rooms[enemy.roomIndex];
  if (!room) return null;

  const { grid, width, height, toWorldX, toWorldZ } = layout;
  const prefDist = enemy.cfg.preferredRange || 8.0;

  // 正面压制轴线（用于包抄者计算 ≥ 60° 的侧翼夹角）
  let axisX = enemy.x - targetX;
  let axisZ = enemy.z - targetZ;
  if (bb && (bb.suppressorX !== 0 || bb.suppressorZ !== 0)) {
    axisX = bb.suppressorX - targetX;
    axisZ = bb.suppressorZ - targetZ;
  }
  const axisLen = Math.hypot(axisX, axisZ) || 1;
  axisX /= axisLen;
  axisZ /= axisLen;
  const leftX = -axisZ, leftZ = axisX;

  let bestScore = -1e9;
  let bestSpot = null;
  const step = room.w * room.h > 180 ? 2 : 1;

  for (let ty = room.y0 + 1; ty < room.y0 + room.h - 1; ty += step) {
    for (let tx = room.x0 + 1; tx < room.x0 + room.w - 1; tx += step) {
      if (isBlockedFn(tx, ty)) continue;
      const wx = toWorldX(tx);
      const wz = toWorldZ(ty);

      const dx = wx - targetX;
      const dz = wz - targetZ;
      const dist = Math.hypot(dx, dz) || 0.01;
      if (dist < 2.1 && role !== 'SEARCH' && enemy.type !== 'heavy') continue;

      const losToTarget = hasLOSFn(wx, wz, targetX, targetZ);
      const nearCover = isAdjacentToCover(grid, width, height, tx, ty);
      let score = -Math.abs(dist - prefDist) * 1.25;

      if (role === 'RELOAD_COVER') {
        // 换弹/受压制缩头：优先躲进无视线掩体后
        score = (nearCover ? 9.0 : 0) + (!losToTarget ? 8.5 : -6.0) - Math.hypot(wx - enemy.x, wz - enemy.z) * 0.9;
      } else if (role === 'SEARCH') {
        // 推进至 LKP 附近 2.2~4.2m 处切角搜查
        score = -Math.abs(dist - 3.0) * 2.2 + (losToTarget ? 6.5 : 0) + (nearCover ? 2.8 : 0);
      } else if (role === 'FLANK_L' || role === 'FLANK_R') {
        const sign = role === 'FLANK_L' ? 1 : -1;
        const ux = dx / dist, uz = dz / dist;
        const lateralAlign = (ux * leftX + uz * leftZ) * sign;
        const frontDot = ux * axisX + uz * axisZ;
        // 强力奖励位于压制线侧翼 60°~120° 区间的位置
        score += lateralAlign * 7.8 - Math.max(0, frontDot) * 3.5 + (losToTarget ? 4.5 : 1.8) + (nearCover ? 2.2 : 0);
      } else if (role === 'FLUSH') {
        if (nearCover) score += 5.5;
        if (!losToTarget && dist >= 7.0 && dist <= 14.5) score += 5.0;
        else if (losToTarget && dist >= 9.0) score += 2.5;
      } else if (enemy.type === 'sniper') {
        if (losToTarget) score += 8.2;
        if (nearCover) score += 2.6;
        if (dist < 10.5) score -= (10.5 - dist) * 2.2;
      } else {
        // SUPPRESS：稳占掩体并锁住目标视线
        if (losToTarget) score += 6.2;
        if (nearCover) score += 4.6;
      }

      // 队友分散惩罚
      for (const a of allies) {
        if (a === enemy || !a.alive || a.roomIndex !== enemy.roomIndex) continue;
        const ad = Math.hypot(wx - a.x, wz - a.z);
        if (ad < 3.4) score -= (3.4 - ad) * 3.6;
        if (a.tacticalTarget) {
          const td = Math.hypot(wx - a.tacticalTarget.x, wz - a.tacticalTarget.z);
          if (td < 3.2) score -= (3.2 - td) * 4.2;
        }
      }

      score -= Math.hypot(wx - enemy.x, wz - enemy.z) * 0.20;
      score += (rng() - 0.5) * 0.65;

      if (score > bestScore) {
        bestScore = score;
        bestSpot = { x: wx, z: wz, tx, ty, nearCover, los: losToTarget };
      }
    }
  }
  return bestSpot;
}

/** 检测敌兵是否处于玩家手雷落点或燃烧火场内，返回紧急规避方向 */
export function computeHazardEvadeVector(game, enemy) {
  if (enemy.cfg.isBoss || enemy.cfg.kamikaze) return null;

  // 1. 玩家投掷中的破片雷落点（4.4m 内立即大喊散开）
  for (const g of game.grenades || []) {
    if (g.owner !== 'player') continue;
    const dx = enemy.x - g.targetX;
    const dz = enemy.z - g.targetZ;
    const d = Math.hypot(dx, dz);
    if (d < Math.max(4.4, (g.radius || 3.4) + 0.9)) {
      const len = d > 0.05 ? d : 1;
      const ux = d > 0.05 ? dx / len : Math.cos(enemy.yaw);
      const uz = d > 0.05 ? dz / len : -Math.sin(enemy.yaw);
      return { x: ux, z: uz, kind: 'grenade' };
    }
  }

  // 2. 地面持续火焰伤害场（含油库引燃漏油池与燃烧瓶火海）
  for (const f of (game.fields || game.damageFields || [])) {
    if ((f.life ?? 1) <= 0.35) continue;
    const dx = enemy.x - f.x;
    const dz = enemy.z - f.z;
    const d = Math.hypot(dx, dz);
    if (d < f.radius + 0.75) {
      const len = d > 0.05 ? d : 1;
      return { x: dx / len, z: dz / len, kind: 'fire' };
    }
  }

  return null;
}

/** 在 2D 准星画布上绘制极简高清战术叠加层：战术气泡、通讯兵读条、警戒 `?`、换弹条与 LKP 标签 */
export function drawTacticalOverlays(game) {
  const ctx = game.crossCtx;
  if (!ctx || game.phase !== 'playing' || !game.camera) return;

  const cw = game.crossCanvas.width;
  const ch = game.crossCanvas.height;
  const tmp = new THREE.Vector3();

  const project = (wx, wy, wz) => {
    tmp.set(wx, wy, wz).project(game.camera);
    if (tmp.z < -1 || tmp.z > 1) return null;
    return {
      x: (tmp.x * 0.5 + 0.5) * cw,
      y: (-tmp.y * 0.5 + 0.5) * ch,
    };
  };

  ctx.save();

  // 1. LKP 地面全息文字标
  if (game._squadBoards) {
    for (const bb of game._squadBoards.values()) {
      if (!bb.lkpMarker?.group?.visible) continue;
      const pt = project(bb.lkpX, 0.55, bb.lkpZ);
      if (!pt) continue;
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(8, 16, 26, 0.78)';
      ctx.fillRect(pt.x - 30, pt.y - 9, 60, 18);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 1;
      ctx.strokeRect(pt.x - 30, pt.y - 9, 60, 18);
      ctx.fillStyle = '#7dd3fc';
      ctx.fillText('LKP 搜查', pt.x, pt.y);
    }
  }

  // 2. 敌兵个体状态微标：通讯兵读条 / 通讯徽章 / 起疑 `?` / 掩体换弹条
  for (const e of game.enemies || []) {
    if (!e.alive || e.cfg.isBoss) continue;
    const room = game.layout?.rooms?.[e.roomIndex];
    if (!room?.explored || ((room.isCombatRoom || room.isBossRoom) && room.state === 'UNVISITED')) continue;

    // 2a. 通讯兵 1.8s 呼叫增援倒计时（醒目高危打断提示）
    if (e.isRadioOfficer && e.radioCallTimer > 0) {
      const pt = project(e.x, 2.75, e.z);
      if (pt) {
        const pct = clamp(1 - e.radioCallTimer / Math.max(0.1, e.radioCallDuration || 1.8), 0, 1);
        const w = 74, h = 18;
        ctx.fillStyle = 'rgba(28, 12, 8, 0.90)';
        ctx.fillRect(pt.x - w / 2, pt.y - h / 2, w, h);
        ctx.fillStyle = '#f97316';
        ctx.fillRect(pt.x - w / 2 + 1, pt.y + h / 2 - 4, (w - 2) * pct, 3);
        ctx.strokeStyle = '#fb923c';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(pt.x - w / 2, pt.y - h / 2, w, h);
        ctx.font = '800 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fde68a';
        ctx.fillText(`呼叫增援 ${e.radioCallTimer.toFixed(1)}s`, pt.x, pt.y - 1);
      }
      continue;
    }

    // 2b. 潜行期间给未警觉的通讯兵标一枚小号橘色电台标，方便玩家辨识优先目标
    if (e.isRadioOfficer && e.aiState <= 1) {
      const pt = project(e.x, 2.55, e.z);
      if (pt) {
        ctx.font = '800 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(20, 14, 8, 0.80)';
        ctx.fillRect(pt.x - 20, pt.y - 8, 40, 16);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
        ctx.lineWidth = 1;
        ctx.strokeRect(pt.x - 20, pt.y - 8, 40, 16);
        ctx.fillStyle = '#fbbf24';
        ctx.fillText('通讯兵', pt.x, pt.y);
      }
    }

    // 2c. 起疑进度 `?`
    if (e.aiState <= 1 && (e.suspicion || 0) > 0.14) {
      const pt = project(e.x, 2.35, e.z);
      if (pt) {
        const s = clamp(e.suspicion, 0, 1);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * s);
        ctx.strokeStyle = s > 0.7 ? '#ef4444' : '#f59e0b';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.font = '900 12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = s > 0.7 ? '#fca5a5' : '#fde68a';
        ctx.fillText('?', pt.x, pt.y + 0.5);
      }
    }

    // 2d. 掩体换弹提示条
    if ((e.reloadTimer || 0) > 0) {
      const pt = project(e.x, 2.28, e.z);
      if (pt) {
        const pct = clamp(1 - e.reloadTimer / 1.45, 0, 1);
        ctx.fillStyle = 'rgba(10, 18, 28, 0.82)';
        ctx.fillRect(pt.x - 20, pt.y - 7, 40, 14);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(pt.x - 19, pt.y + 4, 38 * pct, 2.5);
        ctx.font = '700 9px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#e0f2fe';
        ctx.fillText('换弹', pt.x, pt.y - 1);
      }
    }
  }

  // 3. F.E.A.R. 式敌兵战术气泡（限 3 条，清爽短句）
  const toneColors = {
    suspect: { border: '#f59e0b', text: '#fef3c7' },
    combat:  { border: '#ef4444', text: '#fee2e2' },
    flank:   { border: '#f97316', text: '#ffedd5' },
    radio:   { border: '#fb923c', text: '#fef08a' },
    evade:   { border: '#f43f5e', text: '#ffe4e6' },
    reload:  { border: '#38bdf8', text: '#e0f2fe' },
    stealth: { border: '#34d399', text: '#d1fae5' },
  };
  for (const b of game._tacticalBarks || []) {
    if (!b.enemy?.alive) continue;
    const pt = project(b.enemy.x, 2.95, b.enemy.z);
    if (!pt) continue;
    const alpha = clamp(b.life / 0.35, 0, 1);
    const col = toneColors[b.tone] || toneColors.combat;
    ctx.globalAlpha = alpha;
    ctx.font = '700 11px system-ui, sans-serif';
    const tw = Math.max(46, ctx.measureText(b.text).width + 16);
    const th = 20;
    const rx = pt.x - tw / 2;
    const ry = pt.y - th / 2;
    ctx.fillStyle = 'rgba(11, 16, 24, 0.86)';
    ctx.fillRect(rx, ry, tw, th);
    ctx.fillStyle = col.border;
    ctx.fillRect(rx, ry, 3, th);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(rx, ry, tw, th);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = col.text;
    ctx.fillText(b.text, pt.x + 1, pt.y);
  }

  ctx.restore();
}
