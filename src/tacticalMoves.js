// 海港突击 · HARBOR ASSAULT — 3D 战术动作状态机与掩体空间扫描
// 模块：背身贴墙(COVER_HUG)、沿墙侧移(SHIMMY)、墙角闪身出来射击→转身缩回(CORNER_READY/CORNER_PEEK)、
// 沙袋低姿深蹲与单手撑越(VAULTING)、360°战术滑铲→滑铲贴墙(SLIDING/Slide-to-Cover)、拐角盲投(BLIND_LOB)与近墙高预备收枪
import { TILE_SIZE } from './levelGen.js';

export const TACTICAL_TUNING = {
  coverProbeDist: 1.15,        // 自动贴墙探测距离(m)
  manualCoverProbeDist: 1.85,  // 按 C 主动吸附贴墙探测距离(m)
  coverStandoff: 0.50,         // 贴墙锚点距墙面的法向距离(m) = player.radius(0.48) + 0.02
  autoSnapPushSec: 0.36,       // 需明确正推掩体 0.36s 才自动贴墙（杜绝普通走位误吸墙）
  breakAwaySec: 0.02,          // 向墙外推方向几乎瞬时脱离贴墙（零黏滞）
  cornerPassExitSec: 0.16,     // 沿墙走到端角继续外推超过 0.16s 自动平滑跨出掩体
  shimmySpeedMult: 0.68,       // 沿墙侧身滑步移速倍率
  coverReloadBoost: 1.18,      // 掩体后换弹加速倍率(+18%)
  cornerEdgeThreshold: 0.96,   // 距离墙角端面多少米内进入 CORNER_READY
  peekOutSec: 0.11,            // 闪身探出耗时(s)
  peekGraceSec: 0.28,          // 停火后保持探身的点射宽限期(s)
  tuckBackSec: 0.135,          // 干脆转身缩回背身贴墙耗时(s)
  peekStabilizeSec: 0.50,      // 闪身首稳加成窗口(s): 移速散布归零 + 后座-28%
  peekOutLateralPast: 0.54,    // 探出越过墙角端面的横向距离(m)
  peekOutNormalPush: 0.14,     // 探出时微向前探离墙面的法向距离(m)
  slideDuration: 0.42,         // 战术滑铲时长(s)
  slideCooldown: 0.85,         // 战术滑铲冷却(s)
  slideStartMult: 1.75,        // 滑铲初速倍率
  slideEndMult: 0.72,          // 滑铲收尾速度倍率
  vaultDuration: 0.34,         // 沙袋单手撑越时长(s)
  vaultMaxTriggerDist: 1.48,   // 触发单手撑越最大距离(m)
  weaponTuckRayDist: 0.88,     // 自由移动极近贴墙才轻度抬枪收枪(m)
  sameCornerWindowSec: 4.5,    // 敌方反蹲坑同角计数重置窗(s)
  sameCornerPreAimHits: 2,     // 同角连续探头次数触发敌方架角预瞄
  campFlushSec: 3.2,           // 单点贴墙滞留触发敌方包抄/逼位时长(s)
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function easeOutCubic(t) {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

export function easeInOutQuad(t) {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) * 0.5;
}

export function lerpAngle(a, b, t) {
  const diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return a + diff * clamp(t, 0, 1);
}

/** 初始化玩家身上的全部战术动作状态字段 */
export function initTacticalFields(p) {
  p.coverKind = null;
  p.coverTileX = 0;
  p.coverTileY = 0;
  p.coverNx = 0;
  p.coverNz = 1;
  p.coverYaw = p.yaw;
  p.coverAnchorX = p.x;
  p.coverAnchorZ = p.z;
  p.coverPushTimer = 0;
  p.coverBreakTimer = 0;
  p.coverCornerPassTimer = 0;
  p.coverCampTimer = 0;
  p.shimmySpeed = 0;

  p.cornerReady = false;
  p.cornerSide = 0; // +1 = 士兵左侧(+X), -1 = 士兵右侧(-X)
  p.cornerDirX = 0;
  p.cornerDirZ = 0;
  p.peekTargetX = p.x;
  p.peekTargetZ = p.z;
  p.peekProgress = 0;
  p.peekGraceTimer = 0;
  p.peekHoldManual = false;
  p.peekBufferedFire = false;
  p.peekStabilizeTimer = 0;
  p.sameCornerPeeks = 0;
  p.sameCornerResetTimer = 0;
  p.lastCornerKey = '';
  p.preAimWarningTimer = 0;

  p.slideTimer = 0;
  p.slideDuration = TACTICAL_TUNING.slideDuration;
  p.slideCooldown = 0;
  p.slideDirX = 0;
  p.slideDirZ = -1;
  p.slideYaw = p.yaw;
  p.slideDustAccum = 0;

  p.vaultTimer = 0;
  p.vaultDuration = TACTICAL_TUNING.vaultDuration;
  p.vaultStartX = p.x;
  p.vaultStartZ = p.z;
  p.vaultEndX = p.x;
  p.vaultEndZ = p.z;
  p.vaultHandX = p.x;
  p.vaultHandY = 0.90;
  p.vaultHandZ = p.z;
  p.vaultYaw = p.yaw;

  p.blindLobTimer = 0;
  p.weaponTuck = 0;
  p.leanBank = 0;
  p.bodyVisualYaw = p.yaw;
  p.coverBlend = 0;
  p.crouchBlend = 0;
  p.slideBlend = 0;
  p.glanceYaw = 0;
  p.nearContextHint = null;
}

export function getCoverKindAtTile(layout, tx, ty) {
  if (!layout) return null;
  if (ty < 0 || ty >= layout.height || tx < 0 || tx >= layout.width) return null;
  const v = layout.grid[ty][tx];
  if (v === 2) return 'high';
  if (v !== 4) return null;
  for (const r of layout.rooms) {
    for (const c of r.containers) {
      if (tx >= c.tx && tx < c.tx + c.wTiles && ty >= c.ty && ty < c.ty + c.hTiles) {
        return c.isLowCover ? 'low' : 'high';
      }
    }
  }
  return 'high';
}

function isGateAdjacentWall(layout, tx, ty) {
  if (!layout?.gates) return false;
  for (const g of layout.gates) {
    if (Math.abs(tx - g.tx) <= 2 && Math.abs(ty - g.ty) <= 2) return true;
  }
  return false;
}

export function findContainerAtTile(layout, tx, ty) {
  if (!layout) return null;
  for (const r of layout.rooms) {
    for (const c of r.containers) {
      if (tx >= c.tx && tx < c.tx + c.wTiles && ty >= c.ty && ty < c.ty + c.hTiles) {
        return c;
      }
    }
  }
  return null;
}

export function canStandAt(game, wx, wz, radius = 0.45) {
  const ox = game.layout.originX;
  const oz = game.layout.originZ;
  const minX = Math.floor((wx + ox - radius + TILE_SIZE * 0.5) / TILE_SIZE);
  const maxX = Math.floor((wx + ox + radius + TILE_SIZE * 0.5) / TILE_SIZE);
  const minY = Math.floor((wz + oz - radius + TILE_SIZE * 0.5) / TILE_SIZE);
  const maxY = Math.floor((wz + oz + radius + TILE_SIZE * 0.5) / TILE_SIZE);
  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if (game.isBlockedTile(tx, ty)) return false;
    }
  }
  return true;
}

/**
 * 扫描玩家周围 3×3 网格内的实心掩体/墙体外表面。
 * allowGateWall=false 时避开门廊护墙，防止过门时误吸墙卡位。
 */
export function probeNearestCoverSurface(
  game,
  px,
  pz,
  prefDx = 0,
  prefDz = 0,
  maxDist = TACTICAL_TUNING.coverProbeDist,
  allowGateWall = true
) {
  const layout = game.layout;
  if (!layout) return null;
  const ox = layout.originX;
  const oz = layout.originZ;
  const ptx = game.worldToTileX(px);
  const ptz = game.worldToTileY(pz);

  const faces = [
    { nx: 1, nz: 0 },
    { nx: -1, nz: 0 },
    { nx: 0, nz: 1 },
    { nx: 0, nz: -1 },
  ];

  let best = null;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const tx = ptx + dx;
      const ty = ptz + dy;
      const kind = getCoverKindAtTile(layout, tx, ty);
      if (!kind) continue;
      if (!allowGateWall && layout.grid[ty][tx] === 2 && isGateAdjacentWall(layout, tx, ty)) continue;

      const tileMinX = (tx - 0.5) * TILE_SIZE - ox;
      const tileMaxX = (tx + 0.5) * TILE_SIZE - ox;
      const tileMinZ = (ty - 0.5) * TILE_SIZE - oz;
      const tileMaxZ = (ty + 0.5) * TILE_SIZE - oz;

      for (const f of faces) {
        if (game.isBlockedTile(tx + f.nx, ty + f.nz)) continue;

        let anchorX, anchorZ, faceX, faceZ;
        if (f.nx !== 0) {
          faceX = f.nx > 0 ? tileMaxX : tileMinX;
          if ((px - faceX) * f.nx < 0.04) continue;
          faceZ = clamp(pz, tileMinZ + 0.12, tileMaxZ - 0.12);
          anchorX = faceX + f.nx * TACTICAL_TUNING.coverStandoff;
          anchorZ = faceZ;
        } else {
          faceZ = f.nz > 0 ? tileMaxZ : tileMinZ;
          if ((pz - faceZ) * f.nz < 0.04) continue;
          faceX = clamp(px, tileMinX + 0.12, tileMaxX - 0.12);
          anchorX = faceX;
          anchorZ = faceZ + f.nz * TACTICAL_TUNING.coverStandoff;
        }

        const d = Math.hypot(px - faceX, pz - faceZ);
        if (d > maxDist) continue;
        if (!canStandAt(game, anchorX, anchorZ, 0.44)) continue;

        const pushAlign = -(prefDx * f.nx + prefDz * f.nz);
        const isContainer = layout.grid[ty][tx] === 4;
        const score = d - pushAlign * 0.42 - (isContainer ? 0.14 : 0);
        if (!best || score < best.score) {
          best = {
            score,
            dist: d,
            kind,
            tx,
            ty,
            nx: f.nx,
            nz: f.nz,
            anchorX,
            anchorZ,
          };
        }
      }
    }
  }
  return best;
}

/**
 * 检测贴墙玩家是否位于高掩体端角或低掩体后。
 * 约定（Three.js 右手系 +Y 朝上，士兵面朝 +Z=(nx,nz)）：
 *   士兵左侧 (+X) = up × forward = (nz, -nx) → side = +1
 *   士兵右侧 (-X) = (-nz, nx)               → side = -1
 */
export function evaluateCornerPeek(game, p) {
  const layout = game.layout;
  if (!layout || !p.coverKind) return { ready: false };

  if (p.coverKind === 'low') {
    return {
      ready: true,
      side: 0,
      dirX: -p.coverNx,
      dirZ: -p.coverNz,
      peekX: p.coverAnchorX,
      peekZ: p.coverAnchorZ,
    };
  }

  const ox = layout.originX;
  const oz = layout.originZ;
  const nx = p.coverNx;
  const nz = p.coverNz;
  const tangents = [
    { dx: nz, dz: -nx, side: 1 },  // 士兵左侧 (+X)
    { dx: -nz, dz: nx, side: -1 }, // 士兵右侧 (-X)
  ];

  const aimDx = game.mouseWorld.x - p.coverAnchorX;
  const aimDz = game.mouseWorld.z - p.coverAnchorZ;
  const aimLen = Math.hypot(aimDx, aimDz) || 1;
  const aimUx = aimDx / aimLen;
  const aimUz = aimDz / aimLen;

  let best = null;
  for (const t of tangents) {
    const wallTx = game.worldToTileX(p.coverAnchorX - nx * (TACTICAL_TUNING.coverStandoff + 0.35));
    const wallTz = game.worldToTileY(p.coverAnchorZ - nz * (TACTICAL_TUNING.coverStandoff + 0.35));
    const nextWallTx = wallTx + t.dx;
    const nextWallTz = wallTz + t.dz;

    if (game.isBlockedTile(nextWallTx, nextWallTz)) continue;

    let edgeDist = 999;
    let peekX = p.coverAnchorX;
    let peekZ = p.coverAnchorZ;

    if (t.dx !== 0) {
      const edgeX = (wallTx + t.dx * 0.5) * TILE_SIZE - ox;
      edgeDist = (edgeX - p.coverAnchorX) * t.dx;
      peekX = edgeX + t.dx * TACTICAL_TUNING.peekOutLateralPast;
      peekZ = p.coverAnchorZ + nz * TACTICAL_TUNING.peekOutNormalPush;
    } else {
      const edgeZ = (wallTz + t.dz * 0.5) * TILE_SIZE - oz;
      edgeDist = (edgeZ - p.coverAnchorZ) * t.dz;
      peekZ = edgeZ + t.dz * TACTICAL_TUNING.peekOutLateralPast;
      peekX = p.coverAnchorX + nx * TACTICAL_TUNING.peekOutNormalPush;
    }

    if (edgeDist < -0.35 || edgeDist > TACTICAL_TUNING.cornerEdgeThreshold) continue;
    if (!canStandAt(game, peekX, peekZ, 0.45)) continue;

    const aimAlign = aimUx * t.dx + aimUz * t.dz;
    const score = aimAlign * 1.4 - Math.abs(edgeDist) * 0.5;
    if (!best || score > best.score) {
      best = {
        score,
        ready: true,
        side: t.side,
        dirX: t.dx,
        dirZ: t.dz,
        peekX,
        peekZ,
      };
    }
  }

  return best || { ready: false };
}

/** 进入背身贴墙（高掩体）或低姿半跪掩蔽（矮沙袋） */
export function enterCoverHug(game, surface, fromSlide = false) {
  const p = game.player;
  p.action = 'COVER_HUG';
  p.coverKind = surface.kind;
  p.coverTileX = surface.tx;
  p.coverTileY = surface.ty;
  p.coverNx = surface.nx;
  p.coverNz = surface.nz;
  // 高掩体背身贴墙面朝法线外侧；矮沙袋半跪背靠/侧靠同样以法线为基准，起身即面向准星
  p.coverYaw = Math.atan2(surface.nx, surface.nz);
  p.coverAnchorX = surface.anchorX;
  p.coverAnchorZ = surface.anchorZ;
  p.x = surface.anchorX;
  p.z = surface.anchorZ;
  p.vx = 0;
  p.vz = 0;
  p.peekProgress = 0;
  p.peekGraceTimer = 0;
  p.peekBufferedFire = false;
  p.coverCampTimer = 0;
  p.coverBreakTimer = 0;
  p.coverCornerPassTimer = 0;
  p.coverPushTimer = 0;

  const corner = evaluateCornerPeek(game, p);
  p.cornerReady = Boolean(corner.ready);
  if (corner.ready) {
    p.action = 'CORNER_READY';
    p.cornerSide = corner.side;
    p.cornerDirX = corner.dirX;
    p.cornerDirZ = corner.dirZ;
    p.peekTargetX = corner.peekX;
    p.peekTargetZ = corner.peekZ;
  }

  game.audio?.playCoverSnap?.();
  game.vfx?.play('smoke', {
    position: [p.x - surface.nx * 0.35, 0.25, p.z - surface.nz * 0.35],
    count: fromSlide ? 11 : 6,
  });

  if (fromSlide) {
    game.spawnDamageNumber(p.x, 2.08, p.z, '滑铲贴墙!', 'armor');
  } else if (surface.kind === 'low') {
    game.spawnDamageNumber(p.x, 1.98, p.z, '低姿掩蔽 · Space撑越', 'armor');
  } else if (corner.ready) {
    game.spawnDamageNumber(p.x, 2.02, p.z, '背身贴墙 · 左键/Q闪身', 'armor');
  } else {
    game.spawnDamageNumber(p.x, 1.98, p.z, '背身贴墙', 'armor');
  }
}

export function exitCoverHug(game) {
  const p = game.player;
  if (p.action === 'COVER_HUG' || p.action === 'CORNER_READY' || p.action === 'CORNER_PEEK') {
    p.action = 'FREE';
  }
  p.coverKind = null;
  p.cornerReady = false;
  p.peekProgress = 0;
  p.peekGraceTimer = 0;
  p.peekHoldManual = false;
  p.peekBufferedFire = false;
  p.coverCampTimer = 0;
  p.coverBreakTimer = 0;
  p.coverCornerPassTimer = 0;
  p.shimmySpeed = 0;
}

export function startCornerPeek(game, manualHold = false, bufferedFire = false) {
  const p = game.player;
  const corner = evaluateCornerPeek(game, p);
  if (!corner.ready) return false;

  p.cornerReady = true;
  p.cornerSide = corner.side;
  p.cornerDirX = corner.dirX;
  p.cornerDirZ = corner.dirZ;
  p.peekTargetX = corner.peekX;
  p.peekTargetZ = corner.peekZ;
  p.action = 'CORNER_PEEK';
  p.peekHoldManual = manualHold;
  p.peekBufferedFire = bufferedFire;
  p.peekGraceTimer = TACTICAL_TUNING.peekGraceSec;
  p.peekStabilizeTimer = TACTICAL_TUNING.peekStabilizeSec;
  p.moveSpread = 0;

  const cornerKey = `${Math.round(p.coverAnchorX)}:${Math.round(p.coverAnchorZ)}:${corner.side}`;
  if (p.lastCornerKey === cornerKey && p.sameCornerResetTimer > 0) {
    p.sameCornerPeeks += 1;
  } else {
    p.sameCornerPeeks = 1;
    p.lastCornerKey = cornerKey;
  }
  p.sameCornerResetTimer = TACTICAL_TUNING.sameCornerWindowSec;

  game.audio?.playPeekSnap?.(true);
  game.vfx?.play('smoke', { position: [p.coverAnchorX, 0.14, p.coverAnchorZ], count: 4 });

  const preAimed = p.sameCornerPeeks >= TACTICAL_TUNING.sameCornerPreAimHits;
  if (preAimed) {
    p.preAimWarningTimer = 2.6;
    game.spawnDamageNumber(p.x, 2.25, p.z, '敌军已预瞄此角!', 'player');
    for (const e of game.enemies) {
      if (e.alive && e.roomIndex === game.activeRoomIndex && !e.cfg.isBoss) {
        e.alertDelay = 0;
        e.fireCd = Math.min(e.fireCd || 0.2, 0.10);
      }
    }
  } else {
    game.spawnDamageNumber(p.x, 2.15, p.z, p.coverKind === 'low' ? '起身探射 · 稳准' : '闪身射击 · 稳准', 'crit');
    for (const e of game.enemies) {
      if (e.alive && e.roomIndex === game.activeRoomIndex && !e.cfg.isBoss && e.aiState >= 2) {
        if (!game.hasLineOfSight(e.x, e.z, p.coverAnchorX, p.coverAnchorZ)) {
          e.alertDelay = Math.max(e.alertDelay || 0, 0.18);
        }
      }
    }
  }
  return true;
}

export function probeLowCoverAhead(game, inputDirX, inputDirZ) {
  const p = game.player;
  const layout = game.layout;
  if (!layout || !p) return null;

  const dirLen = Math.hypot(inputDirX, inputDirZ);
  const dx = dirLen > 0.05 ? inputDirX / dirLen : Math.sin(p.yaw);
  const dz = dirLen > 0.05 ? inputDirZ / dirLen : Math.cos(p.yaw);

  for (const probeDist of [0.72, 1.05, 1.38]) {
    const tx = game.worldToTileX(p.x + dx * probeDist);
    const ty = game.worldToTileY(p.z + dz * probeDist);
    const c = findContainerAtTile(layout, tx, ty);
    if (c && c.isLowCover) {
      const spanTiles = Math.abs(dx) >= Math.abs(dz) ? c.wTiles : c.hTiles;
      const leapDist = spanTiles * TILE_SIZE + 1.08;
      const endX = p.x + dx * leapDist;
      const endZ = p.z + dz * leapDist;
      if (canStandAt(game, endX, endZ, 0.45)) {
        return { container: c, dx, dz, endX, endZ };
      }
    }
  }
  return null;
}

export function tryStartLowCoverVault(game, inputDirX, inputDirZ) {
  const p = game.player;
  const hit = probeLowCoverAhead(game, inputDirX, inputDirZ);
  if (!hit) return false;

  const { container: foundContainer, dx, dz, endX, endZ } = hit;
  exitCoverHug(game);
  p.action = 'VAULTING';
  p.vaultDuration = TACTICAL_TUNING.vaultDuration;
  p.vaultTimer = p.vaultDuration;
  p.vaultStartX = p.x;
  p.vaultStartZ = p.z;
  p.vaultEndX = endX;
  p.vaultEndZ = endZ;
  p.vaultHandX = foundContainer.worldX;
  p.vaultHandY = 0.90;
  p.vaultHandZ = foundContainer.worldZ;
  p.vaultYaw = Math.atan2(dx, dz);
  p.tacticalRollReady = true;
  if (game.ownedUpgrades.has('Momentum')) p.momentumTimer = 0.75;

  const baseCd = game.tuningValues.rollCooldown;
  p.rollCooldown = (game.ownedUpgrades.has('ShoulderPads') ? baseCd * 0.5 : baseCd) * 0.65;

  game.audio?.playVault?.();
  game.vfx?.play('smoke', { position: [foundContainer.worldX, 0.45, foundContainer.worldZ], count: 8 });
  game.spawnDamageNumber(p.x, 2.05, p.z, '单手撑越!', 'armor');
  return true;
}

export function tryStartTacticalSlide(game, inputDirX, inputDirZ) {
  const p = game.player;
  if (game.phase !== 'playing' || p.action === 'DEAD' || p.action === 'ROLLING' || p.action === 'VAULTING' || p.action === 'SLIDING') {
    return false;
  }
  if ((p.slideCooldown || 0) > 0) return false;

  const len = Math.hypot(inputDirX, inputDirZ);
  const dx = len > 0.05 ? inputDirX / len : Math.sin(p.yaw);
  const dz = len > 0.05 ? inputDirZ / len : Math.cos(p.yaw);

  exitCoverHug(game);
  p.action = 'SLIDING';
  p.slideDuration = TACTICAL_TUNING.slideDuration;
  p.slideTimer = p.slideDuration;
  p.slideCooldown = TACTICAL_TUNING.slideCooldown;
  p.slideDirX = dx;
  p.slideDirZ = dz;
  p.slideYaw = Math.atan2(dx, dz);
  p.slideDustAccum = 0;

  game.audio?.playSlide?.();
  game.vfx?.play('smoke', { position: [p.x, 0.16, p.z], count: 9 });
  game.spawnDamageNumber(p.x, 1.95, p.z, '战术滑铲', 'armor');
  return true;
}

export function toggleManualCover(game, inputDirX = 0, inputDirZ = 0) {
  const p = game.player;
  if (game.phase !== 'playing' || p.action === 'DEAD' || p.action === 'ROLLING' || p.action === 'VAULTING') return false;

  if (p.action === 'COVER_HUG' || p.action === 'CORNER_READY' || p.action === 'CORNER_PEEK') {
    exitCoverHug(game);
    return true;
  }

  const surf = probeNearestCoverSurface(game, p.x, p.z, inputDirX, inputDirZ, TACTICAL_TUNING.manualCoverProbeDist, true);
  if (surf) {
    enterCoverHug(game, surf, false);
    return true;
  }
  return false;
}

export function isProtectedByLowCover(p, sourceX, sourceZ) {
  if (p.action !== 'COVER_HUG' && p.action !== 'CORNER_READY') return false;
  if (p.coverKind !== 'low') return false;
  if (sourceX == null || sourceZ == null) return false;
  const toSrcX = sourceX - p.x;
  const toSrcZ = sourceZ - p.z;
  const len = Math.hypot(toSrcX, toSrcZ) || 1;
  const dot = (toSrcX / len) * p.coverNx + (toSrcZ / len) * p.coverNz;
  return dot < -0.25;
}

export function stepTacticalMovement(game, dt, ix, iz, baseSpeed) {
  const p = game.player;
  p.slideCooldown = Math.max(0, (p.slideCooldown || 0) - dt);
  p.peekStabilizeTimer = Math.max(0, (p.peekStabilizeTimer || 0) - dt);
  p.blindLobTimer = Math.max(0, (p.blindLobTimer || 0) - dt);
  p.preAimWarningTimer = Math.max(0, (p.preAimWarningTimer || 0) - dt);

  if (p.sameCornerResetTimer > 0) {
    p.sameCornerResetTimer -= dt;
    if (p.sameCornerResetTimer <= 0) p.sameCornerPeeks = 0;
  }

  const inLen = Math.hypot(ix, iz);
  const inUx = inLen > 0.01 ? ix / inLen : 0;
  const inUz = inLen > 0.01 ? iz / inLen : 0;

  if (p.action === 'VAULTING') {
    p.vaultTimer -= dt;
    const prog = clamp(1 - p.vaultTimer / Math.max(0.01, p.vaultDuration), 0, 1);
    const e = easeOutCubic(prog);
    p.x = p.vaultStartX + (p.vaultEndX - p.vaultStartX) * e;
    p.z = p.vaultStartZ + (p.vaultEndZ - p.vaultStartZ) * e;
    p.y = Math.sin(prog * Math.PI) * 0.78;
    p.vx = (p.vaultEndX - p.vaultStartX) / p.vaultDuration;
    p.vz = (p.vaultEndZ - p.vaultStartZ) / p.vaultDuration;
    p.bodyVisualYaw = lerpAngle(p.bodyVisualYaw, p.vaultYaw, Math.min(1, dt * 18));

    if (p.vaultTimer <= 0) {
      p.y = 0;
      p.action = 'FREE';
      game.vfx?.play('smoke', { position: [p.x, 0.14, p.z], count: 7 });
    }
    updateProceduralMicroMotion(game, dt, inUx, inUz);
    return true;
  }

  if (p.action === 'SLIDING') {
    p.slideTimer -= dt;
    const prog = clamp(1 - p.slideTimer / Math.max(0.01, p.slideDuration), 0, 1);
    const mult = TACTICAL_TUNING.slideStartMult + (TACTICAL_TUNING.slideEndMult - TACTICAL_TUNING.slideStartMult) * prog;
    const spd = baseSpeed * mult;
    p.vx = p.slideDirX * spd;
    p.vz = p.slideDirZ * spd;

    const prevX = p.x;
    const prevZ = p.z;
    const moved = game.resolveCircleMove(p.x, p.z, p.vx * dt, p.vz * dt, p.radius);
    p.x = moved.x;
    p.z = moved.z;
    p.bodyVisualYaw = lerpAngle(p.bodyVisualYaw, p.slideYaw, Math.min(1, dt * 22));

    p.slideDustAccum += dt;
    if (p.slideDustAccum >= 0.045) {
      p.slideDustAccum = 0;
      game.vfx?.play('smoke', { position: [p.x - p.slideDirX * 0.35, 0.12, p.z - p.slideDirZ * 0.35], count: 2 });
    }

    const stepMoved = (p.x - prevX) * p.slideDirX + (p.z - prevZ) * p.slideDirZ;
    if (prog > 0.14 && stepMoved < spd * dt * 0.40) {
      const surf = probeNearestCoverSurface(game, p.x, p.z, p.slideDirX, p.slideDirZ, TACTICAL_TUNING.coverProbeDist, false);
      if (surf) {
        enterCoverHug(game, surf, true);
        updateProceduralMicroMotion(game, dt, inUx, inUz);
        return true;
      }
    }

    if (p.slideTimer <= 0) {
      p.action = 'FREE';
    }
    updateProceduralMicroMotion(game, dt, inUx, inUz);
    return true;
  }

  if (p.action === 'COVER_HUG' || p.action === 'CORNER_READY') {
    const nx = p.coverNx;
    const nz = p.coverNz;
    const pullOutDot = inUx * nx + inUz * nz;

    // 几乎瞬时脱离贴墙（向墙外任意方向推即脱离，告别黏滞！）
    if (pullOutDot > 0.30) {
      p.coverBreakTimer += dt;
      if (p.coverBreakTimer >= TACTICAL_TUNING.breakAwaySec) {
        exitCoverHug(game);
        return false;
      }
    } else {
      p.coverBreakTimer = 0;
    }

    p.coverCampTimer += dt;

    // 沿墙切向向量（士兵左侧 +X = (nz, -nx)）
    const tx = nz;
    const tz = -nx;
    const tangInput = inUx * tx + inUz * tz;
    const shimmySpd = baseSpeed * TACTICAL_TUNING.shimmySpeedMult;
    p.shimmySpeed = tangInput;

    if (Math.abs(tangInput) > 0.08) {
      const stepX = tx * tangInput * shimmySpd * dt;
      const stepZ = tz * tangInput * shimmySpd * dt;
      const candX = p.coverAnchorX + stepX;
      const candZ = p.coverAnchorZ + stepZ;

      const behindTx = game.worldToTileX(candX - nx * (TACTICAL_TUNING.coverStandoff + 0.35));
      const behindTz = game.worldToTileY(candZ - nz * (TACTICAL_TUNING.coverStandoff + 0.35));
      const stillKind = getCoverKindAtTile(game.layout, behindTx, behindTz);
      if (stillKind === p.coverKind && canStandAt(game, candX, candZ, p.radius)) {
        p.coverAnchorX = candX;
        p.coverAnchorZ = candZ;
        p.walkCycle += dt * 7.2;
        p.vx = tx * tangInput * shimmySpd;
        p.vz = tz * tangInput * shimmySpd;
        p.coverCornerPassTimer = 0;
      } else {
        // 走到掩体尽头继续往外按住：短暂防滑出，超过 0.16s 则自然跨出拐角进入自由移动
        p.vx = 0;
        p.vz = 0;
        p.coverCornerPassTimer = (p.coverCornerPassTimer || 0) + dt;
        if (p.coverCornerPassTimer >= TACTICAL_TUNING.cornerPassExitSec && !game.keys.has('q') && !game.keys.has('e') && !game.mouseDownL) {
          exitCoverHug(game);
          return false;
        }
      }
    } else {
      p.vx = 0;
      p.vz = 0;
      p.coverCornerPassTimer = 0;
    }

    p.x = p.coverAnchorX;
    p.z = p.coverAnchorZ;
    p.bodyVisualYaw = lerpAngle(p.bodyVisualYaw, p.coverYaw, Math.min(1, dt * 16));

    const corner = evaluateCornerPeek(game, p);
    p.cornerReady = Boolean(corner.ready);
    if (corner.ready) {
      p.action = 'CORNER_READY';
      p.cornerSide = corner.side;
      p.cornerDirX = corner.dirX;
      p.cornerDirZ = corner.dirZ;
      p.peekTargetX = corner.peekX;
      p.peekTargetZ = corner.peekZ;

      const wantManualPeek = game.keys.has('q') || game.keys.has('e');
      if (wantManualPeek) {
        startCornerPeek(game, true, false);
      } else if (game.mouseDownL && !p.reloading) {
        startCornerPeek(game, false, true);
      }
    } else {
      p.action = 'COVER_HUG';
    }

    updateProceduralMicroMotion(game, dt, inUx, inUz);
    return true;
  }

  if (p.action === 'CORNER_PEEK') {
    const pullOutDot = inUx * p.coverNx + inUz * p.coverNz;
    if (pullOutDot > 0.65) {
      exitCoverHug(game);
      return false;
    }

    const wantManualPeek = game.keys.has('q') || game.keys.has('e');
    const holdingPeek = wantManualPeek || p.peekBufferedFire || (game.mouseDownL && !p.reloading);

    if (holdingPeek) {
      p.peekProgress = Math.min(1, p.peekProgress + dt / TACTICAL_TUNING.peekOutSec);
      p.peekGraceTimer = wantManualPeek ? 0.05 : TACTICAL_TUNING.peekGraceSec;
    } else if (p.peekGraceTimer > 0) {
      p.peekGraceTimer -= dt;
      p.peekProgress = Math.min(1, p.peekProgress + dt / TACTICAL_TUNING.peekOutSec);
    } else {
      p.peekProgress = Math.max(0, p.peekProgress - dt / TACTICAL_TUNING.tuckBackSec);
      if (p.peekProgress <= 0) {
        p.x = p.coverAnchorX;
        p.z = p.coverAnchorZ;
        p.action = 'CORNER_READY';
        p.peekHoldManual = false;
        p.peekBufferedFire = false;
        game.audio?.playPeekSnap?.(false);
        game.vfx?.play('smoke', { position: [p.x, 0.14, p.z], count: 4 });
      }
    }

    if (p.action === 'CORNER_PEEK') {
      const eased = easeOutCubic(p.peekProgress);
      p.x = p.coverAnchorX + (p.peekTargetX - p.coverAnchorX) * eased;
      p.z = p.coverAnchorZ + (p.peekTargetZ - p.coverAnchorZ) * eased;
      p.vx = 0;
      p.vz = 0;
      p.bodyVisualYaw = lerpAngle(p.coverYaw, p.yaw, easeOutCubic(clamp(p.peekProgress * 1.15, 0, 1)));
    }

    updateProceduralMicroMotion(game, dt, inUx, inUz);
    return true;
  }

  if (p.action === 'FREE') {
    p.bodyVisualYaw = lerpAngle(p.bodyVisualYaw, p.yaw, Math.min(1, dt * 20));
    const curSpd = Math.hypot(p.vx || 0, p.vz || 0);
    // 仅在战斗房内明确正推室内掩体停住超过 0.36s 时自动贴墙（出生房、走廊墙与门廊绝不误吸；按 C 或 Shift 滑铲可随时主动贴墙）
    const activeRoom = game.layout?.rooms?.[game.activeRoomIndex];
    if (!activeRoom?.isSpawnRoom && inLen > 0.25 && curSpd < baseSpeed * 0.42) {
      const surf = probeNearestCoverSurface(game, p.x, p.z, inUx, inUz, TACTICAL_TUNING.coverProbeDist, false);
      const isInteriorCover = surf && game.layout?.grid?.[surf.ty]?.[surf.tx] === 4;
      if (surf && isInteriorCover) {
        const pushingIntoWall = -(inUx * surf.nx + inUz * surf.nz);
        if (pushingIntoWall > 0.90 && surf.dist <= TACTICAL_TUNING.coverStandoff + 0.16) {
          p.coverPushTimer += dt;
          if (p.coverPushTimer >= TACTICAL_TUNING.autoSnapPushSec) {
            enterCoverHug(game, surf, false);
          }
        } else {
          p.coverPushTimer = Math.max(0, p.coverPushTimer - dt * 5);
        }
      } else {
        p.coverPushTimer = 0;
      }
    } else {
      p.coverPushTimer = 0;
    }

    // 轻量上下文提示（靠近沙袋/集装箱时提示可撑越或按 C 贴墙）
    const vaultCandidate = probeLowCoverAhead(game, inUx, inUz);
    if (vaultCandidate) {
      p.nearContextHint = 'vault';
    } else {
      const nearCover = probeNearestCoverSurface(game, p.x, p.z, 0, 0, 1.35, false);
      p.nearContextHint = nearCover ? (nearCover.kind === 'low' ? 'low_cover' : 'cover') : null;
    }
  } else {
    p.nearContextHint = null;
    if (p.action === 'ROLLING') p.bodyVisualYaw = p.yaw;
  }

  updateProceduralMicroMotion(game, dt, inUx, inUz);
  return false;
}

function updateProceduralMicroMotion(game, dt, inUx, inUz) {
  const p = game.player;

  let targetCover = 0;
  let targetCrouch = 0;
  if (p.action === 'COVER_HUG' || p.action === 'CORNER_READY') {
    targetCover = 1;
    targetCrouch = p.coverKind === 'low' ? 1 : 0.22;
  } else if (p.action === 'CORNER_PEEK') {
    targetCover = clamp(1 - p.peekProgress * 1.15, 0, 1);
    targetCrouch = p.coverKind === 'low' ? clamp(1 - p.peekProgress * 1.15, 0, 1) : 0.14;
  }
  p.coverBlend += (targetCover - p.coverBlend) * Math.min(1, dt * 16);
  p.crouchBlend += (targetCrouch - p.crouchBlend) * Math.min(1, dt * 15);

  const targetSlide = p.action === 'SLIDING' ? 1 : 0;
  p.slideBlend += (targetSlide - p.slideBlend) * Math.min(1, dt * 18);

  // cornerSide: +1 = 士兵左侧(+X)，绕 +Y 正旋看向左侧；-1 = 士兵右侧(-X)，绕 +Y 负旋看向右侧
  const targetGlance = (p.action === 'CORNER_READY' && p.coverKind === 'high') ? (p.cornerSide * 0.54) : 0;
  p.glanceYaw += (targetGlance - p.glanceYaw) * Math.min(1, dt * 13);

  let targetTuck = 0;
  if (p.action === 'COVER_HUG' || p.action === 'CORNER_READY') {
    targetTuck = p.coverKind === 'low' ? 0.55 : 1.0;
  } else if (p.action === 'CORNER_PEEK') {
    targetTuck = clamp(1 - p.peekProgress * 1.45, 0, 1);
  } else if (p.action === 'FREE' && p.meleeTimer <= 0 && !p.reloading) {
    const dirX = Math.sin(p.yaw);
    const dirZ = Math.cos(p.yaw);
    const wallDist = game.raycastWallDistance(p.x, p.z, dirX, dirZ, TACTICAL_TUNING.weaponTuckRayDist);
    if (wallDist < TACTICAL_TUNING.weaponTuckRayDist) {
      targetTuck = clamp(1 - (wallDist - 0.52) / (TACTICAL_TUNING.weaponTuckRayDist - 0.52), 0.25, 0.72);
    }
  }
  p.weaponTuck += (targetTuck - p.weaponTuck) * Math.min(1, dt * 20);

  // CQB 闪身外倾：绕 +Z 正旋向右侧(-X)倾、负旋向左侧(+X)倾
  // cornerSide=+1(左侧墙角) → lean = -0.18；cornerSide=-1(右侧墙角) → lean = +0.18
  let targetBank = 0;
  if (p.action === 'CORNER_PEEK' && p.coverKind === 'high') {
    targetBank = -p.cornerSide * 0.18 * p.peekProgress;
  }
  p.leanBank += (targetBank - p.leanBank) * Math.min(1, dt * 14);
}
