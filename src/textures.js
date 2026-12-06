// 混合 PBR 纹理与精细战损/环境叙事贴花库（柔和有机焦痕、柔光灯晕、排水铁栅、斑驳安全标线）
import * as THREE from '../vendor/three.module.min.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function hash2d(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function makeFallbackConcrete(baseHex = '#9ba2aa') {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1800; i++) {
    const x = Math.floor(hash2d(i, 3) * 256);
    const y = Math.floor(hash2d(i, 7) * 256);
    ctx.fillStyle = hash2d(i, 11) > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createHarborTextures(assetBank = null) {
  const t = assetBank?.textures || {};
  const b = assetBank?.bumps || {};

  // 1. 三大战区独立无缝地坪贴图
  const yardFloorTex = t.yard_asphalt || makeFallbackConcrete('#8b939b');
  const yardFloorBump = b.yard_asphalt || null;
  const fuelFloorTex = t.fuel_pier || makeFallbackConcrete('#7c8085');
  const fuelFloorBump = b.fuel_pier || null;
  const warehouseFloorTex = t.warehouse_floor || makeFallbackConcrete('#969ca2');
  const warehouseFloorBump = b.warehouse_floor || null;

  // 2. 工业建筑与掩体贴图
  const containerTex = t.container_steel || makeFallbackConcrete('#d8d6d0');
  containerTex.wrapS = containerTex.wrapT = THREE.ClampToEdgeWrapping;
  const containerBump = b.container_steel || null;

  const woodCrateTex = t.wood_crate || makeFallbackConcrete('#9b8262');
  woodCrateTex.wrapS = woodCrateTex.wrapT = THREE.ClampToEdgeWrapping;
  const woodCrateBump = b.wood_crate || null;

  const wallTex = t.seawall || makeFallbackConcrete('#868f98');
  const wallBump = b.seawall || null;

  const industrialPlateTex = t.industrial_plate || makeFallbackConcrete('#b8bec4');
  const industrialPlateBump = b.industrial_plate || null;

  // 3. 码头灯柱柔光地面光斑与羽化体积光锥（彻底告别尖锐 2D 三角形硬边）
  const [lampC, lctx] = makeCanvas(256, 256);
  const lg = lctx.createRadialGradient(128, 128, 6, 128, 128, 124);
  lg.addColorStop(0.0, 'rgba(255, 212, 134, 0.30)');
  lg.addColorStop(0.32, 'rgba(255, 176, 86, 0.12)');
  lg.addColorStop(0.65, 'rgba(255, 146, 52, 0.03)');
  lg.addColorStop(1.0, 'rgba(255, 130, 36, 0)');
  lctx.fillStyle = lg;
  lctx.fillRect(0, 0, 256, 256);
  const lampPoolTex = new THREE.CanvasTexture(lampC);
  lampPoolTex.colorSpace = THREE.SRGBColorSpace;

  const [coneC, coctx] = makeCanvas(128, 256);
  // 水平+垂直双向柔和羽化，杜绝斜俯视角下的生硬三角形轮廓
  const cg = coctx.createRadialGradient(64, 18, 6, 64, 140, 128);
  cg.addColorStop(0.0, 'rgba(255, 220, 148, 0.24)');
  cg.addColorStop(0.35, 'rgba(255, 192, 108, 0.09)');
  cg.addColorStop(0.75, 'rgba(255, 160, 70, 0.02)');
  cg.addColorStop(1.0, 'rgba(255, 140, 40, 0)');
  coctx.fillStyle = cg;
  coctx.fillRect(0, 0, 128, 256);
  const lampConeTex = new THREE.CanvasTexture(coneC);
  lampConeTex.colorSpace = THREE.SRGBColorSpace;

  // 4. 有机雨后潮湿薄水膜
  const [pudC, pctx] = makeCanvas(256, 256);
  pctx.clearRect(0, 0, 256, 256);
  const blobs = [[128, 128, 108], [94, 114, 72], [164, 138, 68], [138, 90, 58], [116, 166, 62]];
  for (const [bx, by, br] of blobs) {
    const pg = pctx.createRadialGradient(bx, by, br * 0.06, bx, by, br);
    pg.addColorStop(0.0, 'rgba(255, 255, 255, 0.58)');
    pg.addColorStop(0.45, 'rgba(255, 255, 255, 0.20)');
    pg.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
    pctx.fillStyle = pg;
    pctx.beginPath(); pctx.arc(bx, by, br, 0, Math.PI * 2); pctx.fill();
  }
  const puddleTex = new THREE.CanvasTexture(pudC);

  // 5. 写实多层炭黑爆炸焦坑（柔和羽化熏斑 + 微碎石，彻底告别海胆状尖刺黑星）
  const [scorchC, scx] = makeCanvas(256, 256);
  scx.clearRect(0, 0, 256, 256);
  for (let k = 0; k < 7; k++) {
    const ox = 128 + (hash2d(k, 2) - 0.5) * 44;
    const oy = 128 + (hash2d(k, 5) - 0.5) * 44;
    const rad = 52 + hash2d(k, 8) * 54;
    const g = scx.createRadialGradient(ox, oy, 4, ox, oy, rad);
    g.addColorStop(0.0, 'rgba(12, 11, 10, 0.52)');
    g.addColorStop(0.5, 'rgba(20, 17, 14, 0.34)');
    g.addColorStop(1.0, 'rgba(22, 18, 15, 0)');
    scx.fillStyle = g;
    scx.beginPath(); scx.arc(ox, oy, rad, 0, Math.PI * 2); scx.fill();
  }
  // 中心微焦炭核 + 零星微碎石粒
  const coreG = scx.createRadialGradient(128, 128, 2, 128, 128, 56);
  coreG.addColorStop(0.0, 'rgba(8, 8, 9, 0.72)');
  coreG.addColorStop(0.6, 'rgba(16, 14, 12, 0.36)');
  coreG.addColorStop(1.0, 'rgba(16, 14, 12, 0)');
  scx.fillStyle = coreG;
  scx.beginPath(); scx.arc(128, 128, 56, 0, Math.PI * 2); scx.fill();
  for (let i = 0; i < 45; i++) {
    const a = hash2d(i, 13) * Math.PI * 2;
    const d = 14 + hash2d(i, 19) * 86;
    const sx = 128 + Math.cos(a) * d;
    const sy = 128 + Math.sin(a) * d;
    scx.fillStyle = hash2d(i, 23) > 0.5 ? 'rgba(56, 52, 48, 0.48)' : 'rgba(10, 10, 11, 0.55)';
    scx.fillRect(sx, sy, 2 + hash2d(i, 29) * 4, 2 + hash2d(i, 31) * 3);
  }
  const scorchTex = new THREE.CanvasTexture(scorchC);
  scorchTex.colorSpace = THREE.SRGBColorSpace;

  // 6. 焦黑燃烧油污底图（配合 3D 升腾火焰舌使用，彻底告别橙色发光圆盘）
  const [fireC, fctx] = makeCanvas(256, 256);
  fctx.clearRect(0, 0, 256, 256);
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + hash2d(k, 4) * 0.4;
    const d = k === 0 ? 0 : 28 + hash2d(k, 7) * 42;
    const bx = 128 + Math.cos(a) * d;
    const by = 128 + Math.sin(a) * d;
    const rad = k === 0 ? 78 : 34 + hash2d(k, 11) * 34;
    const bg = fctx.createRadialGradient(bx, by, 4, bx, by, rad);
    bg.addColorStop(0.0, 'rgba(255, 196, 82, 0.78)');
    bg.addColorStop(0.35, 'rgba(220, 74, 18, 0.68)');
    bg.addColorStop(0.70, 'rgba(42, 16, 10, 0.54)');
    bg.addColorStop(1.0, 'rgba(18, 12, 10, 0)');
    fctx.fillStyle = bg;
    fctx.beginPath(); fctx.arc(bx, by, rad, 0, Math.PI * 2); fctx.fill();
  }
  const firePoolTex = new THREE.CanvasTexture(fireC);
  firePoolTex.colorSpace = THREE.SRGBColorSpace;

  // 7. 柔和 3D 火焰舌贴图（供火场上方实时摇曳火焰片使用）
  const [flameC, flx] = makeCanvas(128, 256);
  flx.clearRect(0, 0, 128, 256);
  const flg = flx.createRadialGradient(64, 196, 6, 64, 150, 96);
  flg.addColorStop(0.0, 'rgba(255, 245, 186, 0.95)');
  flg.addColorStop(0.32, 'rgba(255, 148, 34, 0.85)');
  flg.addColorStop(0.68, 'rgba(204, 46, 12, 0.42)');
  flg.addColorStop(1.0, 'rgba(80, 14, 6, 0)');
  flx.fillStyle = flg;
  flx.beginPath();
  flx.moveTo(64, 12);
  flx.bezierCurveTo(106, 92, 118, 188, 64, 248);
  flx.bezierCurveTo(10, 188, 22, 92, 64, 12);
  flx.fill();
  const flameBladeTex = new THREE.CanvasTexture(flameC);
  flameBladeTex.colorSpace = THREE.SRGBColorSpace;

  // 8. 港口泊位喷漆标线 + 金属排水篦子 + 磨损安全斑马线贴花
  function makeStencilTex(topText, subText, accent = '#e0a238') {
    const [c, ctx] = makeCanvas(512, 256);
    ctx.clearRect(0, 0, 512, 256);
    ctx.strokeStyle = 'rgba(232, 236, 240, 0.28)';
    ctx.lineWidth = 5;
    ctx.strokeRect(18, 18, 476, 220);
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.36;
    ctx.fillRect(28, 28, 456, 15);
    ctx.fillRect(28, 213, 456, 15);
    ctx.globalAlpha = 0.42;
    ctx.fillStyle = '#e8edf2';
    ctx.font = 'bold 58px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(topText, 256, 124);
    ctx.font = 'bold 25px monospace';
    ctx.fillStyle = accent;
    ctx.fillText(subText, 256, 174);
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 720; i++) {
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      ctx.fillRect(hash2d(i, 13) * 512, hash2d(i, 29) * 256, 4 + hash2d(i, 41) * 16, 2 + hash2d(i, 43) * 4);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  const stencils = [
    makeStencilTex('BERTH 01', 'CONTAINER YARD · 40T', '#e0a238'),
    makeStencilTex('PIER 02', 'FUEL TERMINAL', '#e05a38'),
    makeStencilTex('BAY 03', 'CUSTOMS CARGO', '#74b8d8'),
    makeStencilTex('DOCK 04', 'HEAVY DRYDOCK', '#d94848'),
  ];

  // 金属排水篦子贴花
  const [grC, gctx] = makeCanvas(128, 128);
  gctx.fillStyle = '#1b2026';
  gctx.fillRect(6, 6, 116, 116);
  gctx.strokeStyle = '#56606b';
  gctx.lineWidth = 5;
  gctx.strokeRect(8, 8, 112, 112);
  gctx.fillStyle = '#39424d';
  for (let y = 18; y < 110; y += 14) gctx.fillRect(14, y, 100, 6);
  const grateTex = new THREE.CanvasTexture(grC);
  grateTex.colorSpace = THREE.SRGBColorSpace;

  // 9. 柔边中性暗影椭圆蒙版
  const [shC, sctx] = makeCanvas(128, 128);
  sctx.clearRect(0, 0, 128, 128);
  const sg = sctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  sg.addColorStop(0.0, 'rgba(6, 9, 12, 0.56)');
  sg.addColorStop(0.55, 'rgba(6, 9, 12, 0.28)');
  sg.addColorStop(1.0, 'rgba(6, 9, 12, 0.0)');
  sctx.fillStyle = sg;
  sctx.fillRect(0, 0, 128, 128);
  const shadowSoftTex = new THREE.CanvasTexture(shC);

  // 10. 细微海风微尘贴图
  const [moteC, mctx] = makeCanvas(64, 64);
  const mg = mctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  mg.addColorStop(0.0, 'rgba(255, 224, 168, 0.85)');
  mg.addColorStop(0.45, 'rgba(255, 198, 124, 0.28)');
  mg.addColorStop(1.0, 'rgba(255, 180, 100, 0)');
  mctx.fillStyle = mg;
  mctx.fillRect(0, 0, 64, 64);
  const moteTex = new THREE.CanvasTexture(moteC);
  moteTex.colorSpace = THREE.SRGBColorSpace;

  // 11. 红色虚线爆炸落点预警圈
  const [ringC, rctx] = makeCanvas(256, 256);
  rctx.clearRect(0, 0, 256, 256);
  const grad = rctx.createRadialGradient(128, 128, 12, 128, 128, 118);
  grad.addColorStop(0, 'rgba(235, 42, 42, 0.20)');
  grad.addColorStop(0.78, 'rgba(235, 42, 42, 0.12)');
  grad.addColorStop(1, 'rgba(235, 42, 42, 0.02)');
  rctx.fillStyle = grad;
  rctx.beginPath(); rctx.arc(128, 128, 118, 0, Math.PI * 2); rctx.fill();
  rctx.strokeStyle = '#ff3b3b';
  rctx.lineWidth = 10;
  rctx.setLineDash([22, 15]);
  rctx.beginPath(); rctx.arc(128, 128, 114, 0, Math.PI * 2); rctx.stroke();
  const warningRingTex = new THREE.CanvasTexture(ringC);
  warningRingTex.colorSpace = THREE.SRGBColorSpace;

  // 12. 敌人警觉 "!" 贴图
  const [alC, alx] = makeCanvas(128, 128);
  alx.clearRect(0, 0, 128, 128);
  alx.fillStyle = '#0d131a';
  alx.beginPath(); alx.arc(64, 64, 48, 0, Math.PI * 2); alx.fill();
  alx.strokeStyle = '#fbbf24';
  alx.lineWidth = 7;
  alx.stroke();
  alx.fillStyle = '#fbbf24';
  alx.font = 'bold 74px sans-serif';
  alx.textAlign = 'center';
  alx.textBaseline = 'middle';
  alx.fillText('!', 64, 68);
  const alertTex = new THREE.CanvasTexture(alC);
  alertTex.colorSpace = THREE.SRGBColorSpace;

  // 13. 体积火球羽化云团贴图（油桶/榴弹/手雷多层立体爆燃，彻底替代纯色扁球）
  const [fbC, fbx] = makeCanvas(192, 192);
  fbx.clearRect(0, 0, 192, 192);
  const fbLobes = [
    [96, 96, 86, 'rgba(255,248,210,0.96)', 'rgba(255,154,36,0.78)', 'rgba(210,48,18,0.28)'],
    [76, 84, 54, 'rgba(255,235,165,0.72)', 'rgba(255,118,28,0.48)', 'rgba(160,32,12,0)'],
    [118, 108, 52, 'rgba(255,220,130,0.68)', 'rgba(245,96,24,0.44)', 'rgba(150,24,10,0)'],
  ];
  for (const [cx, cy, r, c0, c1, c2] of fbLobes) {
    const fg = fbx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
    fg.addColorStop(0.0, c0);
    fg.addColorStop(0.42, c1);
    fg.addColorStop(0.76, c2);
    fg.addColorStop(1.0, 'rgba(120,20,8,0)');
    fbx.fillStyle = fg;
    fbx.beginPath(); fbx.arc(cx, cy, r, 0, Math.PI * 2); fbx.fill();
  }
  const fireballTex = new THREE.CanvasTexture(fbC);
  fireballTex.colorSpace = THREE.SRGBColorSpace;

  // 14. 柔和翻滚烟幕云团贴图（用于爆炸黑烟与战术烟雾弹浓烟区）
  const [smC, smx] = makeCanvas(192, 192);
  smx.clearRect(0, 0, 192, 192);
  const smLobes = [
    [96, 96, 78, 0.72],
    [70, 82, 56, 0.56],
    [122, 86, 54, 0.54],
    [82, 118, 52, 0.48],
    [114, 116, 48, 0.48],
  ];
  for (const [cx, cy, r, a] of smLobes) {
    const sg = smx.createRadialGradient(cx, cy, r * 0.12, cx, cy, r);
    sg.addColorStop(0.0, `rgba(235, 242, 248, ${a})`);
    sg.addColorStop(0.55, `rgba(196, 208, 220, ${a * 0.58})`);
    sg.addColorStop(1.0, 'rgba(150, 165, 180, 0)');
    smx.fillStyle = sg;
    smx.beginPath(); smx.arc(cx, cy, r, 0, Math.PI * 2); smx.fill();
  }
  const smokePuffTex = new THREE.CanvasTexture(smC);
  smokePuffTex.colorSpace = THREE.SRGBColorSpace;

  // 15. 锐利地面爆炸冲击波光环（无实体闷色内核）
  const [swC, swx] = makeCanvas(256, 256);
  swx.clearRect(0, 0, 256, 256);
  const swg = swx.createRadialGradient(128, 128, 72, 128, 128, 124);
  swg.addColorStop(0.0, 'rgba(255, 210, 120, 0)');
  swg.addColorStop(0.58, 'rgba(255, 195, 92, 0.08)');
  swg.addColorStop(0.80, 'rgba(255, 226, 154, 0.88)');
  swg.addColorStop(0.92, 'rgba(255, 132, 48, 0.55)');
  swg.addColorStop(1.0, 'rgba(255, 90, 20, 0)');
  swx.fillStyle = swg;
  swx.fillRect(0, 0, 256, 256);
  const shockwaveTex = new THREE.CanvasTexture(swC);
  shockwaveTex.colorSpace = THREE.SRGBColorSpace;

  return {
    yardFloorTex,
    yardFloorBump,
    fuelFloorTex,
    fuelFloorBump,
    warehouseFloorTex,
    warehouseFloorBump,
    containerTex,
    containerBump,
    woodCrateTex,
    woodCrateBump,
    wallTex,
    wallBump,
    industrialPlateTex,
    industrialPlateBump,
    lampPoolTex,
    lampConeTex,
    puddleTex,
    scorchTex,
    firePoolTex,
    flameBladeTex,
    stencils,
    grateTex,
    shadowSoftTex,
    moteTex,
    warningRingTex,
    alertTex,
    fireballTex,
    smokePuffTex,
    shockwaveTex,
  };
}
