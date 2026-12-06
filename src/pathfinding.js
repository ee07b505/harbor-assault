// 海港突击 · 战术寻路、掩体点位评分（EQS）与并发开火配额协调器
import { TILE_SIZE } from './levelGen.js';

const DIRS_8 = [
  [1, 0, 1.0],
  [-1, 0, 1.0],
  [0, 1, 1.0],
  [0, -1, 1.0],
  [1, 1, 1.414],
  [-1, 1, 1.414],
  [1, -1, 1.414],
  [-1, -1, 1.414],
];

// 无切角 8 向网格 A* 寻路（彻底杜绝敌兵卡在集装箱角上）
export function findGridPath(layout, startTx, startTy, goalTx, goalTy, isBlockedFn, maxIter = 320) {
  const { width, height } = layout;
  const clampX = x => Math.max(0, Math.min(width - 1, x));
  const clampY = y => Math.max(0, Math.min(height - 1, y));
  const sx = clampX(startTx);
  const sy = clampY(startTy);
  let gx = clampX(goalTx);
  let gy = clampY(goalTy);

  if (sx === gx && sy === gy) return [];

  // 若目标格被阻挡，自动吸附至最近可走相邻格
  if (isBlockedFn(gx, gy)) {
    let found = false;
    for (let rad = 1; rad <= 2 && !found; rad++) {
      for (let dy = -rad; dy <= rad && !found; dy++) {
        for (let dx = -rad; dx <= rad && !found; dx++) {
          const nx = gx + dx, ny = gy + dy;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height && !isBlockedFn(nx, ny)) {
            gx = nx; gy = ny; found = true;
          }
        }
      }
    }
    if (!found) return [];
  }

  const total = width * height;
  const gScore = new Float32Array(total);
  gScore.fill(1e9);
  const parent = new Int32Array(total);
  parent.fill(-1);
  const closed = new Uint8Array(total);

  const startIdx = sy * width + sx;
  const goalIdx = gy * width + gx;
  gScore[startIdx] = 0;

  // 轻量最小堆（[f, idx]）
  const heap = [[Math.hypot(gx - sx, gy - sy), startIdx]];
  const pushHeap = (f, idx) => {
    heap.push([f, idx]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      const tmp = heap[p]; heap[p] = heap[i]; heap[i] = tmp;
      i = p;
    }
  };
  const popHeap = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      const n = heap.length;
      while (true) {
        let s = i;
        const l = i * 2 + 1, r = i * 2 + 2;
        if (l < n && heap[l][0] < heap[s][0]) s = l;
        if (r < n && heap[r][0] < heap[s][0]) s = r;
        if (s === i) break;
        const tmp = heap[i]; heap[i] = heap[s]; heap[s] = tmp;
        i = s;
      }
    }
    return top;
  };

  let bestIdx = startIdx;
  let bestH = Math.hypot(gx - sx, gy - sy);
  let iter = 0;

  while (heap.length > 0 && iter < maxIter) {
    iter++;
    const [, cur] = popHeap();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goalIdx) { bestIdx = cur; break; }

    const cx = cur % width;
    const cy = (cur / width) | 0;
    const hCur = Math.hypot(gx - cx, gy - cy);
    if (hCur < bestH) { bestH = hCur; bestIdx = cur; }

    for (let d = 0; d < 8; d++) {
      const dx = DIRS_8[d][0], dy = DIRS_8[d][1], cost = DIRS_8[d][2];
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const nIdx = ny * width + nx;
      if (closed[nIdx]) continue;
      if (isBlockedFn(nx, ny)) continue;
      // 严禁斜向切集装箱/墙角
      if (dx !== 0 && dy !== 0) {
        if (isBlockedFn(cx + dx, cy) || isBlockedFn(cx, cy + dy)) continue;
      }
      const ng = gScore[cur] + cost;
      if (ng < gScore[nIdx]) {
        gScore[nIdx] = ng;
        parent[nIdx] = cur;
        const h = Math.hypot(gx - nx, gy - ny);
        pushHeap(ng + h * 1.05, nIdx);
      }
    }
  }

  // 回溯路径并转为世界坐标点列
  const out = [];
  let cur = bestIdx;
  while (cur !== -1 && cur !== startIdx) {
    const tx = cur % width;
    const ty = (cur / width) | 0;
    out.push({ x: layout.toWorldX(tx), z: layout.toWorldZ(ty), tx, ty });
    cur = parent[cur];
  }
  out.reverse();
  return out;
}

// 掩体边沿判定：检测某个可走格是否紧邻实心掩体（grid === 4）或内墙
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

// 战术站位评分（替代原版 UE EQS_OptimalCombatRange）：分兵种寻找掩体探头位、侧翼包抄位或远距狙击角
export function chooseTacticalPosition({
  layout,
  enemy,
  player,
  allies,
  hasLOSFn,
  isBlockedFn,
  rng,
}) {
  const room = layout.rooms[enemy.roomIndex];
  if (!room) return null;

  const { grid, width, height, toWorldX, toWorldZ } = layout;
  const pFwdX = Math.sin(player.yaw);
  const pFwdZ = Math.cos(player.yaw);
  const prefDist = enemy.cfg.preferredRange || 8.0;
  const role = enemy.type;

  let bestScore = -1e9;
  let bestSpot = null;

  // 在房间内按步长 2 采样（最多约 30~45 个候选格，每 1.0s 调一次，开销极低）
  const step = room.w * room.h > 180 ? 2 : 1;
  for (let ty = room.y0 + 1; ty < room.y0 + room.h - 1; ty += step) {
    for (let tx = room.x0 + 1; tx < room.x0 + room.w - 1; tx += step) {
      if (isBlockedFn(tx, ty)) continue;
      const wx = toWorldX(tx);
      const wz = toWorldZ(ty);

      const dx = wx - player.x;
      const dz = wz - player.z;
      const dist = Math.hypot(dx, dz) || 0.01;
      if (dist < 2.4 && role !== 'heavy') continue;

      const los = hasLOSFn(wx, wz, player.x, player.z);
      const nearCover = isAdjacentToCover(grid, width, height, tx, ty);

      // 1. 距离契合度
      let score = -Math.abs(dist - prefDist) * 1.45;

      // 2. 兵种专属战术权重
      if (role === 'sailor') {
        // 步枪/手枪水手：优先找能看到玩家且紧贴掩体的探头位
        if (los) score += 5.5;
        if (nearCover) score += 4.2;
      } else if (role === 'raider') {
        // 冲锋兵：偏好绕到玩家瞄准方向 45°~115° 的侧翼位置进行包抄
        const dot = (dx / dist) * pFwdX + (dz / dist) * pFwdZ;
        const flankBonus = (1 - Math.abs(dot)) * 6.0;
        score += flankBonus + (los ? 4.0 : 1.0) + (nearCover ? 1.5 : 0);
      } else if (role === 'heavy') {
        // 霰弹重装兵：中近距离压迫，偏好开阔直视线
        if (los) score += 6.5;
        score -= Math.max(0, dist - 8.5) * 0.8;
      } else if (role === 'sapper') {
        // 爆破工兵：躲在掩体后或中远距离抛雷，不贪直线对枪
        if (nearCover) score += 5.5;
        if (!los && dist >= 7.5 && dist <= 15.0) score += 4.5;
        else if (los && dist >= 9.5) score += 2.5;
      } else if (role === 'shield') {
        // 防爆盾卫：稳步正面推进，挡在玩家与队友之间
        const dot = (dx / dist) * pFwdX + (dz / dist) * pFwdZ;
        score += dot * 3.5 + (los ? 5.0 : 0);
      } else if (role === 'sniper') {
        // 激光狙击手：优先占领 12~19m 远端角落并保持清晰射界
        if (los) score += 8.0;
        if (nearCover) score += 2.5;
        if (dist < 10.5) score -= (10.5 - dist) * 2.2;
      } else {
        if (los) score += 4.0;
      }

      // 3. 队友分散惩罚（彻底消除“排队冲锋”）
      for (const a of allies) {
        if (a === enemy || !a.alive || a.roomIndex !== enemy.roomIndex) continue;
        const ad = Math.hypot(wx - a.x, wz - a.z);
        if (ad < 3.4) score -= (3.4 - ad) * 3.6;
        if (a.tacticalTarget) {
          const td = Math.hypot(wx - a.tacticalTarget.x, wz - a.tacticalTarget.z);
          if (td < 3.2) score -= (3.2 - td) * 4.2;
        }
      }

      // 4. 避免原地反复微移
      const moveDist = Math.hypot(wx - enemy.x, wz - enemy.z);
      score -= moveDist * 0.22;
      score += (rng() - 0.5) * 0.8;

      if (score > bestScore) {
        bestScore = score;
        bestSpot = { x: wx, z: wz, tx, ty, nearCover, los };
      }
    }
  }
  return bestSpot;
}

// 敌兵间局部群体分离力（Boids Separation），防止重影堆叠
export function computeSeparationForce(enemy, allies, minRadius = 1.65) {
  let sx = 0, sz = 0;
  for (const a of allies) {
    if (a === enemy || !a.alive || a.roomIndex !== enemy.roomIndex) continue;
    const dx = enemy.x - a.x;
    const dz = enemy.z - a.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.001 && d < minRadius) {
      const push = (minRadius - d) / minRadius;
      sx += (dx / d) * push;
      sz += (dz / d) * push;
    }
  }
  return { x: sx, z: sz };
}

// 全局并发开火配额协调器（同一时刻最多 2~3 名普通敌兵处于齐射，其余敌兵侧移/占掩体/压制）
export class FireSlotCoordinator {
  constructor() {
    this.active = new Map(); // enemyId -> expireTime
  }

  prune(now) {
    for (const [id, exp] of this.active.entries()) {
      if (exp <= now) this.active.delete(id);
    }
  }

  hasSlot(enemyId, now) {
    this.prune(now);
    const exp = this.active.get(enemyId);
    return exp !== undefined && exp > now;
  }

  requestSlot(enemyId, now, maxConcurrent = 2, holdDuration = 1.35) {
    this.prune(now);
    if (this.active.has(enemyId)) {
      this.active.set(enemyId, Math.max(this.active.get(enemyId), now + holdDuration));
      return true;
    }
    if (this.active.size >= maxConcurrent) return false;
    this.active.set(enemyId, now + holdDuration);
    return true;
  }

  release(enemyId) {
    this.active.delete(enemyId);
  }

  clear() {
    this.active.clear();
  }
}
