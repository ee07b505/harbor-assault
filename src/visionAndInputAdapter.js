// 海港突击 · HARBOR ASSAULT — 2.5D 视野防遮挡与第一关输入/闸门/通关防卡死加固适配层（零侵入挂载于 client.js 末位）
// 核心修复：
// 1. 根治第一关及全战区进门瞬间卡死不动：
//    仅当玩家整圈碰撞体彻底越过激光闸门格北缘 (TILE_SIZE*0.5 + radius + 0.08 = 1.485m) 后再落锁，
//    落锁时保底清出至 -1.645m + 零嵌墙脱困保护；同时补齐中文输入法(IME)物理键码(e.code)映射与 hiddenPaused 交互唤醒；
// 2. 2.5D 全量障碍物/建筑物防遮挡：覆盖集装箱/双层叠箱/货架/储油罐/叉车/木箱堆/货仓侧墙/高灯柱/闸门柱/撤离门/黑市摊位/远景设施；
//    拆分货仓左右侧墙、压低过长 5.4m 灯柱至 3.6m 并克隆独立材质，采用「精准 5 射线实体视线判定 + 可辨半透(0.62) + 3D 棱线框与贴墙光带反馈」；
// 3. 通关全链路加固：伞兵落点安全校准(不卡掩体)、F2 重开取消切区定时器竞态、Boss 击杀清场与胜利慢动作免疫、救援条收起与全链路通关回归自测。
import * as THREE from '../vendor/three.module.min.js';
import { TILE_SIZE, generateZoneLayout } from './levelGen.js';
import { ZONES } from './data.js';
import { buildPlayerProjectileMesh } from './projectiles3d.js';

const CODE_TO_KEY = {
  KeyW: 'w',
  KeyA: 'a',
  KeyS: 's',
  KeyD: 'd',
  ArrowUp: 'arrowup',
  ArrowDown: 'arrowdown',
  ArrowLeft: 'arrowleft',
  ArrowRight: 'arrowright',
  Space: ' ',
  KeyR: 'r',
  KeyF: 'f',
  KeyG: 'g',
  KeyT: 't',
  KeyC: 'c',
  KeyQ: 'q',
  KeyE: 'e',
  KeyV: 'v',
  Digit1: '1',
  Digit2: '2',
  Digit3: '3',
  Digit4: '4',
  Digit5: '5',
};

const MOVEMENT_CODES = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
]);

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function isEditableTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function normalizeKeyFromEvent(e) {
  if (e?.code && CODE_TO_KEY[e.code]) return CODE_TO_KEY[e.code];
  if (typeof e?.key === 'string' && e.key !== 'Process' && e.key !== 'Dead' && e.key !== 'Unidentified') {
    return e.key.toLowerCase();
  }
  return null;
}

/** 计算玩家完整脱离激光闸门碰撞格所需的最小北向越线距离（半格 0.925m + 半径 0.48m + 余量） */
function getGateClearanceDist(playerRadius = 0.48, extraMargin = 0.08) {
  return TILE_SIZE * 0.5 + (playerRadius || 0.48) + extraMargin;
}

/** 校验全四区每一道闸门落锁后均 100% 密闭隔断（不存在可绕过闸门的通道缺口） */
function verifyAllGatesWatertight(baseSeed = 48291) {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let z = 0; z < ZONES.length; z++) {
    const lay = generateZoneLayout(z, baseSeed);
    for (const g of lay.gates) {
      const vis = Array.from({ length: lay.height }, () => new Uint8Array(lay.width));
      const q = [[lay.spawn.tx, lay.spawn.ty]];
      vis[lay.spawn.ty][lay.spawn.tx] = 1;
      while (q.length > 0) {
        const [cx, cy] = q.shift();
        for (const [dx, dy] of dirs) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= lay.width || ny >= lay.height || vis[ny][nx]) continue;
          const v = lay.grid[ny][nx];
          if (v !== 1 && v !== 3) continue;
          if (v === 3 && ny === g.ty && Math.abs(nx - g.tx) <= 1) continue;
          vis[ny][nx] = 1;
          q.push([nx, ny]);
        }
      }
      const targetRoom = lay.rooms[g.toRoom];
      if (!targetRoom || vis[targetRoom.cy]?.[targetRoom.cx] === 1) {
        return false;
      }
    }
  }
  return true;
}

function segmentIntersectsBox(ox, oy, oz, dx, dy, dz, minX, maxX, minY, maxY, minZ, maxZ) {
  let tmin = 0.0;
  let tmax = 1.0;

  if (Math.abs(dx) < 1e-6) {
    if (ox < minX || ox > maxX) return false;
  } else {
    let t1 = (minX - ox) / dx;
    let t2 = (maxX - ox) / dx;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  if (Math.abs(dy) < 1e-6) {
    if (oy < minY || oy > maxY) return false;
  } else {
    let t1 = (minY - oy) / dy;
    let t2 = (maxY - oy) / dy;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  if (Math.abs(dz) < 1e-6) {
    if (oz < minZ || oz > maxZ) return false;
  } else {
    let t1 = (minZ - oz) / dz;
    let t2 = (maxZ - oz) / dz;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  return tmax >= 0.02 && tmin <= 0.99;
}

function isolateSolidMaterials(meshes, clonedBucket) {
  const mats = [];
  const seen = new Set();

  for (const mesh of meshes) {
    if (!mesh || !mesh.isMesh || mesh.isSprite || !mesh.material) continue;
    const isArr = Array.isArray(mesh.material);
    const list = isArr ? mesh.material : [mesh.material];
    const nextList = [];
    let changed = false;

    for (const m of list) {
      if (!m) {
        nextList.push(m);
        continue;
      }
      const isAlreadyTranslucent = Boolean(m.transparent && (m.opacity ?? 1) < 0.96);
      const isAdditive = m.blending === THREE.AdditiveBlending;
      if (isAlreadyTranslucent || isAdditive) {
        nextList.push(m);
        continue;
      }

      if (m.userData?._occIsolated) {
        if (!seen.has(m)) {
          seen.add(m);
          mats.push(m);
        }
        nextList.push(m);
        continue;
      }

      const cloned = m.clone();
      cloned.userData = {
        ...(m.userData || {}),
        _occIsolated: true,
        _baseOpacity: m.opacity ?? 1.0,
        _baseDepthWrite: m.depthWrite ?? true,
      };
      if (clonedBucket) clonedBucket.push(cloned);
      seen.add(cloned);
      mats.push(cloned);
      nextList.push(cloned);
      changed = true;
    }

    if (changed) {
      mesh.material = isArr ? nextList : nextList[0];
    }
  }

  return mats;
}

function createOccluderRecord(meshes, kind, minOpacity, clonedBucket, extraSprites = []) {
  const mats = isolateSolidMaterials(meshes, clonedBucket);
  if (mats.length === 0) return null;

  const box = new THREE.Box3();
  const tmpBox = new THREE.Box3();
  for (const m of meshes) {
    m.updateWorldMatrix(true, false);
    tmpBox.setFromObject(m);
    if (!tmpBox.isEmpty()) box.union(tmpBox);
  }
  if (box.isEmpty()) return null;

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const sprites = [];
  for (const sp of extraSprites) {
    if (sp?.isSprite && sp.material) {
      if (sp.material.userData?._baseOpacity == null) {
        sp.material.userData = { ...(sp.material.userData || {}), _baseOpacity: sp.material.opacity ?? 0.48 };
      }
      sprites.push(sp.material);
    }
  }

  return {
    kind,
    minOpacity,
    minX: box.min.x,
    maxX: box.max.x,
    minY: Math.max(0.05, box.min.y),
    maxY: box.max.y,
    minZ: box.min.z,
    maxZ: box.max.z,
    cx: center.x,
    cz: center.z,
    hx: size.x * 0.5,
    hz: size.z * 0.5,
    topY: box.max.y,
    mats,
    sprites,
    opacity: 1.0,
  };
}

function compactLampPostGroup(group) {
  const solidMeshes = [];
  const haloSprites = [];
  const shouldCompact = !group.userData._lampCompacted;
  if (shouldCompact) group.userData._lampCompacted = true;

  for (const ch of group.children) {
    if (ch.isSprite) {
      if (shouldCompact && ch.position.y > 3.8) ch.position.y -= 1.78;
      haloSprites.push(ch);
    } else if (ch.isMesh) {
      if (ch.userData?.noShadow && ch.position.y < 0.25) continue;
      if (shouldCompact) {
        if (ch.scale.y > 4.2 && Math.abs(ch.position.y - 2.7) < 0.5) {
          ch.scale.y = 3.60;
          ch.position.y = 1.80;
        } else if (ch.position.y > 3.8) {
          ch.position.y -= 1.78;
        }
      }
      solidMeshes.push(ch);
    }
  }

  if (shouldCompact) group.updateMatrixWorld(true);
  return { solidMeshes, haloSprites };
}

function createOcclusionBeaconRing() {
  const group = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.72, 28), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 990;

  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xfde68a,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
  });
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.34, 3), coreMat);
  arrow.rotation.x = Math.PI * 0.5;
  arrow.position.set(0, 0.04, 0.86);
  arrow.renderOrder = 991;

  group.add(ring, arrow);
  group.visible = false;
  return { group, ringMat, coreMat };
}

/** 贴墙/背靠掩体时在人物与掩体贴合面脚底亮起琥珀金接触光带，一眼感知自己已紧靠障碍物 */
function createCoverContactBar() {
  const group = new THREE.Group();
  const barMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
  });
  const bar = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.13), barMat);
  bar.rotation.x = -Math.PI / 2;
  bar.position.y = 0.08;
  bar.renderOrder = 992;

  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
  });
  const core = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.055), glowMat);
  core.rotation.x = -Math.PI / 2;
  core.position.y = 0.085;
  core.renderOrder = 993;

  group.add(bar, core);
  group.visible = false;
  return { group, barMat, glowMat };
}

/** 为可虚化的场内高掩体构建贴地硬边底框 + 虚化期 3D 结构棱线框（告别纯透明纸片感，保留完整实体边界与靠墙触感） */
function attachCoverFootprintFrame(occ, worldGroup, disposables) {
  if (!occ || occ.kind !== 'cover' || !worldGroup) return;
  const w = Math.max(0.6, occ.maxX - occ.minX);
  const h = Math.max(0.8, occ.maxY - occ.minY);
  const d = Math.max(0.6, occ.maxZ - occ.minZ);
  const borderW = 0.075;

  const group = new THREE.Group();
  group.position.set(occ.cx, 0.055, occ.cz);
  group.visible = false;
  group.userData.noShadow = true;

  const frameMat = new THREE.MeshBasicMaterial({
    color: 0x93c5fd,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const geoH = new THREE.PlaneGeometry(w + borderW, borderW);
  const geoV = new THREE.PlaneGeometry(borderW, Math.max(0.1, d - borderW));

  const topEdge = new THREE.Mesh(geoH, frameMat);
  topEdge.rotation.x = -Math.PI / 2;
  topEdge.position.z = -d * 0.5;
  const botEdge = new THREE.Mesh(geoH, frameMat);
  botEdge.rotation.x = -Math.PI / 2;
  botEdge.position.z = d * 0.5;
  const leftEdge = new THREE.Mesh(geoV, frameMat);
  leftEdge.rotation.x = -Math.PI / 2;
  leftEdge.position.x = -w * 0.5;
  const rightEdge = new THREE.Mesh(geoV, frameMat);
  rightEdge.rotation.x = -Math.PI / 2;
  rightEdge.position.x = w * 0.5;

  for (const m of [topEdge, botEdge, leftEdge, rightEdge]) {
    m.userData.noShadow = true;
    m.renderOrder = 40;
    group.add(m);
  }
  worldGroup.add(group);

  // 3D 结构棱线框（仅在掩体进入半透明状态时浮现，使 62% 半透集装箱/货架仍保持清晰立体轮廓与硬边边界）
  const boxGeo = new THREE.BoxGeometry(w, h, d);
  const wireGeo = new THREE.EdgesGeometry(boxGeo);
  boxGeo.dispose();
  const wireMat = new THREE.LineBasicMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const wire = new THREE.LineSegments(wireGeo, wireMat);
  wire.position.set(occ.cx, occ.minY + h * 0.5, occ.cz);
  wire.visible = false;
  wire.userData.noShadow = true;
  wire.renderOrder = 42;
  worldGroup.add(wire);

  disposables.push(frameMat, geoH, geoV, wireMat, wireGeo);
  occ.footprint = { group, frameMat, wire, wireMat };
}

function syncOccluderMaterials(occ, isContact = false) {
  const isFaded = occ.opacity < 0.96;
  for (const mat of occ.mats) {
    const baseOp = mat.userData?._baseOpacity ?? 1.0;
    const baseDW = mat.userData?._baseDepthWrite ?? true;
    const nextOp = baseOp * occ.opacity;
    const nextDW = isFaded ? false : baseDW;
    if (Math.abs(mat.opacity - nextOp) > 0.004 || mat.transparent !== isFaded || mat.depthWrite !== nextDW) {
      mat.transparent = isFaded;
      mat.opacity = nextOp;
      mat.depthWrite = nextDW;
      mat.needsUpdate = true;
    }
  }
  for (const smat of occ.sprites || []) {
    const baseOp = smat.userData?._baseOpacity ?? 0.48;
    smat.opacity = baseOp * (isFaded ? Math.max(0.24, occ.opacity) : 1.0);
  }
  if (occ.footprint) {
    const showFrame = isFaded || isContact;
    const fadeStrength = Math.min(1, Math.max(0, (0.96 - occ.opacity) / Math.max(0.1, 0.96 - occ.minOpacity)));
    occ.footprint.group.visible = showFrame;
    if (showFrame) {
      occ.footprint.frameMat.color.setHex(isContact ? 0xfbbf24 : 0x93c5fd);
      occ.footprint.frameMat.opacity = isContact ? 0.88 : (0.62 * fadeStrength);
    }
    if (occ.footprint.wire && occ.footprint.wireMat) {
      occ.footprint.wire.visible = isFaded;
      if (isFaded) {
        occ.footprint.wireMat.color.setHex(isContact ? 0xfde68a : 0xe2e8f0);
        occ.footprint.wireMat.opacity = (isContact ? 0.72 : 0.46) * fadeStrength;
      }
    }
  }
}

export function applyVisionAndInputFixes(GameClass) {
  const proto = GameClass.prototype;
  if (proto._visionAndInputPatched) return;
  proto._visionAndInputPatched = true;

  const origInitThree = proto.initThree;
  const origClearWorld = proto.clearWorld;
  const origRebuildLive = proto.rebuildLiveVisualsAfterAssets;
  const origRenderZoneGeometry = proto.renderZoneGeometry;
  const origStartNewRun = proto.startNewRun;
  const origLoadZone = proto.loadZone;
  const origHideLiveOverlays = proto.hideLiveOverlays;
  const origKillEnemy = proto.killEnemy;
  const origDamagePlayer = proto.damagePlayer;
  const origSpawnParachuteDrop = proto.spawnParachuteDrop;
  const origEnterRoom = proto.enterRoom;
  const origResolveCircleMove = proto.resolveCircleMove;
  const origUpdateCamera = proto.updateCamera;
  const origBindInputs = proto.bindInputs;
  const origExposeAgentHook = proto.exposeAgentHook;

  proto.initThree = function initThree(...args) {
    origInitThree.apply(this, args);
    this._clonedOccluderMats = [];
    this._occProjMatrix = new THREE.Matrix4();
    this._occTmpVec = new THREE.Vector3();
    this._occlusionRing = createOcclusionBeaconRing();
    this.scene.add(this._occlusionRing.group);
    this._coverContactBar = createCoverContactBar();
    this.scene.add(this._coverContactBar.group);
  };

  proto._disposeClonedOccluderMats = function _disposeClonedOccluderMats() {
    if (!this._clonedOccluderMats?.length) return;
    for (const m of this._clonedOccluderMats) {
      try { m.dispose(); } catch {}
    }
    this._clonedOccluderMats = [];
  };

  proto.clearWorld = function clearWorld(...args) {
    this._disposeClonedOccluderMats();
    return origClearWorld.apply(this, args);
  };

  proto.rebuildLiveVisualsAfterAssets = function rebuildLiveVisualsAfterAssets(...args) {
    this._disposeClonedOccluderMats();
    this.tallOccluders = [];
    const res = origRebuildLive.apply(this, args);
    if (this.playerVisual?.updateAnim && !this.playerVisual._tacticalAnimWrapped) {
      const baseAnim = this.playerVisual.updateAnim;
      this.playerVisual._tacticalAnimWrapped = true;
      this.playerVisual.updateAnim = (dt, st) => {
        const p = this.player;
        if (p && st) {
          if (p.action === 'SLIDING' || p.action === 'VAULTING') return baseAnim(dt, { ...st, speed: 0 });
          if (p.action === 'COVER_HUG' || p.action === 'CORNER_READY') {
            return baseAnim(dt, { ...st, speed: Math.abs(p.shimmySpeed || 0) > 0.12 ? 1.35 : 0 });
          }
          if (p.action === 'CORNER_PEEK') {
            const movingStep = (p.peekProgress || 0) > 0.06 && (p.peekProgress || 0) < 0.90;
            return baseAnim(dt, { ...st, speed: movingStep ? 1.55 : 0 });
          }
        }
        return baseAnim(dt, st);
      };
    }
    return res;
  };

  proto.renderZoneGeometry = function renderZoneGeometry(layout, opts) {
    this._disposeClonedOccluderMats();
    this.tallOccluders = [];
    const res = origRenderZoneGeometry.call(this, layout, opts);
    this._rebuildUniversalOccluders(layout);
    return res;
  };

  proto._rebuildUniversalOccluders = function _rebuildUniversalOccluders(layout) {
    if (!layout || !this.worldGroup) return;

    this._clonedOccluderMats = this._clonedOccluderMats || [];
    const bucket = this._clonedOccluderMats;
    const minPlayX = layout.toWorldX(layout.bounds.minTx);
    const maxPlayX = layout.toWorldX(layout.bounds.maxTx);
    const minPlayZ = layout.toWorldZ(layout.bounds.minTy);
    const mainRooms = layout.rooms.filter(r => !r.isEventRoom);
    const northHorizonZ = mainRooms[mainRooms.length - 1]?.worldCz ?? minPlayZ;

    this.worldGroup.updateMatrixWorld(true);
    this.dynamicGroup?.updateMatrixWorld(true);

    const occluders = [];
    const box = new THREE.Box3();
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();

    const gateGroupMap = new Map();
    for (const gm of this.gateMeshes || []) {
      if (gm?.group) gateGroupMap.set(gm.group, gm);
    }
    const buoyRoots = new Set((this.buoys || []).map(b => b.root));
    const standaloneTallMeshes = [];

    for (const child of [...this.worldGroup.children]) {
      if (!child || child === this.gulls?.root || buoyRoots.has(child)) continue;
      if (child.isInstancedMesh) continue;

      box.setFromObject(child);
      // 齐腰矮掩体（沙袋、静态工业铁桶 ≤ 1.45m）永不虚化，始终保持 100% 实体质感
      if (box.isEmpty() || box.max.y <= 1.45) continue;
      box.getSize(size);
      box.getCenter(center);

      if (child.isGroup && box.max.y > 8.5) {
        if (size.z > 32) {
          if (box.min.x < maxPlayX + 12.0) {
            child.position.x += (maxPlayX + 14.0 - box.min.x);
            child.updateMatrixWorld(true);
            box.setFromObject(child);
          }
        } else {
          const isLeft = center.x < (minPlayX + maxPlayX) * 0.5;
          const desiredMaxZ = Math.min(minPlayZ, northHorizonZ) - 8.5;
          if (box.max.z > desiredMaxZ) {
            child.position.z -= (box.max.z - desiredMaxZ);
          }
          if (isLeft && box.max.x > minPlayX - 7.5) {
            child.position.x -= (box.max.x - (minPlayX - 7.5));
          } else if (!isLeft && box.min.x < maxPlayX + 7.5) {
            child.position.x += ((maxPlayX + 7.5) - box.min.x);
          }
          child.updateMatrixWorld(true);
        }
        const megaMeshes = [];
        child.traverse(ch => { if (ch.isMesh) megaMeshes.push(ch); });
        const rec = createOccluderRecord(megaMeshes, 'mega', 0.22, bucket);
        if (rec) occluders.push(rec);
        continue;
      }

      if (gateGroupMap.has(child)) {
        const gm = gateGroupMap.get(child);
        for (const sub of child.children) {
          if (!sub.isMesh || sub === gm.barrier) continue;
          const rec = createOccluderRecord([sub], 'gate_post', 0.56, bucket);
          if (rec) occluders.push(rec);
        }
        continue;
      }

      if (this.exitMesh?.group === child) {
        const frameMeshes = [];
        child.traverse(ch => {
          if (ch.isMesh && !ch.userData?.noShadow) frameMeshes.push(ch);
        });
        const rec = createOccluderRecord(frameMeshes, 'exit_gate', 0.56, bucket);
        if (rec) occluders.push(rec);
        continue;
      }

      const isLampPost =
        child.isGroup &&
        box.max.y >= 3.2 &&
        box.max.y <= 7.0 &&
        child.children.some(c => c.isSprite);
      if (isLampPost) {
        const { solidMeshes, haloSprites } = compactLampPostGroup(child);
        const rec = createOccluderRecord(solidMeshes, 'lamp', 0.34, bucket, haloSprites);
        if (rec) occluders.push(rec);
        continue;
      }

      const isWarehouseTruss =
        child.isGroup &&
        layout.zone?.id === 'customs' &&
        size.x > 10.0 &&
        box.max.y >= 2.8 &&
        box.max.y <= 4.8;
      if (isWarehouseTruss) {
        const leftMeshes = [];
        const rightMeshes = [];
        const mBox = new THREE.Box3();
        const mCenter = new THREE.Vector3();
        child.traverse(ch => {
          if (!ch.isMesh) return;
          mBox.setFromObject(ch);
          mBox.getCenter(mCenter);
          if (mCenter.x < center.x) leftMeshes.push(ch);
          else rightMeshes.push(ch);
        });
        const recL = createOccluderRecord(leftMeshes, 'wall', 0.28, bucket);
        const recR = createOccluderRecord(rightMeshes, 'wall', 0.28, bucket);
        if (recL) occluders.push(recL);
        if (recR) occluders.push(recR);
        continue;
      }

      if (child.isMesh) {
        standaloneTallMeshes.push({ mesh: child, cx: center.x, cz: center.z });
        continue;
      }

      if (child.isGroup) {
        const grpMeshes = [];
        child.traverse(ch => {
          if (ch.isMesh && !(ch.userData?.noShadow && ch.position.y < 0.25)) grpMeshes.push(ch);
        });
        const rec = createOccluderRecord(grpMeshes, 'cover', 0.62, bucket);
        if (rec) {
          attachCoverFootprintFrame(rec, this.worldGroup, bucket);
          occluders.push(rec);
        }
      }
    }

    const usedMeshIdx = new Set();
    for (let i = 0; i < standaloneTallMeshes.length; i++) {
      if (usedMeshIdx.has(i)) continue;
      usedMeshIdx.add(i);
      const groupMeshes = [standaloneTallMeshes[i].mesh];
      for (let j = i + 1; j < standaloneTallMeshes.length; j++) {
        if (usedMeshIdx.has(j)) continue;
        if (
          Math.abs(standaloneTallMeshes[j].cx - standaloneTallMeshes[i].cx) < 0.65 &&
          Math.abs(standaloneTallMeshes[j].cz - standaloneTallMeshes[i].cz) < 0.65
        ) {
          usedMeshIdx.add(j);
          groupMeshes.push(standaloneTallMeshes[j].mesh);
        }
      }
      const rec = createOccluderRecord(groupMeshes, 'cover', 0.62, bucket);
      if (rec) {
        attachCoverFootprintFrame(rec, this.worldGroup, bucket);
        occluders.push(rec);
      }
    }

    for (const st of this.marketStalls || []) {
      if (!st?.vis?.root) continue;
      st.vis.root.updateMatrixWorld(true);
      box.setFromObject(st.vis.root);
      if (box.isEmpty() || box.max.y <= 1.45) continue;
      const stallMeshes = [];
      st.vis.root.traverse(ch => {
        if (ch.isMesh && !ch.userData?.noShadow) stallMeshes.push(ch);
      });
      const rec = createOccluderRecord(stallMeshes, 'stall', 0.56, bucket);
      if (rec) occluders.push(rec);
    }

    this.tallOccluders = occluders;
  };

  proto.updateTallOccluderFade = function updateTallOccluderFade() {};

  proto._runUniversalOccluderFade = function _runUniversalOccluderFade(dt) {
    const occluders = this.tallOccluders;
    const p = this.player;
    const cam = this.camera;
    if (!occluders?.length || !p || !cam) return;

    cam.updateMatrixWorld();
    const projMat = this._occProjMatrix || (this._occProjMatrix = new THREE.Matrix4());
    projMat.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const tmpV = this._occTmpVec || (this._occTmpVec = new THREE.Vector3());

    const cx = cam.position.x;
    const cy = cam.position.y;
    const cz = cam.position.z;
    const px = p.x;
    const pz = p.z;

    tmpV.set(px, 0.95, pz).applyMatrix4(projMat);
    const pNdcX = tmpV.x;
    const pNdcY = tmpV.y;
    const pNdcZ = tmpV.z;

    // 精准对齐人物本体的 5 条视线（脚/躯干/头部 + 紧凑躯干左右侧），绝不误虚化正面或东西侧贴靠的未遮挡掩体
    const targets = [
      [px, 0.25, pz],
      [px, 0.95, pz],
      [px, 1.55, pz],
      [px - 0.24, 0.95, pz],
      [px + 0.24, 0.95, pz],
    ];

    const isPlaying = this.phase === 'playing';
    const isHugging = Boolean(isPlaying && (p.action === 'COVER_HUG' || p.action === 'CORNER_READY'));
    const rateOut = Math.min(1, Math.max(0.20, dt * 18));
    const rateIn = Math.min(1, Math.max(0.10, dt * 9));
    let anyOccluding = false;

    for (const occ of occluders) {
      let occluding = false;

      if (isPlaying) {
        const distX = Math.abs(occ.cx - px);
        const distZ = Math.abs(occ.cz - pz);
        const maxRange = occ.kind === 'wall' ? 28 : occ.kind === 'mega' ? 60 : 22;

        if (distX <= maxRange + occ.hx && distZ <= maxRange + occ.hz) {
          // 仅当掩体确实位于玩家南侧（夹在斜俯视南侧镜头与人物之间）或为场外高墙/巨型建筑/路灯时才检测遮挡
          const isOuterBackdrop = occ.kind === 'wall' || occ.kind === 'lamp' || occ.kind === 'mega';
          const canOccludeFromSouth = isOuterBackdrop || occ.maxZ > pz + 0.12;

          if (canOccludeFromSouth) {
            const padXZ = occ.kind === 'wall' ? 0.55 : occ.kind === 'lamp' ? 0.45 : 0.02;
            const bMinX = occ.minX - padXZ;
            const bMaxX = occ.maxX + padXZ;
            const bMinY = Math.max(0.05, occ.minY - 0.05);
            const bMaxY = occ.maxY + (occ.kind === 'cover' ? 0.04 : 0.16);
            const bMinZ = occ.minZ - padXZ;
            const bMaxZ = occ.maxZ + padXZ;

            for (let i = 0; i < targets.length; i++) {
              const tp = targets[i];
              if (
                segmentIntersectsBox(
                  cx, cy, cz,
                  tp[0] - cx, tp[1] - cy, tp[2] - cz,
                  bMinX, bMaxX, bMinY, bMaxY, bMinZ, bMaxZ
                )
              ) {
                occluding = true;
                break;
              }
            }
          }

          if (!occluding && occ.kind === 'wall') {
            const nearWallX = Math.abs(px - occ.cx) < 4.5;
            const alongWallZ = pz >= occ.minZ - 2.2 && pz <= occ.maxZ + 6.0;
            if (nearWallX && alongWallZ) occluding = true;
          }
          if (!occluding && occ.kind === 'lamp') {
            if (Math.hypot(px - occ.cx, pz - occ.cz) < 5.6 && occ.cz >= pz - 0.8) {
              occluding = true;
            }
          }

          // 场内实心箱体类 cover 仅以 5 条精确 3D 镜头射线判定遮挡（杜绝东西侧靠墙时因斜投影外接矩形产生误虚化）；
          // 场外高墙/巨型建筑/灯柱/摊位/门柱继续启用屏幕空间投影保护兜底
          if (!occluding && canOccludeFromSouth && occ.kind !== 'cover') {
            let ndcMinX = Infinity, ndcMaxX = -Infinity;
            let ndcMinY = Infinity, ndcMaxY = -Infinity;
            let nearPlayerDepth = false;
            let visibleCorner = false;

            const xs = [occ.minX, occ.maxX];
            const ys = [occ.minY, occ.maxY];
            const zs = [occ.minZ, occ.maxZ];
            for (let xi = 0; xi < 2; xi++) {
              for (let yi = 0; yi < 2; yi++) {
                for (let zi = 0; zi < 2; zi++) {
                  tmpV.set(xs[xi], ys[yi], zs[zi]).applyMatrix4(projMat);
                  if (tmpV.z >= -1.05 && tmpV.z <= 1.05) {
                    visibleCorner = true;
                    if (tmpV.x < ndcMinX) ndcMinX = tmpV.x;
                    if (tmpV.x > ndcMaxX) ndcMaxX = tmpV.x;
                    if (tmpV.y < ndcMinY) ndcMinY = tmpV.y;
                    if (tmpV.y > ndcMaxY) ndcMaxY = tmpV.y;
                    if (tmpV.z < pNdcZ + 0.008) nearPlayerDepth = true;
                  }
                }
              }
            }

            if (visibleCorner && nearPlayerDepth) {
              const marginX = occ.kind === 'wall' ? 0.20 : 0.06;
              const marginY = occ.kind === 'wall' ? 0.22 : 0.08;
              const overlapsPlayerZone =
                ndcMaxX >= pNdcX - marginX &&
                ndcMinX <= pNdcX + marginX &&
                ndcMaxY >= pNdcY - marginY &&
                ndcMinY <= pNdcY + marginY;

              const intrudesSouthForeground =
                isOuterBackdrop &&
                occ.maxZ > pz + 1.0 &&
                ndcMaxX >= -1.02 &&
                ndcMinX <= 1.02 &&
                ndcMaxY >= -1.02 &&
                ndcMinY <= 0.20;

              if (overlapsPlayerZone || intrudesSouthForeground) {
                occluding = true;
              }
            }
          }
        }
      }

      if (occluding) anyOccluding = true;

      const targetOp = occluding ? occ.minOpacity : 1.0;
      const rate = occluding ? rateOut : rateIn;
      occ.opacity += (targetOp - occ.opacity) * rate;
      if (Math.abs(occ.opacity - targetOp) < 0.012) occ.opacity = targetOp;

      // 检测玩家是否正在紧贴/背靠该高掩体（靠背时底框与棱线亮琥珀金，强化“已贴紧掩体”的空间触感）
      let isContact = false;
      if (isPlaying && occ.kind === 'cover') {
        const dxEdge = Math.max(occ.minX - px, 0, px - occ.maxX);
        const dzEdge = Math.max(occ.minZ - pz, 0, pz - occ.maxZ);
        const edgeDist = Math.hypot(dxEdge, dzEdge);
        isContact = isHugging ? edgeDist < 0.85 : (occ.opacity < 0.94 && edgeDist < 0.65);
      }

      syncOccluderMaterials(occ, isContact);
    }

    if (this._occlusionRing) {
      const targetRingOp = isPlaying && anyOccluding ? 0.52 : 0.0;
      const curOp = this._occlusionRing.ringMat.opacity;
      const nextOp = curOp + (targetRingOp - curOp) * Math.min(1, dt * 14);
      this._occlusionRing.ringMat.opacity = nextOp < 0.01 ? 0 : nextOp;
      this._occlusionRing.coreMat.opacity = nextOp < 0.01 ? 0 : nextOp * 1.15;
      this._occlusionRing.group.visible = nextOp >= 0.01;
      if (this._occlusionRing.group.visible) {
        this._occlusionRing.group.position.set(px, 0.10, pz);
        this._occlusionRing.group.rotation.y = p.yaw || 0;
      }
    }

    // 贴墙/背靠掩体接触光带：无论高低掩体或是否虚化，背靠即刻在墙面脚下亮起清晰琥珀金接触线
    if (this._coverContactBar) {
      const wantContact = isHugging && (Math.abs(p.coverNx || 0) + Math.abs(p.coverNz || 0)) > 0.5;
      const targetBarOp = wantContact ? 0.88 : 0.0;
      const curOp = this._coverContactBar.barMat.opacity;
      const nextOp = curOp + (targetBarOp - curOp) * Math.min(1, dt * 18);
      this._coverContactBar.barMat.opacity = nextOp < 0.01 ? 0 : nextOp;
      this._coverContactBar.glowMat.opacity = nextOp < 0.01 ? 0 : nextOp * 0.95;
      this._coverContactBar.group.visible = nextOp >= 0.01;
      if (this._coverContactBar.group.visible) {
        const nx = p.coverNx ?? 0;
        const nz = p.coverNz ?? 1;
        this._coverContactBar.group.position.set(px - nx * 0.48, 0.0, pz - nz * 0.48);
        this._coverContactBar.group.rotation.y = Math.atan2(nx, nz);
      }
    }

    const radarEl = document.querySelector('.hud-bl-radar');
    if (radarEl) {
      const nearRadar = isPlaying && pNdcX < -0.50 && pNdcY < -0.42;
      const wantOp = nearRadar ? '0.28' : '';
      if (radarEl.style.opacity !== wantOp) radarEl.style.opacity = wantOp;
    }
  };

  proto.updateCamera = function updateCamera(dt) {
    const res = origUpdateCamera.call(this, dt);
    this._runUniversalOccluderFade(dt);
    return res;
  };

  // 空降伞兵落点安全校准（防止伞兵落进集装箱内部导致卡怪无法清房）
  if (origSpawnParachuteDrop) {
    proto.spawnParachuteDrop = function spawnParachuteDrop(typeId, x, z, roomIndex) {
      const safe = this.layout ? this._ensureStandablePosition(x, z, 0.56) : { x, z };
      return origSpawnParachuteDrop.call(this, typeId, safe.x, safe.z, roomIndex);
    };
  }

  // 救援倒计时条在切界面/战报/切区时强制收起，避免残留遮挡
  if (origHideLiveOverlays) {
    proto.hideLiveOverlays = function hideLiveOverlays(...args) {
      document.getElementById('rescue-bar')?.classList.add('hidden');
      return origHideLiveOverlays.apply(this, args);
    };
  }

  // Boss 击杀后胜利慢动作期间免疫残余火力伤害，杜绝“击杀 Boss 后反被残余迫击炮炸死”
  if (origDamagePlayer) {
    proto.damagePlayer = function damagePlayer(...args) {
      if ((this.pendingVictoryTimer || 0) > 0) return;
      return origDamagePlayer.apply(this, args);
    };
  }

  // 击杀最终 Boss 瞬间同步清扫其召唤小怪、半空伞兵与场上敌方弹幕/迫击炮/火场，确保无缝进入胜利慢动作结算
  if (origKillEnemy) {
    proto.killEnemy = function killEnemy(e, ...rest) {
      if (e?.cfg?.isBoss && !this._bossKillSweepActive) {
        this._bossKillSweepActive = true;
        try {
          const bossRoomIdx = e.roomIndex;
          for (const other of this.enemies || []) {
            if (other !== e && other.alive && other.roomIndex === bossRoomIdx) {
              other.alive = false;
              if (other.sniperLaser) { this.dynamicGroup?.remove(other.sniperLaser); other.sniperLaser = null; }
              if (other.sniperDotMesh) { this.dynamicGroup?.remove(other.sniperDotMesh); other.sniperDotMesh = null; }
              if (other.vis?.root) this.dynamicGroup?.remove(other.vis.root);
              this.vfx?.play?.('smoke', { position: [other.x, 0.7, other.z], count: 8 });
            }
          }
          for (let i = (this.parachutes?.length || 0) - 1; i >= 0; i--) {
            const pc = this.parachutes[i];
            if (pc.roomIndex === bossRoomIdx) {
              this.dynamicGroup?.remove(pc.canopy, pc.shadowRing);
              this.parachutes.splice(i, 1);
            }
          }
          for (let i = (this.projectiles?.length || 0) - 1; i >= 0; i--) {
            if (this.projectiles[i].owner === 'enemy') {
              this.dynamicGroup?.remove(this.projectiles[i].mesh);
              this.projectiles.splice(i, 1);
            }
          }
          for (let i = (this.grenades?.length || 0) - 1; i >= 0; i--) {
            if (this.grenades[i].owner === 'enemy') {
              this.dynamicGroup?.remove(this.grenades[i].mesh, this.grenades[i].ring);
              this.grenades.splice(i, 1);
            }
          }
          for (let i = (this.fields?.length || 0) - 1; i >= 0; i--) {
            this.dynamicGroup?.remove(this.fields[i].mesh);
            this.fields.splice(i, 1);
          }
        } finally {
          this._bossKillSweepActive = false;
        }
      }
      return origKillEnemy.call(this, e, ...rest);
    };
  }

  // 切区转场防 F2 重开竞态
  proto.transitionToZone = function transitionToZone(nextIdx) {
    if (this.zoneTransitioning || nextIdx >= ZONES.length) return;
    this.zoneTransitioning = true;
    const token = (this._runEpoch || 0);
    this.audio?.playZoneTransition?.();
    const nextZone = ZONES[nextIdx] || ZONES[0];
    const curtain = document.getElementById('zone-curtain');
    const subEl = document.getElementById('curtain-sub');
    const titleEl = document.getElementById('curtain-title');
    if (curtain && subEl && titleEl) {
      subEl.textContent = nextZone.sub;
      titleEl.textContent = nextZone.name;
      curtain.classList.remove('hidden');
      requestAnimationFrame(() => curtain.classList.add('show'));
      setTimeout(() => {
        if ((this._runEpoch || 0) !== token) {
          curtain.classList.remove('show');
          curtain.classList.add('hidden');
          this.zoneTransitioning = false;
          return;
        }
        this.loadZone(nextIdx, false);
        curtain.classList.remove('show');
        setTimeout(() => {
          curtain.classList.add('hidden');
          this.zoneTransitioning = false;
        }, 280);
      }, 320);
    } else {
      this.loadZone(nextIdx, false);
      this.zoneTransitioning = false;
    }
  };

  proto.loadZone = function loadZone(...args) {
    document.getElementById('rescue-bar')?.classList.add('hidden');
    const res = origLoadZone.apply(this, args);
    if (this.player) {
      const safe = this._ensureStandablePosition(this.player.x, this.player.z, this.player.radius || 0.48);
      this.player.x = safe.x;
      this.player.z = safe.z;
    }
    return res;
  };

  // 4. 根治第一关及全战区进门卡死核心 Bug
  proto.enterRoom = function enterRoom(roomIdx) {
    const room = this.layout?.rooms?.[roomIdx];
    const p = this.player;
    const pRadius = p?.radius || 0.48;
    const clearDist = getGateClearanceDist(pRadius, 0.08); // 1.485m，整圈越过闸门格北缘

    if (room?.gateIn && p && room.state === 'UNVISITED') {
      const pastGateCompletely = p.z < room.gateIn.worldZ - clearDist;
      if (!pastGateCompletely) {
        return;
      }
    }

    const res = origEnterRoom.call(this, roomIdx);

    if (room?.gateIn && p && room.state === 'LOCKED') {
      const safeDist = getGateClearanceDist(pRadius, 0.24); // 1.645m，保底留出 0.24m 安全余量
      const halfOpen = Math.max(0.4, (room.gateIn.widthTiles * TILE_SIZE) * 0.5 - pRadius - 0.14);
      if (p.z > room.gateIn.worldZ - safeDist) {
        p.z = room.gateIn.worldZ - safeDist;
        p.x = clamp(p.x, room.gateIn.worldX - halfOpen, room.gateIn.worldX + halfOpen);
      }
      const unstuck = this._ensureStandablePosition(p.x, p.z, pRadius);
      p.x = unstuck.x;
      p.z = unstuck.z;
    }
    return res;
  };

  // 5. 零嵌墙脱困保护
  proto._isCircleClear = function _isCircleClear(nx, nz, radius) {
    if (!this.layout) return true;
    const ox = this.layout.originX;
    const oz = this.layout.originZ;
    const minX = Math.floor((nx + ox - radius + TILE_SIZE * 0.5) / TILE_SIZE);
    const maxX = Math.floor((nx + ox + radius + TILE_SIZE * 0.5) / TILE_SIZE);
    const minY = Math.floor((nz + oz - radius + TILE_SIZE * 0.5) / TILE_SIZE);
    const maxY = Math.floor((nz + oz + radius + TILE_SIZE * 0.5) / TILE_SIZE);
    for (let ty = minY; ty <= maxY; ty++) {
      for (let tx = minX; tx <= maxX; tx++) {
        if (this.isBlockedTile(tx, ty)) return false;
      }
    }
    return true;
  };

  proto._ensureStandablePosition = function _ensureStandablePosition(x, z, radius) {
    if (this._isCircleClear(x, z, radius)) return { x, z };
    for (let r = 0.22; r <= 2.6; r += 0.22) {
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        const cx = x + Math.cos(ang) * r;
        const cz = z + Math.sin(ang) * r;
        if (this._isCircleClear(cx, cz, radius)) return { x: cx, z: cz };
      }
    }
    return { x, z };
  };

  proto.resolveCircleMove = function resolveCircleMove(x, z, dx, dz, radius) {
    if (this.layout && !this._isCircleClear(x, z, radius)) {
      const safe = this._ensureStandablePosition(x, z, radius);
      return origResolveCircleMove.call(this, safe.x, safe.z, dx, dz, radius);
    }
    return origResolveCircleMove.call(this, x, z, dx, dz, radius);
  };

  // 6. 开局复位确保取消后台暂停、递增 runEpoch 并校正出生点
  proto.startNewRun = function startNewRun(...args) {
    this._runEpoch = (this._runEpoch || 0) + 1;
    this.hiddenPaused = false;
    this.zoneTransitioning = false;
    document.getElementById('zone-curtain')?.classList.add('hidden');
    this.keys?.clear?.();
    const res = origStartNewRun.apply(this, args);
    this.hiddenPaused = false;
    this.lastFrameTime = performance.now();
    if (this.player) {
      const safe = this._ensureStandablePosition(this.player.x, this.player.z, this.player.radius || 0.48);
      this.player.x = safe.x;
      this.player.z = safe.z;
    }
    return res;
  };

  // 7. 中文输入法(IME)物理键码双轨兼容 + hiddenPaused 交互自动唤醒
  proto.bindInputs = function bindInputs() {
    origBindInputs.call(this);

    const wakeIfHiddenPaused = () => {
      if (this.hiddenPaused && !document.hidden) {
        this.hiddenPaused = false;
        this.lastFrameTime = performance.now();
        if (this.audio?.ctx && this.audio.ctx.state === 'suspended' && !this.audio.muted) {
          this.audio.ctx.resume().catch(() => {});
        }
      }
    };

    window.addEventListener('pointerdown', wakeIfHiddenPaused, { passive: true });
    window.addEventListener('mousedown', wakeIfHiddenPaused, { passive: true });

    window.addEventListener('keydown', e => {
      wakeIfHiddenPaused();
      if (isEditableTarget(e.target)) return;

      const normKey = normalizeKeyFromEvent(e);
      if (!normKey) return;

      const rawKey = typeof e.key === 'string' ? e.key.toLowerCase() : '';
      const imeSwallowed = rawKey !== normKey;

      if (this.phase === 'playing') {
        if (MOVEMENT_CODES.has(e.code) || e.code === 'Space') {
          e.preventDefault();
        }
        this.keys.add(normKey);

        if (imeSwallowed && !e.repeat) {
          if (normKey === ' ') this.triggerRoll?.();
          else if (normKey === 'r') {
            if (this.player?.reloading) this.tryActiveReloadHit?.();
            else this.startReload?.();
          } else if (normKey === 'f') {
            this.tryInteractF?.();
          } else if (normKey === 't') {
            this.cycleGadget?.();
          } else if (normKey === 'g' && !this.grenadeHolding && (this.player?.grenadeCount || 0) > 0) {
            this.grenadeHolding = true;
            this.grenadeCharge = 0;
            this.audio?.playGrenadePin?.();
          } else if (normKey >= '1' && normKey <= '5') {
            this.switchSlot?.(Number(normKey) - 1);
          } else if (normKey === 'c') {
            let mx = 0, mz = 0;
            if (this.keys.has('w') || this.keys.has('arrowup')) mz -= 1;
            if (this.keys.has('s') || this.keys.has('arrowdown')) mz += 1;
            if (this.keys.has('a') || this.keys.has('arrowleft')) mx -= 1;
            if (this.keys.has('d') || this.keys.has('arrowright')) mx += 1;
            window.__omGame?.sendAction?.({ type: 'cover', dx: mx, dz: mz });
          }
        }
      } else if (this.phase === 'upgrade' && imeSwallowed && !e.repeat && (normKey === '1' || normKey === '2' || normKey === '3')) {
        const idx = Number(normKey) - 1;
        if (this.pendingBonusMode) this.selectBingoBonus?.(idx);
        else this.selectBaseUpgrade?.(idx);
      }
    }, true);

    window.addEventListener('keyup', e => {
      const normKey = normalizeKeyFromEvent(e);
      if (normKey) {
        this.keys.delete(normKey);
        if (normKey === 'g' && this.grenadeHolding && (e.key || '').toLowerCase() !== 'g') {
          const isLong = this.grenadeCharge >= 0.25;
          this.grenadeHolding = false;
          this.grenadeCharge = 0;
          this.throwGrenade?.(isLong);
        }
      }
      if (e.code === 'KeyW') this.keys.delete('w');
      if (e.code === 'KeyA') this.keys.delete('a');
      if (e.code === 'KeyS') this.keys.delete('s');
      if (e.code === 'KeyD') this.keys.delete('d');
    }, true);
  };

  // 8. 扩展自动化验证钩子（支持逐关步行穿门/撤离闸口/Boss 分阶段全通关实机验收）
  proto.exposeAgentHook = function exposeAgentHook() {
    origExposeAgentHook.call(this);
    const hook = window.__omGame;
    if (!hook) return;

    const baseSendAction = hook.sendAction;
    hook.sendAction = action => {
      const t = action?.type || action?.name;
      if (t === 'walkThroughGate') {
        const gIdx = Number(action.gateIndex ?? 0);
        const g = this.layout?.gates?.[gIdx];
        if (!g || !this.player) return { ok: false, error: 'no_gate', gateIndex: gIdx };
        if (this.phase !== 'playing') return { ok: false, error: 'not_playing', phase: this.phase };
        const pRadius = this.player.radius || 0.48;
        const safe = this._ensureStandablePosition(g.worldX, g.worldZ + 0.72, pRadius);
        this.player.x = safe.x;
        this.player.z = safe.z;
        this.player.vx = 0;
        this.player.vz = 0;
        this.activeRoomIndex = g.fromRoom;
        this.keys.clear();
        this.keys.add('w');
        let ticks = 0;
        const maxTicks = 240;
        while (ticks < maxTicks && this.phase === 'playing') {
          this.stepSimulation(1 / 60);
          ticks++;
          if (this.activeRoomIndex === g.toRoom && g.locked) break;
        }
        this.keys.delete('w');

        // 落锁后立即以真实引擎物理测试 A/D 左右自由移动，证明无卡门冻死
        const locked = Boolean(g.locked);
        const afterX0 = this.player.x;
        this.keys.add('a');
        for (let k = 0; k < 10 && this.phase === 'playing'; k++) this.stepSimulation(1 / 60);
        this.keys.delete('a');
        const movedLeft = Number((afterX0 - this.player.x).toFixed(2));
        this.keys.add('d');
        for (let k = 0; k < 10 && this.phase === 'playing'; k++) this.stepSimulation(1 / 60);
        this.keys.delete('d');
        const movedRight = Number((this.player.x - (afterX0 - movedLeft)).toFixed(2));

        this.camTarget.x = this.player.x;
        this.camTarget.z = this.player.z;
        for (let k = 0; k < 4; k++) this.updateCamera(0.05);
        this.syncVisuals?.(0.016);
        this.updateHUD?.();
        return {
          ok: this.activeRoomIndex === g.toRoom && locked && movedLeft > 0.15 && movedRight > 0.15,
          zone: this.zoneIndex + 1,
          gateIndex: gIdx,
          locked,
          ticks,
          activeRoomIndex: this.activeRoomIndex,
          movedLeft,
          movedRight,
          x: Number(this.player.x.toFixed(2)),
          z: Number(this.player.z.toFixed(2)),
        };
      }
      if (t === 'walkIntoExit') {
        const ep = this.layout?.exitPortal;
        if (!ep || !this.player) return { ok: false, error: 'no_exit' };
        if (!ep.active) return { ok: false, error: 'exit_not_active', zone: this.zoneIndex + 1 };
        const safe = this._ensureStandablePosition(ep.worldX, ep.worldZ + 2.9, this.player.radius || 0.48);
        this.player.x = safe.x;
        this.player.z = safe.z;
        this.keys.clear();
        this.keys.add('w');
        let ticks = 0;
        while (ticks < 180 && !this.zoneTransitioning && this.phase === 'playing') {
          this.stepSimulation(1 / 60);
          ticks++;
        }
        this.keys.delete('w');
        return {
          ok: Boolean(this.zoneTransitioning),
          ticks,
          zone: this.zoneIndex + 1,
          zoneTransitioning: Boolean(this.zoneTransitioning),
        };
      }
      if (t === 'completeRescueEvent') {
        const rb = (this.rescueBeacons || []).find(b => !b.completed);
        if (!rb || !this.player) return { ok: false, error: 'no_rescue_beacon' };
        const safe = this._ensureStandablePosition(rb.worldX, rb.worldZ + 1.35, this.player.radius || 0.48);
        this.player.x = safe.x;
        this.player.z = safe.z;
        this.enterRoom(rb.roomIndex);
        this.tryInteractF();
        let killed = 0;
        let ticks = 0;
        const maxTicks = 1020; // 17 秒真实模拟步进，完整走完两波空降伞兵与 15s 坚守
        while (ticks < maxTicks && !rb.completed && this.phase === 'playing') {
          this.player.hp = Math.max(this.player.hp, this.player.maxHp * 0.85);
          this.stepSimulation(1 / 60);
          ticks++;
          if (ticks % 25 === 0) {
            for (const en of (this.enemies || []).filter(e => e.alive && e.roomIndex === rb.roomIndex)) {
              this.killEnemy(en);
              killed++;
            }
          }
        }
        // 清理救援房残余敌兵，再推 1 帧让 pendingUpgradeOffers 弹出升级弹窗
        for (const en of (this.enemies || []).filter(e => e.alive && e.roomIndex === rb.roomIndex)) {
          this.killEnemy(en);
          killed++;
        }
        if (this.phase === 'playing') this.stepSimulation(1 / 60);
        this.syncVisuals?.(0.016);
        this.updateHUD?.();
        return {
          ok: Boolean(rb.completed),
          completed: Boolean(rb.completed),
          wave1Sent: Boolean(rb.wave1Sent),
          wave2Sent: Boolean(rb.wave2Sent),
          killed,
          chips: this.player.chips || 0,
          phase: this.phase,
        };
      }
      if (t === 'advanceSimSec') {
        const sec = Math.min(8, Math.max(0.05, Number(action.sec) || 0.5));
        const total = Math.ceil(sec * 60);
        let ran = 0;
        for (let i = 0; i < total; i++) {
          if (action.stopOnEnd && (this.phase === 'victory' || this.phase === 'gameover')) break;
          if (action.invuln && this.player) this.player.hp = Math.max(this.player.hp, this.player.maxHp * 0.85);
          this.stepSimulation(1 / 60);
          ran++;
        }
        this.syncVisuals?.(0.016);
        this.updateCamera?.(0.05);
        this.updateHUD?.();
        return {
          ok: true,
          ranTicks: ran,
          phase: this.phase,
          result: this.result,
          zone: this.zoneIndex + 1,
          bossZoneActive: Boolean(this.bossZoneActive),
          bossZoneRadius: this.bossZoneRadius ? Number(this.bossZoneRadius.toFixed(2)) : null,
          pendingVictoryTimer: Number((this.pendingVictoryTimer || 0).toFixed(2)),
        };
      }
      if (t === 'fireMidFlightShowcase') {
        if (!this.player || this.phase !== 'playing') return { ok: false, error: 'not_playing' };
        if (action.weaponId) {
          this.player.slots[0] = { id: action.weaponId, mag: 30, reserve: 120 };
          this.player.activeSlot = 0;
          this.syncWeaponVisual?.();
        }
        this.player.fireCooldown = 0;
        this.player.yaw = Math.PI; // 朝北开火，确保子弹飞过开阔视野
        this.tryFirePlayer();
        // 推进 4 帧(0.067s)让子弹正处于半空飞行状态，同时检验声波大圈未渲染
        for (let k = 0; k < 4; k++) this.stepSimulation(1 / 60);
        this.syncVisuals?.(0.016);
        this.updateCamera?.(0.05);
        return {
          ok: true,
          weapon: this.currentSlotObj()?.id || null,
          activeProjectiles: this.projectiles?.length || 0,
          visibleNoiseRipples: this._noiseRipples?.length || 0,
          lastNoiseEvent: this._lastNoiseEvent || null,
        };
      }
      if (t === 'detonateNearestBarrel') {
        const b = (this.barrels || []).find(x => x.alive && x.roomIndex === this.activeRoomIndex);
        if (!b) return { ok: false, error: 'no_barrel' };
        this.explodeBarrel(b);
        return { ok: true, remainingBarrels: (this.barrels || []).filter(x => x.alive && x.roomIndex === this.activeRoomIndex).length };
      }
      if (t === 'positionBeforeGate0' || t === 'positionBeforeGate') {
        const gIdx = Number(action.gateIndex ?? 0);
        const g = this.layout?.gates?.[gIdx];
        if (!g || !this.player) return { ok: false, error: 'no_gate' };
        const safe = this._ensureStandablePosition(g.worldX, g.worldZ + 0.65, this.player.radius || 0.48);
        this.player.x = safe.x;
        this.player.z = safe.z;
        this.activeRoomIndex = g.fromRoom;
        this.camTarget.x = safe.x;
        this.camTarget.z = safe.z;
        return { ok: true, gateIndex: gIdx, x: Number(safe.x.toFixed(2)), z: Number(safe.z.toFixed(2)), gateZ: Number(g.worldZ.toFixed(2)) };
      }
      if (t === 'positionBeforeExit') {
        const ep = this.layout?.exitPortal;
        if (!ep || !this.player) return { ok: false, error: 'no_exit' };
        const safe = this._ensureStandablePosition(ep.worldX, ep.worldZ + 3.0, this.player.radius || 0.48);
        this.player.x = safe.x;
        this.player.z = safe.z;
        this.camTarget.x = safe.x;
        this.camTarget.z = safe.z;
        return { ok: true, active: Boolean(ep.active), x: Number(safe.x.toFixed(2)), z: Number(safe.z.toFixed(2)) };
      }
      if (t === 'pickUpgradeIfOpen') {
        if (this.phase !== 'upgrade') return { ok: true, skipped: true, phase: this.phase };
        const idx = Number(action.index) || 0;
        if (this.pendingBonusMode) this.selectBingoBonus(idx);
        else this.selectBaseUpgrade(idx);
        if (this.phase === 'upgrade' && this.pendingBonusMode) {
          this.selectBingoBonus(0);
        }
        return { ok: true, phase: this.phase, bingoLines: this.completedLines.size, ownedCount: this.ownedUpgrades.size };
      }
      if (t === 'damageBossToPhase2') {
        const boss = (this.enemies || []).find(e => e.alive && e.cfg?.isBoss);
        if (!boss) return { ok: false, error: 'no_boss' };
        const dmg = Math.max(1, boss.armor + Math.ceil(boss.hp - boss.maxHp * 0.45));
        this.damageEnemy(boss, dmg, true, false, 0, -1, true);
        return { ok: true, bossHp: Math.ceil(boss.hp), bossPhase: boss.bossPhase, bossZoneActive: Boolean(this.bossZoneActive) };
      }
      if (t === 'buyNearestMarketStall') {
        const st = (this.marketStalls || []).find(s => !s.purchased && (s.costChips <= (this.player.chips || 0) || s.costHp > 0));
        if (!st) return { ok: false, error: 'no_stall' };
        this.player.x = st.worldX;
        this.player.z = st.worldZ + 1.3;
        this.tryInteractF();
        return { ok: true, purchased: Boolean(st.purchased), kind: st.kind, chips: this.player.chips, phase: this.phase };
      }
      if (t === 'teleportToCorner') {
        if (!this.layout) return { ok: false, error: 'no_layout' };
        const rIdx = action.roomIndex != null
          ? clamp(Number(action.roomIndex), 0, this.layout.rooms.length - 1)
          : this.activeRoomIndex;
        const r = this.layout.rooms[rIdx];
        if (!r) return { ok: false, error: 'no_room' };
        const corner = action.corner || 'bl';
        const tx = (corner === 'bl' || corner === 'tl') ? (r.x0 + 1) : (r.x0 + r.w - 2);
        const ty = (corner === 'bl' || corner === 'br') ? (r.y0 + r.h - 2) : (r.y0 + 1);
        const wx = this.layout.toWorldX(tx);
        const wz = this.layout.toWorldZ(ty);
        if (rIdx !== this.activeRoomIndex) {
          this.player.x = r.worldCx;
          this.player.z = this.layout.toWorldZ(r.y0 + r.h - 2);
          this.enterRoom(rIdx);
        }
        const safe = this._ensureStandablePosition(wx, wz, this.player.radius || 0.48);
        this.player.x = safe.x;
        this.player.z = safe.z;
        this.camTarget.x = safe.x;
        this.camTarget.z = safe.z;
        for (let i = 0; i < 6; i++) this.updateCamera(0.05);
        return {
          ok: true,
          roomIndex: rIdx,
          corner,
          x: Number(safe.x.toFixed(2)),
          z: Number(safe.z.toFixed(2)),
          tallOccludersCount: this.tallOccluders?.length || 0,
          tallOccludersFaded: (this.tallOccluders || []).filter(o => o.opacity < 0.7).length,
        };
      }
      if (t === 'teleportInFrontOfTallCover' || t === 'teleportBesideTallCover' || t === 'teleportBehindTallCover') {
        const covers = (this.tallOccluders || []).filter(o => o.kind === 'cover' && o.topY >= 2.2);
        const pool = covers.length ? covers : (this.tallOccluders || []).filter(o => o.kind === 'cover' || o.kind === 'wall' || o.kind === 'lamp');
        if (!pool.length) return { ok: false, error: 'no_occluder' };
        let occ = pool[0];
        let bestD = Infinity;
        for (const o of pool) {
          const d = Math.hypot(o.cx - this.player.x, o.cz - this.player.z);
          if (d < bestD) { bestD = d; occ = o; }
        }
        const targetX = t === 'teleportBesideTallCover' ? (occ.minX - 0.56) : occ.cx;
        const targetZ = t === 'teleportInFrontOfTallCover'
          ? (occ.maxZ + 0.56)
          : t === 'teleportBesideTallCover'
            ? occ.cz
            : (occ.minZ - 0.62);
        const safe = this._ensureStandablePosition(targetX, targetZ, this.player.radius || 0.48);
        this.player.x = safe.x;
        this.player.z = safe.z;
        if (this.mouseWorld) { this.mouseWorld.x = safe.x; this.mouseWorld.z = safe.z; }
        this.camTarget.x = safe.x;
        this.camTarget.z = safe.z;
        for (let i = 0; i < 12; i++) this.updateCamera(0.05);
        this.syncVisuals?.(0.016);
        return {
          ok: true,
          mode: t,
          kind: occ.kind,
          occluderOpacity: Number(occ.opacity.toFixed(2)),
          footprintVisible: Boolean(occ.footprint?.group?.visible),
          tallOccludersFaded: (this.tallOccluders || []).filter(o => o.opacity < 0.7).length,
        };
      }
      return baseSendAction(action);
    };

    const baseRunSelfTests = hook.runSelfTests;
    if (baseRunSelfTests) {
      hook.runSelfTests = () => {
        const res = baseRunSelfTests();

        const kinds = new Set((this.tallOccluders || []).map(o => o.kind));
        const universalOccludersOk =
          (this.tallOccluders?.length || 0) >= 6 &&
          kinds.has('cover') &&
          kinds.has('lamp');

        let occlusionFadeWorks = false;
        const sampleOcc = (this.tallOccluders || []).find(o => o.kind === 'cover' && o.topY >= 2.2)
          || (this.tallOccluders || []).find(o => o.kind === 'cover' || o.kind === 'wall');
        if (sampleOcc && this.player && this.camera) {
          const savedPx = this.player.x;
          const savedPz = this.player.z;
          const savedPhase = this.phase;
          const savedTx = this.camTarget.x;
          const savedTz = this.camTarget.z;
          const savedMx = this.mouseWorld?.x;
          const savedMz = this.mouseWorld?.z;
          const savedOps = this.tallOccluders.map(o => o.opacity);

          // 1. 绕到高掩体北侧（真正被镜头遮挡）：柔和虚化至 0.54~0.70 保留清晰实体感（不再透明到消失）
          this.phase = 'playing';
          this.player.x = sampleOcc.cx;
          this.player.z = sampleOcc.minZ - 0.75;
          if (this.mouseWorld) { this.mouseWorld.x = this.player.x; this.mouseWorld.z = this.player.z; }
          this.camTarget.x = this.player.x;
          this.camTarget.z = this.player.z;
          for (let i = 0; i < 12; i++) this.updateCamera(0.05);
          const behindOpacity = sampleOcc.opacity;
          const behindOk = sampleOcc.kind === 'cover'
            ? (behindOpacity >= 0.54 && behindOpacity <= 0.70)
            : (behindOpacity <= 0.44);

          // 2. 贴靠高掩体南侧正面（未遮挡镜头）：必须保持实心（>= 0.92），不误虚化
          this.player.x = sampleOcc.cx;
          this.player.z = sampleOcc.maxZ + 0.65;
          if (this.mouseWorld) { this.mouseWorld.x = this.player.x; this.mouseWorld.z = this.player.z; }
          this.camTarget.x = this.player.x;
          this.camTarget.z = this.player.z;
          for (let i = 0; i < 16; i++) this.updateCamera(0.05);
          const frontSolidOk = sampleOcc.kind !== 'cover' || sampleOcc.opacity >= 0.92;

          // 3. 贴靠高掩体西侧（侧面靠墙未遮挡镜头）：也必须保持实心（>= 0.92），不误虚化
          this.player.x = sampleOcc.minX - 0.56;
          this.player.z = sampleOcc.cz;
          if (this.mouseWorld) { this.mouseWorld.x = this.player.x; this.mouseWorld.z = this.player.z; }
          this.camTarget.x = this.player.x;
          this.camTarget.z = this.player.z;
          for (let i = 0; i < 16; i++) this.updateCamera(0.05);
          const flankSolidOk = sampleOcc.kind !== 'cover' || sampleOcc.opacity >= 0.92;

          occlusionFadeWorks = behindOk && frontSolidOk && flankSolidOk;

          this.player.x = savedPx;
          this.player.z = savedPz;
          this.phase = savedPhase;
          this.camTarget.x = savedTx;
          this.camTarget.z = savedTz;
          if (this.mouseWorld && savedMx != null && savedMz != null) {
            this.mouseWorld.x = savedMx;
            this.mouseWorld.z = savedMz;
          }
          this.tallOccluders.forEach((o, idx) => {
            o.opacity = savedOps[idx];
            syncOccluderMaterials(o, false);
          });
          this.updateCamera(0.016);
        }

        const imeMappingOk =
          normalizeKeyFromEvent({ key: 'Process', code: 'KeyW' }) === 'w' &&
          normalizeKeyFromEvent({ key: 'Process', code: 'KeyA' }) === 'a' &&
          normalizeKeyFromEvent({ key: 'Process', code: 'KeyS' }) === 's' &&
          normalizeKeyFromEvent({ key: 'Process', code: 'KeyD' }) === 'd';

        // 无状态污染的跨门防卡死回归校验（兼容任意战区、任意已清房或通关结算阶段）
        let gateWalkthroughFreeMove = true;
        const r1 = this.layout?.rooms?.[1];
        if (r1?.gateIn && this.player) {
          const pRadius = this.player.radius || 0.48;
          const savedPx = this.player.x;
          const savedPz = this.player.z;
          const savedActive = this.activeRoomIndex;
          const savedState = r1.state;
          const savedExp = r1.explored;
          const savedInLock = r1.gateIn.locked;
          const savedOutLock = r1.gateOut ? r1.gateOut.locked : false;

          r1.state = 'UNVISITED';
          r1.gateIn.locked = false;
          if (r1.gateOut) r1.gateOut.locked = false;

          // 1) 未完全越过闸门格 (-1.15m) 调用 enterRoom 绝不提前落锁
          this.player.x = r1.gateIn.worldX;
          this.player.z = r1.gateIn.worldZ - 1.15;
          this.enterRoom(1);
          const notPrematureLock = !r1.gateIn.locked && r1.state === 'UNVISITED';

          // 2) 越过闸门并落锁后，验证保底清出位置 100% 脱离闸门格，且 W/A/D 单帧均可自由移动
          const safeDist = getGateClearanceDist(pRadius, 0.24);
          r1.gateIn.locked = true;
          const testX = r1.gateIn.worldX;
          const testZ = r1.gateIn.worldZ - safeDist;
          const clearAfterLock = this._isCircleClear(testX, testZ, pRadius);
          const stepW = this.resolveCircleMove(testX, testZ, 0, -0.09, pRadius);
          const stepA = this.resolveCircleMove(testX, testZ, -0.09, 0, pRadius);
          const stepD = this.resolveCircleMove(testX, testZ, 0.09, 0, pRadius);
          const canMoveFreely =
            (testZ - stepW.z) > 0.05 &&
            (testX - stepA.x) > 0.05 &&
            (stepD.x - testX) > 0.05;

          gateWalkthroughFreeMove = Boolean(notPrematureLock && clearAfterLock && canMoveFreely);

          r1.state = savedState;
          r1.explored = savedExp;
          r1.gateIn.locked = savedInLock;
          if (r1.gateOut) r1.gateOut.locked = savedOutLock;
          this.syncGateVisuals?.();
          this.activeRoomIndex = savedActive;
          this.player.x = savedPx;
          this.player.z = savedPz;
        }

        const allGatesWatertight = verifyAllGatesWatertight(this.seed || 48291);

        // 回归校验：胜利慢动作期间玩家免疫残余伤害（防止 Boss 死后反被残余迫击炮击杀）
        const savedPv = this.pendingVictoryTimer;
        const savedHp = this.player?.hp ?? 100;
        const savedArmor = this.player?.armor ?? 0;
        const savedPhaseV = this.phase;
        let victoryInvulnOk = false;
        if (this.player) {
          this.phase = 'playing';
          this.pendingVictoryTimer = 0.5;
          this.damagePlayer(45, '回归测试', '残余炮弹');
          victoryInvulnOk = this.player.hp === savedHp && this.player.armor === savedArmor;
          this.pendingVictoryTimer = savedPv;
          this.phase = savedPhaseV;
        }

        // 回归校验：hideLiveOverlays 同步隐藏救援倒计时条
        const rBar = document.getElementById('rescue-bar');
        let rescueBarCleanupOk = true;
        if (rBar) {
          const wasHidden = rBar.classList.contains('hidden');
          rBar.classList.remove('hidden');
          this.hideLiveOverlays();
          rescueBarCleanupOk = rBar.classList.contains('hidden');
          if (!wasHidden) rBar.classList.remove('hidden');
        }

        // 回归校验：子弹尾迹写实收紧（防止过长过大火星尾坠退化）
        const sampleWeapons = [
          { weaponId: 'BasicPistol', modelType: 'pistol', isTracer: false },
          { weaponId: 'AK74M', modelType: 'rifle', isTracer: false },
          { weaponId: 'AK74M', modelType: 'rifle', isTracer: true },
          { weaponId: 'MP7', modelType: 'smg', isTracer: true },
          { weaponId: 'M870', modelType: 'shotgun', isTracer: false },
          { weaponId: 'M24', modelType: 'sniper', isTracer: false },
        ];
        const compactBulletTrailsOk = sampleWeapons.every(spec => {
          const m = buildPlayerProjectileMesh(spec);
          const maxLen = m?.userData?.maxTrailLen ?? 0;
          const baseR = m?.userData?.liveTrailBaseR ?? 0;
          return maxLen > 0 && maxLen <= 1.25 && baseR <= 0.05;
        });

        // 回归校验：开枪声波大圈默认隐藏但听觉传播机制仍正常运行
        const prevShowRipples = this._showNoiseRipples;
        const prevRipplesLen = this._noiseRipples?.length || 0;
        const prevNoiseEvt = this._lastNoiseEvent;
        this._showNoiseRipples = false;
        this._lastNoiseEvent = null;
        this._noiseSourceWeaponId = 'AK74M';
        this.alertEnemiesByNoise?.(this.player?.x || 0, this.player?.z || 0, 18);
        this._noiseSourceWeaponId = null;
        const noiseHiddenHearingActive =
          Boolean(this._lastNoiseEvent && this._lastNoiseEvent.radius >= 12) &&
          (this._noiseRipples?.length || 0) === prevRipplesLen;
        this._showNoiseRipples = prevShowRipples;
        this._lastNoiseEvent = prevNoiseEvt;

        return {
          ...res,
          universal_25d_occluders_registered: universalOccludersOk,
          occlusion_fade_clears_sightline: occlusionFadeWorks,
          ime_physical_code_mapping: imeMappingOk,
          gate_walkthrough_zero_freeze: gateWalkthroughFreeMove,
          all_gates_watertight_sealed: allGatesWatertight,
          boss_victory_slowmo_invuln: victoryInvulnOk,
          rescue_bar_hidden_on_overlay_hide: rescueBarCleanupOk,
          realistic_compact_bullet_trails: compactBulletTrailsOk,
          noise_ripple_hidden_but_hearing_active: noiseHiddenHearingActive,
        };
      };
    }
  };
}
