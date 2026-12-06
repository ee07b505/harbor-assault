// 多拓扑海港战术关卡生成器（L型拐弯栈桥 / 宽幅海关大厅 / 交错堆场 + 可破坏木箱 + 战争迷雾 + Flood-Fill 连通校验）
import { ZONES, ENEMY_TYPES, DROP_RIFLE_IDS } from './data.js';

export const TILE_SIZE = 1.85;

export function createRng(seedInput) {
  let a = (Number(seedInput) || 48291) >>> 0;
  if (a === 0) a = 0x9e3779b9;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

export function pickWeighted(rng, list) {
  const total = list.reduce((s, x) => s + (x.weight || 1), 0);
  let r = rng() * total;
  for (const item of list) {
    r -= item.weight || 1;
    if (r <= 0) return item;
  }
  return list[list.length - 1];
}

// 4 套手工设计的战术掩体阵型模板
const TACTICAL_TEMPLATES = [
  // 0. L形交错通道
  [
    [-4, -2, 2, 1, 'tall'],
    [-4, -1, 1, 2, 'primary'],
    [2, 1, 2, 1, 'primary'],
    [3, -1, 1, 2, 'mid'],
    [-1, 2, 2, 1, 'low'],
    [0, -3, 2, 1, 'low'],
  ],
  // 1. 四角掩体岛 + 侧翼穿插
  [
    [-4, -3, 2, 1, 'tall'],
    [2, -3, 2, 1, 'mid'],
    [-4, 2, 2, 1, 'mid'],
    [2, 2, 2, 1, 'primary'],
    [-4, 0, 1, 1, 'low'],
    [4, 0, 1, 1, 'low'],
  ],
  // 2. 前置沙袋防线 + 双翼重掩体
  [
    [-2, 2, 2, 1, 'low'],
    [1, 2, 2, 1, 'low'],
    [-4, -1, 1, 2, 'tall'],
    [3, -1, 1, 2, 'primary'],
    [-1, -3, 2, 1, 'mid'],
    [2, -3, 1, 1, 'low'],
  ],
  // 3. 平行工业通道阵（货仓货架 / 油库储油罐列阵）
  [
    [-5, -2, 1, 3, 'primary'],
    [4, -2, 1, 3, 'primary'],
    [-1, -3, 2, 1, 'tall'],
    [-2, 2, 1, 1, 'mid'],
    [1, 2, 2, 1, 'low'],
  ],
];

function resolveBiomeObstacleKind(zoneId, roleTag, idx, rng) {
  if (zoneId === 'fuel') {
    if (roleTag === 'tall') return 'fuel_tank';
    if (roleTag === 'primary') return idx % 2 === 0 ? 'fuel_tank' : 'container';
    if (roleTag === 'mid') return 'crate_cluster';
    return 'sandbag';
  }
  if (zoneId === 'customs') {
    if (roleTag === 'tall' || roleTag === 'primary') return 'warehouse_rack';
    if (roleTag === 'mid') return idx % 2 === 0 ? 'forklift' : 'crate_cluster';
    return 'sandbag';
  }
  if (zoneId === 'berth') {
    if (roleTag === 'tall') return 'container_double';
    if (roleTag === 'primary') return 'container';
    if (roleTag === 'mid') return 'crate_cluster';
    return 'sandbag';
  }
  if (roleTag === 'tall') return 'container_double';
  if (roleTag === 'primary') return 'container';
  if (roleTag === 'mid') return idx === 1 || rng() < 0.45 ? 'forklift' : 'crate_cluster';
  return 'sandbag';
}

export function generateZoneLayout(zoneIndex, baseSeed) {
  const zone = ZONES[zoneIndex] || ZONES[0];
  const zoneSeed = ((Number(baseSeed) || 48291) * 31 + zoneIndex * 7919 + 1337) >>> 0;
  const rng = createRng(zoneSeed);

  const isBossZone = Boolean(zone.isBossZone);
  const numRooms = zone.rooms;

  // 多拓扑架构：
  // Zone 0 集装箱堆场：经典微交错北向码头
  // Zone 1 油库栈桥：大幅 L 形错位折弯栈桥（显著的横向位移 + 拐角走廊）
  // Zone 2 海关货仓：宽幅对称双通道室内大厅（Room 1 横向加宽至 16 格）
  // Zone 3 深水泊位：宽阔船坞 Boss 决战场
  const width = 44;
  const rooms = [];
  let cursorY = 4;
  let prevCenterX = zone.id === 'fuel' ? 16 : 22;

  for (let i = 0; i < numRooms; i++) {
    const isBossRoom = isBossZone && i === numRooms - 1;
    const isSpawnRoom = i === 0;
    let w, h, shiftX;

    if (isBossRoom) {
      w = 16; h = 15; shiftX = 0;
    } else if (isSpawnRoom) {
      w = 11; h = 9; shiftX = 0;
    } else if (zone.id === 'fuel') {
      // 油库栈桥：L 形大幅侧移，打破单一竖条结构
      w = randInt(rng, 12, 13);
      h = randInt(rng, 10, 12);
      shiftX = i === 1 ? 8 : -6;
    } else if (zone.id === 'customs') {
      // 海关货仓：中段加宽至 16 格宽幅货仓大厅，末房紧凑安检室
      w = i === 1 ? 16 : 13;
      h = i === 1 ? 12 : 11;
      shiftX = i === 1 ? 0 : randInt(rng, -2, 2);
    } else {
      w = randInt(rng, 12, 14);
      h = randInt(rng, 11, 13);
      shiftX = randInt(rng, -3, 3);
    }

    const cx = Math.max(10, Math.min(width - 11, prevCenterX + shiftX));
    const x0 = Math.floor(cx - w / 2);
    const y0 = cursorY;

    rooms.push({
      index: i,
      x0,
      y0,
      w,
      h,
      cx: x0 + Math.floor(w / 2),
      cy: y0 + Math.floor(h / 2),
      isSpawnRoom,
      isBossRoom,
      isCombatRoom: !isSpawnRoom && !isBossRoom,
      state: isSpawnRoom ? 'CLEARED' : 'UNVISITED',
      explored: isSpawnRoom,
      templateIdx: (zoneIndex * 2 + i + randInt(rng, 0, 3)) % TACTICAL_TEMPLATES.length,
      enemies: [],
      reinforcements: [],
      reinforcementsTriggered: false,
      barrels: [],
      oilSpills: [],
      lootboxes: [],
      destructibles: [],
      containers: [],
      gateIn: null,
      gateOut: null,
    });

    // 油库 L 形拐弯栈桥预留 6 格纵距，确保横向栈桥与目标房南壁之间保留独立实墙隔离，激光闸门 100% 密闭无绕门漏洞
    cursorY += h + (zone.id === 'fuel' ? 6 : 3);
    prevCenterX = cx;
  }

  const totalH = cursorY + 4;
  const height = totalH;
  const originX = (width * 0.5) * TILE_SIZE;
  const originZ = (height * 0.5) * TILE_SIZE;
  const toWorldX = tx => tx * TILE_SIZE - originX;
  const toWorldZ = ty => ty * TILE_SIZE - originZ;

  for (const r of rooms) {
    r.y0 = height - r.y0 - r.h;
    r.cy = r.y0 + Math.floor(r.h / 2);
  }

  const grid = Array.from({ length: height }, () => new Uint8Array(width));
  const roomOwner = Array.from({ length: height }, () => new Int8Array(width).fill(-1));

  for (const r of rooms) {
    for (let y = r.y0; y < r.y0 + r.h; y++) {
      for (let x = r.x0; x < r.x0 + r.w; x++) {
        const cornerDist =
          Math.min(x - r.x0, r.x0 + r.w - 1 - x) + Math.min(y - r.y0, r.y0 + r.h - 1 - y);
        if (!r.isBossRoom && zone.id !== 'customs' && cornerDist === 0 && rng() < 0.65) continue;
        grid[y][x] = 1;
        roomOwner[y][x] = r.index;
      }
    }
  }

  // 支持直连走廊与 L 形拐弯栈桥走廊（确保大幅横向错位也能 100% 宽敞连通！）
  const gates = [];
  for (let i = 0; i < rooms.length - 1; i++) {
    const a = rooms[i];
    const b = rooms[i + 1];
    const overlapMin = Math.max(a.x0 + 2, b.x0 + 2);
    const overlapMax = Math.min(a.x0 + a.w - 3, b.x0 + b.w - 3);
    const ySouth = a.y0;
    const yNorth = b.y0 + b.h - 1;
    const midY = Math.floor((ySouth + yNorth) / 2);

    let gateX, gateY;
    if (overlapMin <= overlapMax) {
      // 直通宽走廊
      gateX = Math.floor((overlapMin + overlapMax) / 2);
      gateY = midY;
      for (let y = yNorth; y <= ySouth; y++) {
        for (let dx = -1; dx <= 1; dx++) {
          const tx = Math.max(2, Math.min(width - 3, gateX + dx));
          grid[y][tx] = y === gateY ? 3 : 1;
          // 门框北侧走廊直接归属目标房 b，确保玩家一跨过门柱立即切入房间并锁门开战（零 1m 灰色死区！）
          if (y < gateY) roomOwner[y][tx] = b.index;
        }
      }
    } else {
      // L 形拐弯栈桥（从房间 A 北缘垂直出栈桥 → 在 midY 横向折弯 → 接入房间 B 南缘，宽 3 格不卡脚）
      const startX = a.cx;
      const endX = b.cx;
      const minX = Math.min(startX, endX);
      const maxX = Math.max(startX, endX);
      for (let y = midY; y <= ySouth; y++) {
        for (let dx = -1; dx <= 1; dx++) grid[y][startX + dx] = 1;
      }
      for (let x = minX - 1; x <= maxX + 1; x++) {
        for (let dy = -1; dy <= 1; dy++) {
          if (midY + dy >= 1 && midY + dy < height - 1) grid[midY + dy][x] = 1;
        }
      }
      for (let y = yNorth; y <= midY; y++) {
        for (let dx = -1; dx <= 1; dx++) grid[y][endX + dx] = 1;
      }
      gateX = endX;
      gateY = yNorth + 1;
      for (let dx = -1; dx <= 1; dx++) {
        grid[gateY][gateX + dx] = 3;
        if (yNorth < gateY) roomOwner[yNorth][gateX + dx] = b.index;
      }
    }

    const gate = {
      id: `gate-${zoneIndex}-${i}`,
      fromRoom: i,
      toRoom: i + 1,
      tx: gateX,
      ty: gateY,
      worldX: toWorldX(gateX),
      worldZ: toWorldZ(gateY),
      widthTiles: 3,
      locked: false,
      isBossGate: b.isBossRoom,
    };
    gates.push(gate);
    a.gateOut = gate;
    b.gateIn = gate;
  }

  const lastRoom = rooms[rooms.length - 1];
  let exitPortal = null;
  if (!isBossZone) {
    const ex = lastRoom.cx;
    const ey = lastRoom.y0 + 1;
    exitPortal = { tx: ex, ty: ey, worldX: toWorldX(ex), worldZ: toWorldZ(ey), active: false };
  }

  // M2 战术事件支线房（走私黑市房 / 限时救援房）：紧贴 Room 1 北端顺路侧翼（仅 1 格短通道），拒绝左侧绕远路！
  if (!isBossZone && rooms.length >= 2) {
    const hub = rooms[1];
    const nextRoom = rooms[2];
    const evW = 8;
    const evH = 7;
    const gap = 1;
    const rightSpace = (width - 3) - (hub.x0 + hub.w + gap + evW);
    const leftSpace = (hub.x0 - gap - evW) - 2;
    // 若下一战房明显偏左（如油库 L 形折弯）则顺路放左侧；否则优先放右侧翼，紧贴北向主道出口不绕路
    const preferLeft = Boolean(nextRoom && nextRoom.cx < hub.cx - 3 && leftSpace >= 0);
    const goRight = !preferLeft && (rightSpace >= 0 ? true : rightSpace >= leftSpace);
    const ex0 = goRight ? (hub.x0 + hub.w + gap) : (hub.x0 - gap - evW);
    const ey0 = Math.max(2, Math.min(height - evH - 2, hub.y0));

    if (ex0 >= 2 && ex0 + evW <= width - 3) {
      const evIdx = rooms.length;
      const evType = zoneIndex === 0 ? 'market' : zoneIndex === 1 ? 'rescue' : ((baseSeed % 2 === 0) ? 'market' : 'rescue');
      const evCx = ex0 + Math.floor(evW / 2);
      const evCy = ey0 + Math.floor(evH / 2);

      // 雕刻支线房间地板
      for (let y = ey0; y < ey0 + evH; y++) {
        for (let x = ex0; x < ex0 + evW; x++) {
          grid[y][x] = 1;
          roomOwner[y][x] = evIdx;
        }
      }
      // 雕刻 3 格宽横向连通走廊
      const cMinX = goRight ? (hub.x0 + hub.w - 1) : (ex0 + evW - 1);
      const cMaxX = goRight ? ex0 : hub.x0;
      for (let x = cMinX; x <= cMaxX; x++) {
        for (let dy = -1; dy <= 1; dy++) {
          const cy = Math.max(2, Math.min(height - 3, evCy + dy));
          if (grid[cy]?.[x] !== undefined) {
            grid[cy][x] = 1;
            if (roomOwner[cy][x] === -1) roomOwner[cy][x] = evIdx;
          }
        }
      }
      hub.eventDoorTx = goRight ? (hub.x0 + hub.w - 1) : hub.x0;
      hub.eventDoorTy = evCy;

      const evRoom = {
        index: evIdx,
        x0: ex0,
        y0: ey0,
        w: evW,
        h: evH,
        cx: evCx,
        cy: evCy,
        isSpawnRoom: false,
        isBossRoom: false,
        isCombatRoom: false,
        isEventRoom: true,
        eventType: evType,
        state: 'CLEARED',
        explored: false,
        templateIdx: 0,
        enemies: [],
        reinforcements: [],
        reinforcementsTriggered: false,
        barrels: [],
        oilSpills: [],
        lootboxes: [],
        destructibles: [],
        containers: [],
        marketStalls: [],
        rescueEvent: null,
        gateIn: null,
        gateOut: null,
        doorWorldX: toWorldX(goRight ? (hub.x0 + hub.w) : (hub.x0 - 1)),
        doorWorldZ: toWorldZ(evCy),
        sideDir: goRight ? 1 : -1,
      };

      if (evType === 'market') {
        const wPick = DROP_RIFLE_IDS[Math.floor(rng() * DROP_RIFLE_IDS.length)];
        evRoom.marketStalls = [
          {
            id: `mkt-wpn-${zoneIndex}`,
            kind: 'weapon',
            weaponId: wPick,
            costChips: 28,
            costHp: 0,
            tx: evCx - 2,
            ty: evCy - 1,
            worldX: toWorldX(evCx - 2),
            worldZ: toWorldZ(evCy - 1),
            purchased: false,
          },
          {
            id: `mkt-sup-${zoneIndex}`,
            kind: 'supply',
            weaponId: null,
            costChips: 18,
            costHp: 0,
            tx: evCx,
            ty: evCy - 1,
            worldX: toWorldX(evCx),
            worldZ: toWorldZ(evCy - 1),
            purchased: false,
          },
          {
            id: `mkt-mat-${zoneIndex}`,
            kind: 'blood_matrix',
            weaponId: null,
            costChips: 0,
            costHp: 20,
            tx: evCx + 2,
            ty: evCy - 1,
            worldX: toWorldX(evCx + 2),
            worldZ: toWorldZ(evCy - 1),
            purchased: false,
          },
        ];
      } else {
        const pool = Object.values(ENEMY_TYPES).filter(e => !e.isBoss && !e.isLaserSniper && e.minZone <= zoneIndex);
        const makeWave = () => [
          { type: pickWeighted(rng, pool).id, worldX: toWorldX(evCx - 2), worldZ: toWorldZ(evCy - 2) },
          { type: pickWeighted(rng, pool).id, worldX: toWorldX(evCx + 2), worldZ: toWorldZ(evCy - 2) },
          { type: pickWeighted(rng, pool).id, worldX: toWorldX(evCx), worldZ: toWorldZ(evCy + 2) },
        ];
        evRoom.rescueEvent = {
          id: `rescue-${zoneIndex}`,
          tx: evCx,
          ty: evCy,
          worldX: toWorldX(evCx),
          worldZ: toWorldZ(evCy),
          duration: 15.0,
          remaining: 15.0,
          active: false,
          completed: false,
          wave1Sent: false,
          wave2Sent: false,
          wave1: makeWave(),
          wave2: makeWave(),
        };
      }
      rooms.push(evRoom);
    }
  }

  // 外围护墙标记（2）
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (grid[y][x] !== 0) continue;
      let touchesFloor = false;
      for (let dy = -1; dy <= 1 && !touchesFloor; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const v = grid[y + dy][x + dx];
          if (v === 1 || v === 3) { touchesFloor = true; break; }
        }
      }
      if (touchesFloor) grid[y][x] = 2;
    }
  }

  const isNearGateOrCenter = (r, x, y, pad = 2.3) => {
    if (r.gateIn && Math.hypot(x - r.gateIn.tx, y - r.gateIn.ty) < pad + 1.0) return true;
    if (r.gateOut && Math.hypot(x - r.gateOut.tx, y - r.gateOut.ty) < pad + 1.0) return true;
    if (r.eventDoorTx != null && Math.hypot(x - r.eventDoorTx, y - r.eventDoorTy) < pad + 0.8) return true;
    const centerPad = r.isBossRoom ? 3.5 : r.isSpawnRoom ? 2.4 : 1.7;
    if (Math.hypot(x - r.cx, y - r.cy) < centerPad) return true;
    if (exitPortal && Math.hypot(x - exitPortal.tx, y - exitPortal.ty) < 2.4) return true;
    return false;
  };

  const tryPlaceObstacle = (r, cx, cy, cw, ch, kind, allowTouchingSameL = false) => {
    for (let dy = -1; dy <= ch; dy++) {
      for (let dx = -1; dx <= cw; dx++) {
        const tx = cx + dx;
        const ty = cy + dy;
        if (ty <= r.y0 || ty >= r.y0 + r.h - 1 || tx <= r.x0 || tx >= r.x0 + r.w - 1) return false;
        if (dx >= 0 && dx < cw && dy >= 0 && dy < ch) {
          if (grid[ty][tx] !== 1 || isNearGateOrCenter(r, tx, ty)) return false;
        } else if (!allowTouchingSameL && grid[ty][tx] === 4) {
          return false;
        }
      }
    }
    for (let dy = 0; dy < ch; dy++) {
      for (let dx = 0; dx < cw; dx++) grid[cy + dy][cx + dx] = 4;
    }
    const color = zone.containerPalette[r.containers.length % zone.containerPalette.length];
    r.containers.push({
      tx: cx,
      ty: cy,
      wTiles: cw,
      hTiles: ch,
      worldX: toWorldX(cx + (cw - 1) * 0.5),
      worldZ: toWorldZ(cy + (ch - 1) * 0.5),
      color,
      kind,
      isLowCover: kind === 'sandbag' || kind === 'industrial_barrel',
    });
    return true;
  };

  for (const r of rooms) {
    if (r.isEventRoom) {
      // 事件房保持宽阔交互场地，只在角落放 1 个可破坏木箱点缀
      const dx = r.x0 + 1, dy = r.y0 + r.h - 2;
      if (grid[dy]?.[dx] === 1) r.destructibles.push({ tx: dx, ty: dy, worldX: toWorldX(dx), worldZ: toWorldZ(dy) });
      continue;
    }
    if (r.isSpawnRoom) {
      tryPlaceObstacle(r, r.x0 + 2, r.y0 + 2, 2, 1, resolveBiomeObstacleKind(zone.id, 'primary', 0, rng));
      tryPlaceObstacle(r, r.x0 + r.w - 4, r.y0 + 2, 2, 1, resolveBiomeObstacleKind(zone.id, 'mid', 1, rng));
      tryPlaceObstacle(r, r.x0 + 2, r.y0 + r.h - 3, 1, 1, 'sandbag');
    } else if (r.isBossRoom) {
      const bossLayout = [
        [r.cx - 5, r.cy - 4, 2, 1, 'container_double'],
        [r.cx + 3, r.cy - 4, 2, 1, 'container_double'],
        [r.cx - 5, r.cy + 3, 2, 1, 'container'],
        [r.cx + 3, r.cy + 3, 2, 1, 'container'],
        [r.cx - 4, r.cy, 1, 2, 'sandbag'],
        [r.cx + 4, r.cy, 1, 2, 'sandbag'],
      ];
      for (const [bx, by, bw, bh, kind] of bossLayout) tryPlaceObstacle(r, bx, by, bw, bh, kind);
    } else {
      const tpl = TACTICAL_TEMPLATES[r.templateIdx];
      const flipX = rng() < 0.5 ? -1 : 1;
      tpl.forEach(([rx, ry, cw, ch, roleTag], idx) => {
        const ox = flipX < 0 ? r.cx - rx - cw : r.cx + rx;
        const oy = r.cy + ry;
        const kind = resolveBiomeObstacleKind(zone.id, roleTag, idx, rng);
        const allowL = r.templateIdx === 0 && idx === 1;
        tryPlaceObstacle(r, ox, oy, cw, ch, kind, allowL);
      });
      let extraTries = 0;
      while (r.containers.length < 5 && extraTries < 30) {
        extraTries++;
        const cw = rng() < 0.5 ? 2 : 1;
        const cx = randInt(rng, r.x0 + 2, r.x0 + r.w - 3 - cw);
        const cy = randInt(rng, r.y0 + 2, r.y0 + r.h - 4);
        const kind = resolveBiomeObstacleKind(zone.id, rng() < 0.5 ? 'mid' : 'low', r.containers.length, rng);
        tryPlaceObstacle(r, cx, cy, cw, 1, kind);
      }
    }

    // 原版 POBG 静态化：取消通用易爆红桶，改用不可引爆的静态工业铁桶掩体（可挡弹、可贴墙蹲伏与撑越）
    const staticBarrelClusters = r.isSpawnRoom ? 1 : r.isBossRoom ? 2 : randInt(rng, 1, 2);
    for (let b = 0; b < staticBarrelClusters; b++) {
      for (let t = 0; t < 26; t++) {
        const bx = randInt(rng, r.x0 + 2, r.x0 + r.w - 3);
        const by = randInt(rng, r.y0 + 2, r.y0 + r.h - 3);
        if (grid[by][bx] !== 1 || isNearGateOrCenter(r, bx, by, 2.0)) continue;
        if (!r.isSpawnRoom && r.gateIn && Math.abs(bx - r.gateIn.tx) <= 1 && by >= r.gateIn.ty - 5) continue;
        if (tryPlaceObstacle(r, bx, by, 1, 1, 'industrial_barrel')) break;
      }
    }

    // 可破坏小木货箱（可打爆飞木屑，有概率爆绷带或弹药）
    const destCount = r.isSpawnRoom ? 2 : r.isBossRoom ? 4 : randInt(rng, 3, 4);
    for (let d = 0; d < destCount; d++) {
      for (let t = 0; t < 24; t++) {
        const dx = randInt(rng, r.x0 + 1, r.x0 + r.w - 2);
        const dy = randInt(rng, r.y0 + 1, r.y0 + r.h - 2);
        if (grid[dy][dx] !== 1 || isNearGateOrCenter(r, dx, dy, 1.6)) continue;
        if (r.barrels.some(o => Math.hypot(o.tx - dx, o.ty - dy) < 1.6)) continue;
        if (r.destructibles.some(o => Math.hypot(o.tx - dx, o.ty - dy) < 1.8)) continue;
        r.destructibles.push({ tx: dx, ty: dy, worldX: toWorldX(dx), worldZ: toWorldZ(dy) });
        break;
      }
    }

    // 军用补给箱
    if (r.isSpawnRoom || (!r.isBossRoom && rng() < 0.72)) {
      for (let t = 0; t < 25; t++) {
        const lx = randInt(rng, r.x0 + 2, r.x0 + r.w - 3);
        const ly = randInt(rng, r.y0 + 2, r.y0 + r.h - 3);
        if (grid[ly][lx] !== 1) continue;
        if (r.isSpawnRoom && Math.hypot(lx - r.cx, ly - r.cy) < 2.0) continue;
        if (r.barrels.some(o => Math.hypot(o.tx - lx, o.ty - ly) < 1.8)) continue;
        if (r.destructibles.some(o => Math.hypot(o.tx - lx, o.ty - ly) < 1.6)) continue;
        r.lootboxes.push({ tx: lx, ty: ly, worldX: toWorldX(lx), worldZ: toWorldZ(ly) });
        break;
      }
    }

    // 敌兵部署 + 中段降落伞空降增援
    if (r.isBossRoom) {
      const bossTy = r.cy - 2;
      r.enemies.push({ type: 'boss', tx: r.cx, ty: bossTy, worldX: toWorldX(r.cx), worldZ: toWorldZ(bossTy) });
    } else if (!r.isSpawnRoom) {
      const pool = Object.values(ENEMY_TYPES).filter(e => !e.isBoss && e.minZone <= zoneIndex);
      const initialCount = Math.min(6, 4 + Math.floor(zoneIndex * 0.7) + (r.index > 1 ? 1 : 0));
      let hasHeavy = false;
      for (let k = 0; k < initialCount; k++) {
        for (let t = 0; t < 64; t++) {
          const ex = randInt(rng, r.x0 + 2, r.x0 + r.w - 3);
          const ey = randInt(rng, r.y0 + 2, r.y0 + r.h - 3);
          if (grid[ey][ex] !== 1) continue;
          if (r.gateIn) {
            const gx = r.gateIn.tx;
            const gy = r.gateIn.ty;
            const dGate = Math.hypot(ex - gx, ey - gy);
            // 敌兵必须部署在关卡纵深与左右翼侧，绝不站在入口门廊正前方让玩家门外白打
            if (t < 36) {
              if (dGate < 4.8 || ey > gy - 4 || Math.abs(ex - gx) <= 2) continue;
            } else if (t < 54) {
              if (dGate < 4.4 || ey > r.y0 + Math.floor(r.h * 0.55)) continue;
            } else {
              if (dGate < 3.8) continue;
            }
          }
          if (r.enemies.some(o => Math.hypot(o.tx - ex, o.ty - ey) < 2.0)) continue;

          let chosen;
          if (!hasHeavy && k === initialCount - 1 && (r.index === rooms.length - 1 || rng() < 0.45)) {
            chosen = ENEMY_TYPES.heavy;
            hasHeavy = true;
          } else {
            chosen = pickWeighted(rng, pool.filter(e => !hasHeavy || e.id !== 'heavy'));
            if (chosen.id === 'heavy') hasHeavy = true;
          }

          const waypoints = [{ x: toWorldX(ex), z: toWorldZ(ey) }];
          for (let w = 0; w < 2; w++) {
            const wx = Math.max(r.x0 + 1, Math.min(r.x0 + r.w - 2, ex + randInt(rng, -3, 3)));
            const wy = Math.max(r.y0 + 1, Math.min(r.y0 + r.h - 2, ey + randInt(rng, -3, 3)));
            const wpSafe = !r.gateIn || (
              Math.hypot(wx - r.gateIn.tx, wy - r.gateIn.ty) >= 4.2 &&
              wy <= r.gateIn.ty - 3 &&
              (Math.abs(wx - r.gateIn.tx) >= 2 || wy <= r.gateIn.ty - 5)
            );
            if (grid[wy][wx] === 1 && wpSafe) waypoints.push({ x: toWorldX(wx), z: toWorldZ(wy) });
          }

          r.enemies.push({ type: chosen.id, tx: ex, ty: ey, worldX: toWorldX(ex), worldZ: toWorldZ(ey), waypoints });
          break;
        }
      }

      const dropCount = zoneIndex === 0 && r.index === 1 ? 1 : 2;
      for (let d = 0; d < dropCount; d++) {
        for (let t = 0; t < 24; t++) {
          const dx = randInt(rng, r.x0 + 2, r.x0 + r.w - 3);
          const dy = randInt(rng, r.y0 + 2, r.y0 + r.h - 3);
          if (grid[dy][dx] !== 1) continue;
          if (r.reinforcements.some(o => Math.hypot(o.tx - dx, o.ty - dy) < 2.4)) continue;
          const chosen = pickWeighted(rng, pool.filter(e => e.id !== 'heavy'));
          r.reinforcements.push({ type: chosen.id, tx: dx, ty: dy, worldX: toWorldX(dx), worldZ: toWorldZ(dy) });
          break;
        }
      }

      // 油库栈桥专属：1~2 处小型地面漏油池（仅可被手雷/燃烧瓶点燃封路，严格远离门廊与敌兵出生点 ≥2.6 格，双油池间距 ≥4.8 格防连片）
      if (zone.id === 'fuel' && r.isCombatRoom && !r.isBossRoom) {
        const spillTarget = 2;
        const cands = [];
        for (let sy = r.y0 + 2; sy <= r.y0 + r.h - 3; sy++) {
          for (let sx = r.x0 + 2; sx <= r.x0 + r.w - 3; sx++) {
            if (grid[sy][sx] !== 1) continue;
            if (r.gateIn && Math.hypot(sx - r.gateIn.tx, sy - r.gateIn.ty) < 3.0) continue;
            if (r.gateOut && Math.hypot(sx - r.gateOut.tx, sy - r.gateOut.ty) < 2.8) continue;
            if (r.gateIn && Math.abs(sx - r.gateIn.tx) <= 1 && sy >= r.gateIn.ty - 5) continue;
            const minEnemyD = r.enemies.length
              ? Math.min(...r.enemies.map(es => Math.hypot(es.tx - sx, es.ty - sy)))
              : 5.0;
            if (minEnemyD < 2.6) continue;
            let nearCover = false;
            for (let oy = -1; oy <= 1; oy++) {
              for (let ox = -1; ox <= 1; ox++) {
                if (grid[sy + oy]?.[sx + ox] === 4) nearCover = true;
              }
            }
            const distFromCenter = Math.hypot(sx - r.cx, sy - r.cy);
            const idealBand = 1 - Math.min(1, Math.abs(minEnemyD - 3.5) / 3.5);
            const midBand = 1 - Math.min(1, Math.abs(distFromCenter - 2.8) / 4.2);
            const score = (nearCover ? 1.2 : 0) + idealBand * 2.0 + midBand * 1.1 + rng() * 0.25;
            cands.push({ tx: sx, ty: sy, score });
          }
        }
        cands.sort((a, b) => b.score - a.score);
        for (const c of cands) {
          if (r.oilSpills.length >= spillTarget) break;
          if (r.oilSpills.some(o => Math.hypot(o.tx - c.tx, o.ty - c.ty) < 4.8)) continue;
          r.oilSpills.push({
            tx: c.tx,
            ty: c.ty,
            worldX: toWorldX(c.tx),
            worldZ: toWorldZ(c.ty),
            radius: 2.15,
            ignited: false,
          });
        }
      }
    }
  }

  // Flood-Fill 全连通校验
  const spawn = { tx: rooms[0].cx, ty: rooms[0].cy, worldX: toWorldX(rooms[0].cx), worldZ: toWorldZ(rooms[0].cy) };
  const visited = Array.from({ length: height }, () => new Uint8Array(width));
  const queue = [[spawn.tx, spawn.ty]];
  visited[spawn.ty][spawn.tx] = 1;
  let reachableCount = 0;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (queue.length > 0) {
    const [cx, cy] = queue.shift();
    reachableCount++;
    for (const [dx, dy] of dirs) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height || visited[ny][nx]) continue;
      if (grid[ny][nx] === 1 || grid[ny][nx] === 3) {
        visited[ny][nx] = 1;
        queue.push([nx, ny]);
      }
    }
  }

  let minTx = width, maxTx = 0, minTy = height, maxTy = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (grid[y][x] !== 0) {
        if (x < minTx) minTx = x;
        if (x > maxTx) maxTx = x;
        if (y < minTy) minTy = y;
        if (y > maxTy) maxTy = y;
      }
    }
  }

  for (const r of rooms) {
    r.enemies = r.enemies.filter(e => visited[e.ty]?.[e.tx] === 1);
    r.reinforcements = r.reinforcements.filter(e => visited[e.ty]?.[e.tx] === 1);
    r.barrels = r.barrels.filter(b => visited[b.ty]?.[b.tx] === 1);
    r.oilSpills = (r.oilSpills || []).filter(o => visited[o.ty]?.[o.tx] === 1);
    r.destructibles = r.destructibles.filter(d => visited[d.ty]?.[d.tx] === 1);
    r.lootboxes = r.lootboxes.filter(l => visited[l.ty]?.[l.tx] === 1);
    r.worldCx = toWorldX(r.cx);
    r.worldCz = toWorldZ(r.cy);
  }

  return {
    zoneIndex,
    zone,
    seed: zoneSeed,
    width,
    height,
    originX,
    originZ,
    toWorldX,
    toWorldZ,
    bounds: { minTx, maxTx, minTy, maxTy },
    grid,
    roomOwner,
    rooms,
    gates,
    spawn,
    exitPortal,
    verified: {
      reachableTiles: reachableCount,
      allRoomsReachable: rooms.every(r => visited[r.cy]?.[r.cx] === 1),
      allGatesReachable: gates.every(g => visited[g.ty]?.[g.tx] === 1),
      exitReachable: !exitPortal || visited[exitPortal.ty]?.[exitPortal.tx] === 1,
    },
  };
}
