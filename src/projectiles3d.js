// 海港突击 · HARBOR ASSAULT — 分武器 3D 弹体、写实紧凑尾迹、枪口焰与 3D 材质冲击碎片工厂（v5.2 写实弹道精修版）
// 全共享几何体与材质池：零逐发几何体分配，保持 60 FPS 低 Draw Call 与写实枪弹比例
import * as THREE from '../vendor/three.module.min.js';

const GEO = {
  bulletNoseRound: (() => {
    const g = new THREE.SphereGeometry(1, 10, 8);
    g.scale(1, 1, 1.35);
    return g;
  })(),
  bulletNoseSpitzer: (() => {
    const g = new THREE.ConeGeometry(1, 1, 8);
    g.rotateX(Math.PI * 0.5);
    return g;
  })(),
  bulletCyl: (() => {
    const g = new THREE.CylinderGeometry(1, 1, 1, 8);
    g.rotateX(Math.PI * 0.5);
    return g;
  })(),
  bulletBoatTail: (() => {
    const g = new THREE.CylinderGeometry(1, 0.65, 1, 8);
    g.rotateX(Math.PI * 0.5);
    return g;
  })(),
  pelletOcta: new THREE.OctahedronGeometry(1, 1),
  tailCone: (() => {
    const g = new THREE.ConeGeometry(1, 1, 7, 1, true);
    g.rotateX(-Math.PI * 0.5);
    g.translate(0, 0, -0.5);
    return g;
  })(),
  tailFinH: (() => {
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI * 0.5);
    g.translate(0, 0, -0.5);
    return g;
  })(),
  tailFinV: (() => {
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateY(Math.PI * 0.5);
    g.translate(0, 0, -0.5);
    return g;
  })(),
  ringThin: new THREE.TorusGeometry(1, 0.085, 6, 22),
  ringBoss: new THREE.TorusGeometry(1, 0.14, 6, 14),
  vaporTube: (() => {
    const g = new THREE.CylinderGeometry(1, 0.35, 1, 8, 1, true);
    g.rotateX(Math.PI * 0.5);
    g.translate(0, 0, 0.5);
    return g;
  })(),
  groundDisc: (() => {
    const g = new THREE.CircleGeometry(1, 12);
    g.rotateX(-Math.PI * 0.5);
    return g;
  })(),
  flashCone: (() => {
    const g = new THREE.ConeGeometry(1, 1, 5);
    g.rotateX(Math.PI * 0.5);
    g.translate(0, 0, 0.5);
    return g;
  })(),
  flashSideJet: (() => {
    const g = new THREE.ConeGeometry(1, 1, 4);
    g.rotateZ(-Math.PI * 0.5);
    g.translate(0.5, 0, 0);
    return g;
  })(),
  flashPlane: new THREE.PlaneGeometry(1, 1),
  barbBlade: new THREE.PlaneGeometry(1, 1),
  shellTube: (() => {
    const g = new THREE.CylinderGeometry(1, 1, 1, 7);
    g.rotateX(Math.PI * 0.5);
    return g;
  })(),
  shellRim: (() => {
    const g = new THREE.CylinderGeometry(1.14, 1.14, 0.28, 7);
    g.rotateX(Math.PI * 0.5);
    return g;
  })(),
  wadCup: (() => {
    const g = new THREE.CylinderGeometry(1, 0.80, 1, 6, 1, false);
    g.rotateX(Math.PI * 0.5);
    return g;
  })(),
  beltLink: new THREE.BoxGeometry(0.13, 0.038, 0.082),
  bloodDrop: (() => {
    const g = new THREE.OctahedronGeometry(1, 0);
    g.scale(0.85, 0.72, 1.45);
    return g;
  })(),
  woodSplinter: new THREE.BoxGeometry(0.055, 0.028, 0.26),
  armorShard: new THREE.BoxGeometry(0.11, 0.024, 0.14),
  concreteChip: new THREE.DodecahedronGeometry(0.072, 0),
  sandClod: new THREE.TetrahedronGeometry(0.068, 0),
  ricochetStreak: (() => {
    const g = new THREE.BoxGeometry(0.032, 0.032, 0.42);
    g.translate(0, 0, 0.15);
    return g;
  })(),
  critDiamond: (() => {
    const g = new THREE.OctahedronGeometry(0.09, 0);
    g.scale(0.7, 0.7, 1.85);
    return g;
  })(),
  smokePuff: new THREE.IcosahedronGeometry(1, 1),
  splatterBlob: (() => {
    const g = new THREE.CircleGeometry(1, 9);
    g.rotateX(-Math.PI * 0.5);
    return g;
  })(),
};

const MAT = {
  copperFMJ: new THREE.MeshStandardMaterial({ color: 0xd68928, emissive: 0x6e3a06, emissiveIntensity: 0.58, roughness: 0.24, metalness: 0.88 }),
  brassHeavy: new THREE.MeshStandardMaterial({ color: 0xe6a82e, emissive: 0x7a4808, emissiveIntensity: 0.65, roughness: 0.22, metalness: 0.90 }),
  darkGunmetal: new THREE.MeshStandardMaterial({ color: 0x1b232e, emissive: 0x1e293b, emissiveIntensity: 0.28, roughness: 0.34, metalness: 0.88 }),
  steelAP: new THREE.MeshStandardMaterial({ color: 0x165a8a, emissive: 0x0ea5e9, emissiveIntensity: 1.05, roughness: 0.18, metalness: 0.92 }),
  tungstenTip: new THREE.MeshStandardMaterial({ color: 0x263242, emissive: 0x475569, emissiveIntensity: 0.48, roughness: 0.22, metalness: 0.94 }),
  bronzeAK: new THREE.MeshStandardMaterial({ color: 0xb54814, emissive: 0x8a2c06, emissiveIntensity: 0.76, roughness: 0.26, metalness: 0.84 }),
  leadBuckshot: new THREE.MeshStandardMaterial({ color: 0x222830, emissive: 0x451a0a, emissiveIntensity: 0.45, roughness: 0.38, metalness: 0.82 }),
  steelBuckshot: new THREE.MeshStandardMaterial({ color: 0x1a2e42, emissive: 0x3b2c0c, emissiveIntensity: 0.48, roughness: 0.28, metalness: 0.88 }),
  carbonShaft: new THREE.MeshStandardMaterial({ color: 0x16202a, emissive: 0x0a2538, emissiveIntensity: 0.38, roughness: 0.35, metalness: 0.78 }),
  harpoonSteel: new THREE.MeshStandardMaterial({ color: 0x0284c7, emissive: 0x38bdf8, emissiveIntensity: 1.02, roughness: 0.20, metalness: 0.92 }),
  grenadeBody: new THREE.MeshStandardMaterial({ color: 0x3f4f2f, emissive: 0x26311c, emissiveIntensity: 0.40, roughness: 0.42, metalness: 0.58 }),
  grenadeGoldCap: new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 0.85, roughness: 0.24, metalness: 0.86 }),
  vssSubsonic: new THREE.MeshStandardMaterial({ color: 0x0f3b4a, emissive: 0x22d3ee, emissiveIntensity: 0.95, roughness: 0.22, metalness: 0.90 }),
  augGreenTip: new THREE.MeshStandardMaterial({ color: 0x15803d, emissive: 0x4ade80, emissiveIntensity: 0.85, roughness: 0.24, metalness: 0.85 }),
  glowWarmCore: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.15, 1.44, 0.48), toneMapped: false }),
  glowOrangeCore: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.50, 0.98, 0.22), toneMapped: false }),
  glowCyanCore: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.32, 2.10, 2.90), toneMapped: false }),
  glowRedTracer: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.90, 0.24, 0.16), toneMapped: false }),
  glowSniperTip: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.40, 2.10, 1.18), toneMapped: false }),
  glowCritRing: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.65, 2.10, 0.62), transparent: true, opacity: 0.90, toneMapped: false }),
  trailPistol: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.25, 0.96, 0.42), transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  trailMP7: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.24, 1.25, 1.95), transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  trailMP7Tracer: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 1.75, 2.35), transparent: true, opacity: 0.52, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  trailAK: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.55, 0.88, 0.24), transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  trailAKHot: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.95, 0.62, 0.18), transparent: true, opacity: 0.52, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  trailShotgun: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.50, 0.72, 0.22), transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  trailM870: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.58, 1.04, 0.32), transparent: true, opacity: 0.40, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  trailCrossbow: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.18, 1.35, 1.88), transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  trailSniper: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.75, 1.48, 0.84), transparent: true, opacity: 0.46, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  trailLMG: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.55, 0.96, 0.28), transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  trailRedTracer: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.15, 0.28, 0.18), transparent: true, opacity: 0.56, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  trailVSS: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.24, 1.42, 1.80), transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  trailAUG: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.45, 1.25, 1.98), transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  trailGrenade: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.65, 0.92, 0.28), transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  harpoonFletch: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.18, 2.02, 2.72), side: THREE.DoubleSide, toneMapped: false }),
  grazeWarm: new THREE.MeshBasicMaterial({ color: 0xd97706, transparent: true, opacity: 0.09, depthWrite: false }),
  grazeCyan: new THREE.MeshBasicMaterial({ color: 0x0ea5e9, transparent: true, opacity: 0.10, depthWrite: false }),
  grazeRed: new THREE.MeshBasicMaterial({ color: 0xdc2626, transparent: true, opacity: 0.14, depthWrite: false }),
  grazeShadow: new THREE.MeshBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.11, depthWrite: false }),
  enemyCoreWhite: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.85, 2.48, 2.38), toneMapped: false }),
  enemyCrimsonMetal: new THREE.MeshStandardMaterial({ color: 0x8f1526, emissive: 0xd92344, emissiveIntensity: 1.0, roughness: 0.26, metalness: 0.74 }),
  enemyCrimsonGlow: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.10, 0.24, 0.34), transparent: true, opacity: 0.54, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  enemySniperMagenta: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.35, 0.22, 0.56), transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  enemyBossRing: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.90, 0.42, 0.18), toneMapped: false }),
  shellBrass: new THREE.MeshStandardMaterial({ color: 0xdfb24c, roughness: 0.26, metalness: 0.88 }),
  shellNickel: new THREE.MeshStandardMaterial({ color: 0xc2ccd6, roughness: 0.24, metalness: 0.90 }),
  shellSteelAK: new THREE.MeshStandardMaterial({ color: 0x4b5c48, roughness: 0.45, metalness: 0.72 }),
  shellRedPlastic: new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.48, metalness: 0.12 }),
  wadRed: new THREE.MeshStandardMaterial({ color: 0xe63946, roughness: 0.55, metalness: 0.08 }),
  wadWhite: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.48, metalness: 0.08 }),
  beltSteel: new THREE.MeshStandardMaterial({ color: 0x1e242b, roughness: 0.42, metalness: 0.82 }),
  bloodFresh: new THREE.MeshStandardMaterial({ color: 0x99111b, emissive: 0x5c060c, emissiveIntensity: 0.45, roughness: 0.25, metalness: 0.15 }),
  bloodBright: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 0.14, 0.16), toneMapped: false }),
  armorPlate: new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 1.05, roughness: 0.22, metalness: 0.82 }),
  woodSplinter: new THREE.MeshStandardMaterial({ color: 0xb68148, roughness: 0.82, metalness: 0.05 }),
  concreteChip: new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.92, metalness: 0.04 }),
  sandClod: new THREE.MeshStandardMaterial({ color: 0xc9b086, roughness: 0.95, metalness: 0.02 }),
  ricochetHot: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.95, 1.72, 0.42), toneMapped: false }),
  shieldSpark: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.35, 2.55, 2.95), toneMapped: false }),
  critGold: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.95, 2.15, 0.42), toneMapped: false }),
};

function disableShadows(obj) {
  obj.traverse(c => {
    c.castShadow = false;
    c.receiveShadow = false;
    c.userData.noShadow = true;
  });
  return obj;
}

function addGroundGraze(g, mat, rx = 0.18, rz = 0.72) {
  const disc = new THREE.Mesh(GEO.groundDisc, mat);
  disc.position.set(0, -1.005, -0.18);
  disc.scale.set(rx, 1, rz);
  g.add(disc);
  g.userData.groundGraze = disc;
  return disc;
}

export function buildHarpoonBoltMesh(critPrimed = false, forEmbed = false) {
  const g = new THREE.Group();
  const spinGroup = new THREE.Group();

  const shaft = new THREE.Mesh(GEO.bulletCyl, MAT.carbonShaft);
  shaft.scale.set(0.050, 0.050, 1.55);
  spinGroup.add(shaft);

  const ferrule = new THREE.Mesh(GEO.bulletCyl, MAT.harpoonSteel);
  ferrule.scale.set(0.072, 0.072, 0.20);
  ferrule.position.z = 0.72;
  spinGroup.add(ferrule);

  const head = new THREE.Mesh(GEO.bulletNoseSpitzer, MAT.harpoonSteel);
  head.scale.set(0.132, 0.132, 0.50);
  head.position.z = 0.98;
  spinGroup.add(head);

  for (let b = 0; b < 2; b++) {
    const barb = new THREE.Mesh(GEO.barbBlade, MAT.harpoonFletch);
    barb.scale.set(0.30, 0.090, 1);
    barb.position.z = 0.80;
    barb.rotation.x = Math.PI * 0.5;
    barb.rotation.z = b === 0 ? 0.38 : -0.38;
    if (b === 1) barb.rotation.y = Math.PI * 0.5;
    spinGroup.add(barb);
  }

  for (let f = 0; f < 3; f++) {
    const fin = new THREE.Mesh(GEO.barbBlade, MAT.harpoonFletch);
    fin.scale.set(0.22, 0.40, 1);
    const a = (f * Math.PI * 2) / 3;
    fin.position.set(Math.cos(a) * 0.108, Math.sin(a) * 0.108, -0.58);
    fin.rotation.set(Math.PI * 0.5, 0, a);
    spinGroup.add(fin);
  }

  g.add(spinGroup);

  if (!forEmbed) {
    const wake = new THREE.Mesh(GEO.tailCone, MAT.trailCrossbow);
    wake.scale.set(0.042, 0.042, 0.20);
    wake.position.z = -0.62;
    g.add(wake);
    g.userData.wakeMesh = wake;
    g.userData.liveTrail = wake;
    g.userData.liveTrailBaseR = 0.042;
    g.userData.maxTrailLen = 0.65;
    addGroundGraze(g, MAT.grazeCyan, 0.10, 0.42);
  }

  if (critPrimed && !forEmbed) {
    const halo = new THREE.Mesh(GEO.ringThin, MAT.glowCritRing);
    halo.scale.setScalar(0.23);
    halo.position.z = 0.65;
    g.add(halo);
  }

  g.userData.spinGroup = spinGroup;
  return disableShadows(g);
}

export function buildPlayerProjectileMesh(opts) {
  const {
    weaponId = 'BasicPistol',
    modelType = 'pistol',
    isBoltArrow = false,
    isTracer = false,
    critPrimed = false,
    triggerHeat = 0,
  } = opts;

  if (isBoltArrow || modelType === 'crossbow' || weaponId === 'BasicCrossbow') {
    return buildHarpoonBoltMesh(critPrimed, false);
  }

  const g = new THREE.Group();

  if (modelType === 'launcher' || weaponId === 'M79') {
    const body = new THREE.Mesh(GEO.bulletCyl, MAT.grenadeBody);
    body.scale.set(0.115, 0.115, 0.28);
    const cap = new THREE.Mesh(GEO.bulletNoseRound, MAT.grenadeGoldCap);
    cap.scale.set(0.115, 0.115, 0.14);
    cap.position.z = 0.16;
    const band = new THREE.Mesh(GEO.bulletCyl, MAT.brassHeavy);
    band.scale.set(0.122, 0.122, 0.06);
    band.position.z = -0.08;
    const exhaust = new THREE.Mesh(GEO.tailCone, MAT.trailGrenade);
    exhaust.scale.set(0.062, 0.062, 0.22);
    exhaust.position.z = -0.16;
    g.add(body, cap, band, exhaust);
    g.userData.liveTrail = exhaust;
    g.userData.liveTrailBaseR = 0.062;
    g.userData.maxTrailLen = 0.62;
    addGroundGraze(g, MAT.grazeWarm, 0.18, 0.42);
  } else if (weaponId === 'VSS') {
    const nose = new THREE.Mesh(GEO.bulletNoseSpitzer, MAT.vssSubsonic);
    nose.scale.set(0.048, 0.048, 0.28);
    nose.position.z = 0.22;
    const body = new THREE.Mesh(GEO.bulletCyl, MAT.darkGunmetal);
    body.scale.set(0.050, 0.050, 0.22);
    const tail = new THREE.Mesh(GEO.tailCone, MAT.trailVSS);
    tail.scale.set(0.024, 0.024, 0.18);
    tail.position.z = -0.12;
    g.add(nose, body, tail);
    g.userData.liveTrail = tail;
    g.userData.liveTrailBaseR = 0.024;
    g.userData.maxTrailLen = 0.45;
    addGroundGraze(g, MAT.grazeCyan, 0.08, 0.28);
  } else if (weaponId === 'MK14' || modelType === 'dmr') {
    const tip = new THREE.Mesh(GEO.bulletNoseSpitzer, MAT.glowSniperTip);
    tip.scale.set(0.056, 0.056, 0.34);
    tip.position.z = 0.28;
    const jacket = new THREE.Mesh(GEO.bulletCyl, MAT.brassHeavy);
    jacket.scale.set(0.058, 0.058, 0.28);
    jacket.position.z = 0.0;
    const tail = new THREE.Mesh(GEO.tailCone, MAT.trailSniper);
    tail.scale.set(0.036, 0.036, 0.24);
    tail.position.z = -0.16;
    g.add(tip, jacket, tail);
    g.userData.liveTrail = tail;
    g.userData.liveTrailBaseR = 0.036;
    g.userData.maxTrailLen = 0.95;
    addGroundGraze(g, MAT.grazeWarm, 0.10, 0.40);
  } else if (weaponId === 'AUG') {
    const nose = new THREE.Mesh(GEO.bulletNoseSpitzer, MAT.augGreenTip);
    nose.scale.set(0.054, 0.054, 0.26);
    nose.position.z = 0.22;
    const body = new THREE.Mesh(GEO.bulletCyl, MAT.brassHeavy);
    body.scale.set(0.054, 0.054, 0.22);
    const tail = new THREE.Mesh(GEO.tailCone, MAT.trailAUG);
    tail.scale.set(0.032, 0.032, 0.20);
    tail.position.z = -0.12;
    g.add(nose, body, tail);
    g.userData.liveTrail = tail;
    g.userData.liveTrailBaseR = 0.032;
    g.userData.maxTrailLen = 0.70;
    addGroundGraze(g, MAT.grazeCyan, 0.09, 0.32);
  } else if (weaponId === 'Vector45') {
    const nose = new THREE.Mesh(GEO.bulletNoseRound, MAT.brassHeavy);
    nose.scale.set(0.060, 0.060, 0.11);
    nose.position.z = 0.12;
    const body = new THREE.Mesh(GEO.bulletCyl, MAT.darkGunmetal);
    body.scale.set(0.060, 0.060, 0.16);
    const tail = new THREE.Mesh(GEO.tailCone, isTracer ? MAT.trailSniper : MAT.trailPistol);
    tail.scale.set(0.032, 0.032, 0.18);
    tail.position.z = -0.09;
    g.add(nose, body, tail);
    g.userData.liveTrail = tail;
    g.userData.liveTrailBaseR = 0.032;
    g.userData.maxTrailLen = isTracer ? 0.78 : 0.48;
    addGroundGraze(g, MAT.grazeWarm, 0.09, 0.26);
  } else if (modelType === 'pistol' || weaponId === 'BasicPistol') {
    const nose = new THREE.Mesh(GEO.bulletNoseRound, MAT.copperFMJ);
    nose.scale.set(0.054, 0.054, 0.095);
    nose.position.z = 0.11;
    const body = new THREE.Mesh(GEO.bulletCyl, MAT.copperFMJ);
    body.scale.set(0.054, 0.054, 0.16);
    const band = new THREE.Mesh(GEO.bulletCyl, MAT.darkGunmetal);
    band.scale.set(0.058, 0.058, 0.05);
    band.position.z = -0.04;
    const baseSpark = new THREE.Mesh(GEO.bulletNoseRound, MAT.glowWarmCore);
    baseSpark.scale.set(0.032, 0.032, 0.042);
    baseSpark.position.z = -0.09;
    const tail = new THREE.Mesh(GEO.tailCone, MAT.trailPistol);
    tail.scale.set(0.028, 0.028, 0.16);
    tail.position.z = -0.09;
    g.add(nose, body, band, baseSpark, tail);
    g.userData.liveTrail = tail;
    g.userData.liveTrailBaseR = 0.028;
    g.userData.maxTrailLen = 0.50;
    addGroundGraze(g, MAT.grazeShadow, 0.08, 0.24);
  } else if (modelType === 'smg' || weaponId === 'MP7' || weaponId === 'MP9') {
    const nose = new THREE.Mesh(GEO.bulletNoseSpitzer, isTracer ? MAT.glowCyanCore : MAT.steelAP);
    nose.scale.set(0.046, 0.046, 0.24);
    nose.position.z = 0.18;
    const body = new THREE.Mesh(GEO.bulletCyl, MAT.steelAP);
    body.scale.set(0.044, 0.044, 0.18);
    const collar = new THREE.Mesh(GEO.bulletCyl, MAT.darkGunmetal);
    collar.scale.set(0.048, 0.048, 0.045);
    collar.position.z = -0.02;
    const finGroup = new THREE.Group();
    finGroup.position.z = -0.07;
    const tailMat = isTracer ? MAT.trailMP7Tracer : MAT.trailMP7;
    const finW = isTracer ? 0.068 : 0.046;
    const finH = new THREE.Mesh(GEO.tailFinH, tailMat);
    finH.scale.set(finW, 1, 1);
    const finV = new THREE.Mesh(GEO.tailFinV, tailMat);
    finV.scale.set(finW, 1, 1);
    finGroup.add(finH, finV);
    finGroup.scale.set(1, 1, 0.18);
    g.add(nose, body, collar, finGroup);
    g.userData.liveTrail = finGroup;
    g.userData.liveTrailUniformXY = true;
    g.userData.maxTrailLen = isTracer ? 0.92 : 0.56;
    addGroundGraze(g, isTracer ? MAT.grazeCyan : MAT.grazeShadow, 0.08, isTracer ? 0.34 : 0.24);
  } else if (modelType === 'sawedoff' || weaponId === 'BasicSawedOff') {
    const pellet = new THREE.Mesh(GEO.pelletOcta, MAT.leadBuckshot);
    pellet.scale.setScalar(0.064);
    const hotCapMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.95, 0.88, 0.28),
      transparent: true,
      opacity: 0.82,
      toneMapped: false,
    });
    const hotCap = new THREE.Mesh(GEO.bulletNoseRound, hotCapMat);
    hotCap.scale.set(0.042, 0.042, 0.048);
    hotCap.position.z = 0.025;
    const whisker = new THREE.Mesh(GEO.tailCone, MAT.trailShotgun);
    whisker.scale.set(0.024, 0.024, 0.14);
    whisker.position.z = -0.04;
    g.add(pellet, hotCap, whisker);
    g.userData.coolingMat = hotCapMat;
    g.userData.coolingStart = new THREE.Color(1.95, 0.88, 0.28);
    g.userData.coolingEnd = new THREE.Color(0.45, 0.16, 0.08);
    g.userData.pelletMesh = pellet;
    g.userData.tumble = true;
    g.userData.liveTrail = whisker;
    g.userData.liveTrailBaseR = 0.024;
    g.userData.maxTrailLen = 0.30;
  } else if (modelType === 'shotgun' || weaponId === 'M870' || weaponId === 'AA12') {
    const isAA12 = weaponId === 'AA12';
    const pellet = new THREE.Mesh(GEO.pelletOcta, isAA12 ? MAT.leadBuckshot : MAT.steelBuckshot);
    pellet.scale.setScalar(isAA12 ? 0.062 : 0.060);
    const hotCapMat = new THREE.MeshBasicMaterial({
      color: isAA12 ? new THREE.Color(1.95, 0.92, 0.28) : new THREE.Color(1.88, 1.24, 0.38),
      transparent: true,
      opacity: 0.82,
      toneMapped: false,
    });
    const hotCap = new THREE.Mesh(GEO.bulletNoseRound, hotCapMat);
    hotCap.scale.set(0.040, 0.040, 0.046);
    hotCap.position.z = 0.025;
    const whisker = new THREE.Mesh(GEO.tailCone, isAA12 ? MAT.trailShotgun : MAT.trailM870);
    whisker.scale.set(0.024, 0.024, 0.14);
    whisker.position.z = -0.04;
    g.add(pellet, hotCap, whisker);
    g.userData.coolingMat = hotCapMat;
    g.userData.coolingStart = hotCapMat.color.clone();
    g.userData.coolingEnd = new THREE.Color(0.42, 0.24, 0.12);
    g.userData.pelletMesh = pellet;
    g.userData.tumble = true;
    g.userData.liveTrail = whisker;
    g.userData.liveTrailBaseR = 0.024;
    g.userData.maxTrailLen = 0.34;
  } else if (modelType === 'sniper' || weaponId === 'M24') {
    const tip = new THREE.Mesh(GEO.bulletNoseSpitzer, MAT.glowSniperTip);
    tip.scale.set(0.060, 0.060, 0.38);
    tip.position.z = 0.34;
    const jacket = new THREE.Mesh(GEO.bulletCyl, MAT.brassHeavy);
    jacket.scale.set(0.062, 0.062, 0.32);
    jacket.position.z = 0.02;
    const boatTail = new THREE.Mesh(GEO.bulletBoatTail, MAT.tungstenTip);
    boatTail.scale.set(0.056, 0.056, 0.15);
    boatTail.position.z = -0.20;
    const lance = new THREE.Mesh(GEO.tailCone, MAT.trailSniper);
    lance.scale.set(0.040, 0.040, 0.28);
    lance.position.z = -0.22;
    g.add(tip, jacket, boatTail, lance);
    g.userData.liveTrail = lance;
    g.userData.liveTrailBaseR = 0.040;
    g.userData.maxTrailLen = 1.18;
    addGroundGraze(g, MAT.grazeWarm, 0.11, 0.48);
  } else if (modelType === 'lmg' || weaponId === 'M249' || weaponId === 'DP28') {
    const hot = isTracer || triggerHeat > 0.45;
    const nose = new THREE.Mesh(GEO.bulletNoseSpitzer, isTracer ? MAT.glowRedTracer : MAT.brassHeavy);
    nose.scale.set(0.056, 0.056, 0.26);
    nose.position.z = 0.21;
    const body = new THREE.Mesh(GEO.bulletCyl, isTracer ? MAT.glowRedTracer : MAT.brassHeavy);
    body.scale.set(0.056, 0.056, 0.22);
    const band = new THREE.Mesh(GEO.bulletCyl, MAT.darkGunmetal);
    band.scale.set(0.060, 0.060, 0.05);
    band.position.z = -0.04;
    const tailBase = new THREE.Mesh(GEO.bulletNoseRound, isTracer ? MAT.glowRedTracer : MAT.glowOrangeCore);
    tailBase.scale.set(0.036, 0.036, 0.050);
    tailBase.position.z = -0.12;
    const tailMat = isTracer ? MAT.trailRedTracer : (hot ? MAT.trailAKHot : MAT.trailLMG);
    const tailR = isTracer ? 0.044 : 0.032;
    const tail = new THREE.Mesh(GEO.tailCone, tailMat);
    tail.scale.set(tailR, tailR, 0.20);
    tail.position.z = -0.12;
    g.add(nose, body, band, tailBase, tail);
    g.userData.liveTrail = tail;
    g.userData.liveTrailBaseR = tailR;
    g.userData.maxTrailLen = isTracer ? 1.12 : 0.62;
    addGroundGraze(g, isTracer ? MAT.grazeRed : MAT.grazeWarm, isTracer ? 0.11 : 0.09, isTracer ? 0.40 : 0.28);
  } else {
    const hot = isTracer || triggerHeat > 0.35;
    const nose = new THREE.Mesh(GEO.bulletNoseSpitzer, hot ? MAT.glowOrangeCore : MAT.bronzeAK);
    nose.scale.set(0.058, 0.058, 0.28);
    nose.position.z = 0.23;
    const body = new THREE.Mesh(GEO.bulletCyl, MAT.bronzeAK);
    body.scale.set(0.058, 0.058, 0.24);
    const band = new THREE.Mesh(GEO.bulletCyl, MAT.darkGunmetal);
    band.scale.set(0.062, 0.062, 0.05);
    band.position.z = -0.04;
    const boatTail = new THREE.Mesh(GEO.bulletBoatTail, MAT.glowOrangeCore);
    boatTail.scale.set(0.042, 0.042, 0.10);
    boatTail.position.z = -0.15;
    const tailR = hot ? 0.042 : 0.032;
    const tail = new THREE.Mesh(GEO.tailCone, hot ? MAT.trailAKHot : MAT.trailAK);
    tail.scale.set(tailR, tailR, 0.20);
    tail.position.z = -0.16;
    g.add(nose, body, band, boatTail, tail);
    g.userData.liveTrail = tail;
    g.userData.liveTrailBaseR = tailR;
    g.userData.maxTrailLen = hot ? 1.02 : 0.64;
    addGroundGraze(g, MAT.grazeWarm, 0.09, hot ? 0.36 : 0.28);
  }

  if (critPrimed) {
    const halo = new THREE.Mesh(GEO.ringThin, MAT.glowCritRing);
    halo.scale.setScalar(0.11);
    halo.position.z = 0.06;
    g.add(halo);
    g.userData.critHalo = halo;
  }

  return disableShadows(g);
}

export function buildEnemyProjectileMesh(opts) {
  const { enemyArchetype = 'standard' } = opts;
  const g = new THREE.Group();

  if (enemyArchetype === 'boss') {
    const core = new THREE.Mesh(GEO.pelletOcta, MAT.enemyCoreWhite);
    core.scale.setScalar(0.125);
    const spinGroup = new THREE.Group();
    const r1 = new THREE.Mesh(GEO.ringBoss, MAT.enemyBossRing);
    r1.scale.setScalar(0.21);
    r1.rotation.x = 0.65;
    const r2 = new THREE.Mesh(GEO.ringBoss, MAT.enemyBossRing);
    r2.scale.setScalar(0.21);
    r2.rotation.y = 1.1;
    r2.rotation.x = -0.55;
    spinGroup.add(r1, r2);
    const tail = new THREE.Mesh(GEO.tailCone, MAT.enemyCrimsonGlow);
    tail.scale.set(0.078, 0.078, 0.24);
    tail.position.z = -0.14;
    g.add(core, spinGroup, tail);
    g.userData.spinGroup = spinGroup;
    g.userData.spinRate = 15;
    g.userData.liveTrail = tail;
    g.userData.liveTrailBaseR = 0.078;
    g.userData.maxTrailLen = 0.72;
    addGroundGraze(g, MAT.grazeRed, 0.18, 0.46);
  } else if (enemyArchetype === 'sniper') {
    const tip = new THREE.Mesh(GEO.bulletNoseSpitzer, MAT.enemyCoreWhite);
    tip.scale.set(0.056, 0.056, 0.34);
    tip.position.z = 0.28;
    const shaft = new THREE.Mesh(GEO.bulletCyl, MAT.enemySniperMagenta);
    shaft.scale.set(0.060, 0.060, 0.46);
    const tail = new THREE.Mesh(GEO.tailCone, MAT.enemySniperMagenta);
    tail.scale.set(0.050, 0.050, 0.28);
    tail.position.z = -0.22;
    g.add(tip, shaft, tail);
    g.userData.liveTrail = tail;
    g.userData.liveTrailBaseR = 0.050;
    g.userData.maxTrailLen = 1.05;
    addGroundGraze(g, MAT.grazeRed, 0.12, 0.48);
  } else if (enemyArchetype === 'buckshot') {
    const shell = new THREE.Mesh(GEO.pelletOcta, MAT.enemyCrimsonMetal);
    shell.scale.setScalar(0.088);
    const core = new THREE.Mesh(GEO.bulletNoseRound, MAT.enemyCoreWhite);
    core.scale.set(0.054, 0.054, 0.054);
    core.position.z = 0.025;
    const tail = new THREE.Mesh(GEO.tailCone, MAT.enemyCrimsonGlow);
    tail.scale.set(0.036, 0.036, 0.15);
    tail.position.z = -0.05;
    g.add(shell, core, tail);
    g.userData.pulse = true;
    g.userData.liveTrail = tail;
    g.userData.liveTrailBaseR = 0.036;
    g.userData.maxTrailLen = 0.36;
  } else {
    const nose = new THREE.Mesh(GEO.bulletNoseSpitzer, MAT.enemyCoreWhite);
    nose.scale.set(0.054, 0.054, 0.20);
    nose.position.z = 0.14;
    const collar = new THREE.Mesh(GEO.bulletBoatTail, MAT.enemyCrimsonMetal);
    collar.scale.set(0.064, 0.064, 0.20);
    const tail = new THREE.Mesh(GEO.tailCone, MAT.enemyCrimsonGlow);
    tail.scale.set(0.044, 0.044, 0.18);
    tail.position.z = -0.10;
    g.add(nose, collar, tail);
    g.userData.liveTrail = tail;
    g.userData.liveTrailBaseR = 0.044;
    g.userData.maxTrailLen = 0.52;
    addGroundGraze(g, MAT.grazeRed, 0.10, 0.30);
  }

  return disableShadows(g);
}

export function buildWeaponMuzzleFlashGroup(modelType = 'rifle') {
  const g = new THREE.Group();
  const isCrossbow = modelType === 'crossbow';
  const isSMG = modelType === 'smg';
  const isAK = modelType === 'rifle';
  const isSawedOff = modelType === 'sawedoff';
  const isShotgun = modelType === 'shotgun';
  const isSniper = modelType === 'sniper' || modelType === 'dmr';
  const isLMG = modelType === 'lmg';
  const isLauncher = modelType === 'launcher';

  const color = isCrossbow
    ? new THREE.Color(0.65, 2.20, 2.85)
    : isSMG
      ? new THREE.Color(0.85, 2.20, 3.0)
      : isSawedOff || isLauncher
        ? new THREE.Color(3.4, 1.38, 0.34)
        : isSniper
          ? new THREE.Color(3.5, 2.60, 1.28)
          : isLMG
            ? new THREE.Color(3.25, 1.65, 0.42)
            : new THREE.Color(3.1, 1.98, 0.66);

  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  if (isCrossbow) {
    const stringSnap = new THREE.Mesh(GEO.flashPlane, mat);
    stringSnap.scale.set(0.65, 0.068, 1);
    stringSnap.position.z = -0.08;
    const dot = new THREE.Mesh(GEO.flashPlane, mat);
    dot.scale.set(0.19, 0.19, 1);
    dot.rotation.z = Math.PI * 0.25;
    g.add(stringSnap, dot);
  } else if (isSniper) {
    const fwd = new THREE.Mesh(GEO.flashCone, mat);
    fwd.scale.set(0.16, 0.16, 1.02);
    const wingR = new THREE.Mesh(GEO.flashSideJet, mat);
    wingR.scale.set(0.76, 0.14, 0.14);
    wingR.position.set(0.06, 0, 0.06);
    const wingL = new THREE.Mesh(GEO.flashSideJet, mat);
    wingL.scale.set(0.76, 0.14, 0.14);
    wingL.rotation.y = Math.PI;
    wingL.position.set(-0.06, 0, 0.06);
    const starA = new THREE.Mesh(GEO.flashPlane, mat);
    starA.scale.set(0.62, 0.12, 1);
    starA.position.z = 0.06;
    const starB = new THREE.Mesh(GEO.flashPlane, mat);
    starB.scale.set(0.12, 0.62, 1);
    starB.position.z = 0.06;
    g.add(fwd, wingR, wingL, starA, starB);
  } else if (isSawedOff || isShotgun || isLauncher) {
    const scale = isSawedOff || isLauncher ? 1.28 : 1.15;
    const blast = new THREE.Mesh(GEO.flashCone, mat);
    blast.scale.set(0.32 * scale, 0.30 * scale, 0.82 * scale);
    const flareA = new THREE.Mesh(GEO.flashPlane, mat);
    flareA.scale.set(0.72 * scale, 0.25 * scale, 1);
    flareA.position.z = 0.15;
    const flareB = new THREE.Mesh(GEO.flashPlane, mat);
    flareB.scale.set(0.25 * scale, 0.72 * scale, 1);
    flareB.position.z = 0.15;
    const flareC = new THREE.Mesh(GEO.flashPlane, mat);
    flareC.scale.set(0.58 * scale, 0.20 * scale, 1);
    flareC.rotation.z = Math.PI * 0.25;
    flareC.position.z = 0.11;
    g.add(blast, flareA, flareB, flareC);
  } else if (isAK) {
    const main = new THREE.Mesh(GEO.flashCone, mat);
    main.scale.set(0.17, 0.17, 0.78);
    const slantJet = new THREE.Mesh(GEO.flashSideJet, mat);
    slantJet.scale.set(0.50, 0.12, 0.12);
    slantJet.rotation.set(0, -0.35, 0.42);
    slantJet.position.set(0.04, 0.03, 0.08);
    const cross = new THREE.Mesh(GEO.flashPlane, mat);
    cross.scale.set(0.44, 0.13, 1);
    cross.position.z = 0.08;
    g.add(main, slantJet, cross);
  } else if (isLMG) {
    const leftHorn = new THREE.Mesh(GEO.flashCone, mat);
    leftHorn.scale.set(0.16, 0.16, 0.86);
    leftHorn.rotation.y = 0.22;
    const rightHorn = new THREE.Mesh(GEO.flashCone, mat);
    rightHorn.scale.set(0.16, 0.16, 0.86);
    rightHorn.rotation.y = -0.22;
    const core = new THREE.Mesh(GEO.flashPlane, mat);
    core.scale.set(0.58, 0.16, 1);
    core.position.z = 0.12;
    g.add(leftHorn, rightHorn, core);
  } else if (isSMG) {
    const spear = new THREE.Mesh(GEO.flashCone, mat);
    spear.scale.set(0.115, 0.115, 0.50);
    const cross = new THREE.Mesh(GEO.flashPlane, mat);
    cross.scale.set(0.34, 0.095, 1);
    cross.position.z = 0.05;
    g.add(spear, cross);
  } else {
    const cone = new THREE.Mesh(GEO.flashCone, mat);
    cone.scale.set(0.11, 0.11, 0.42);
    const spark = new THREE.Mesh(GEO.flashPlane, mat);
    spark.scale.set(0.28, 0.09, 1);
    spark.position.z = 0.04;
    g.add(cone, spark);
  }

  g.visible = false;
  g.userData.muzzleMat = mat;
  g.userData.noSpin = isCrossbow || isSniper || isAK;
  return disableShadows(g);
}

export function buildMuzzleSmokePuff(colorHex = 0xdbe4ee, baseOpacity = 0.34) {
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: baseOpacity,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(GEO.smokePuff, mat);
  mesh.userData.baseOpacity = baseOpacity;
  return disableShadows(mesh);
}

export function buildShellCasingMesh(modelType = 'pistol') {
  if (modelType === 'launcher') {
    const m = new THREE.Mesh(GEO.shellTube, MAT.grenadeGoldCap);
    m.scale.set(0.075, 0.075, 0.22);
    return disableShadows(m);
  }
  if (modelType === 'sawedoff' || modelType === 'shotgun') {
    const g = new THREE.Group();
    const tube = new THREE.Mesh(GEO.shellTube, MAT.shellRedPlastic);
    tube.scale.set(0.048, 0.048, 0.19);
    tube.position.z = 0.035;
    const brass = new THREE.Mesh(GEO.shellRim, MAT.shellBrass);
    brass.scale.set(0.050, 0.050, 0.24);
    brass.position.z = -0.07;
    g.add(tube, brass);
    return disableShadows(g);
  }
  if (modelType === 'sniper' || modelType === 'dmr') {
    const m = new THREE.Mesh(GEO.shellTube, MAT.shellBrass);
    m.scale.set(0.038, 0.038, 0.25);
    return disableShadows(m);
  }
  if (modelType === 'rifle') {
    const m = new THREE.Mesh(GEO.shellTube, MAT.shellSteelAK);
    m.scale.set(0.032, 0.032, 0.19);
    return disableShadows(m);
  }
  if (modelType === 'smg') {
    const m = new THREE.Mesh(GEO.shellTube, MAT.shellNickel);
    m.scale.set(0.025, 0.025, 0.13);
    return disableShadows(m);
  }
  if (modelType === 'lmg') {
    const m = new THREE.Mesh(GEO.shellTube, MAT.shellBrass);
    m.scale.set(0.030, 0.030, 0.18);
    return disableShadows(m);
  }
  const m = new THREE.Mesh(GEO.shellTube, MAT.shellBrass);
  m.scale.set(0.030, 0.030, 0.11);
  return disableShadows(m);
}

export function buildBeltLinkMesh() {
  return disableShadows(new THREE.Mesh(GEO.beltLink, MAT.beltSteel));
}

export function buildShotgunWadMesh(variant = 'red') {
  const g = new THREE.Group();
  const mat = variant === 'white' ? MAT.wadWhite : MAT.wadRed;
  const cup = new THREE.Mesh(GEO.wadCup, mat);
  cup.scale.set(0.078, 0.078, 0.18);
  g.add(cup);
  for (let k = 0; k < 4; k++) {
    const petal = new THREE.Mesh(GEO.barbBlade, mat);
    petal.scale.set(0.072, 0.14, 1);
    const a = (k * Math.PI) / 2;
    petal.position.set(Math.cos(a) * 0.072, Math.sin(a) * 0.072, 0.09);
    petal.rotation.set(0.55, 0, a);
    g.add(petal);
  }
  return disableShadows(g);
}

export function buildShockRingMesh(colorHex = 0xffe49e, radius = 0.22) {
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(colorHex).multiplyScalar(1.45),
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(GEO.ringThin, mat);
  mesh.scale.setScalar(radius);
  return disableShadows(mesh);
}

export function buildVaporTrailMesh(startX, startZ, endX, endZ, isEnemy = false) {
  const dx = endX - startX;
  const dz = endZ - startZ;
  const len = Math.max(0.5, Math.hypot(dx, dz));
  const g = new THREE.Group();

  const coreMat = new THREE.MeshBasicMaterial({
    color: isEnemy ? new THREE.Color(2.45, 0.24, 0.56) : new THREE.Color(2.15, 1.92, 1.32),
    transparent: true,
    opacity: isEnemy ? 0.65 : 0.52,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const core = new THREE.Mesh(GEO.vaporTube, coreMat);
  core.scale.set(0.020, 0.020, len);

  const mistMat = new THREE.MeshBasicMaterial({
    color: isEnemy ? 0xf43f5e : 0xe2e8f0,
    transparent: true,
    opacity: isEnemy ? 0.26 : 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mist = new THREE.Mesh(GEO.vaporTube, mistMat);
  mist.scale.set(0.052, 0.052, len);

  g.add(core, mist);
  g.position.set(startX, 1.05, startZ);
  g.rotation.y = Math.atan2(dx, dz);
  g.userData = {
    core,
    mist,
    coreMat,
    mistMat,
    coreBaseR: 0.020,
    mistBaseR: 0.052,
    coreBaseOpacity: coreMat.opacity,
    mistBaseOpacity: mistMat.opacity,
    len,
  };
  return disableShadows(g);
}

export function buildWhipTracerMesh(startX, startZ, endX, endZ, style = 'rifle', isTracer = false, isEnemy = false) {
  const dx = endX - startX;
  const dz = endZ - startZ;
  const len = Math.max(0.25, Math.hypot(dx, dz));

  let col;
  let radius;
  let opacity;
  if (isEnemy) {
    col = style === 'sniper' ? new THREE.Color(2.20, 0.24, 0.54) : new THREE.Color(2.05, 0.24, 0.32);
    radius = style === 'sniper' ? 0.016 : 0.011;
    opacity = style === 'sniper' ? 0.48 : 0.34;
  } else if (style === 'smg') {
    col = isTracer ? new THREE.Color(0.32, 1.68, 2.25) : new THREE.Color(0.24, 1.25, 1.92);
    radius = isTracer ? 0.013 : 0.009;
    opacity = isTracer ? 0.42 : 0.26;
  } else if (style === 'lmg') {
    col = isTracer ? new THREE.Color(2.25, 0.28, 0.18) : new THREE.Color(1.58, 1.04, 0.32);
    radius = isTracer ? 0.016 : 0.010;
    opacity = isTracer ? 0.48 : 0.28;
  } else if (style === 'crossbow') {
    col = new THREE.Color(0.20, 1.48, 2.02);
    radius = 0.012;
    opacity = 0.34;
  } else if (style === 'pistol') {
    col = new THREE.Color(1.42, 1.06, 0.42);
    radius = 0.009;
    opacity = 0.24;
  } else if (style === 'sawedoff' || style === 'shotgun') {
    col = style === 'shotgun' ? new THREE.Color(1.65, 1.08, 0.34) : new THREE.Color(1.65, 0.72, 0.24);
    radius = 0.008;
    opacity = 0.24;
  } else if (style === 'sniper' || style === 'dmr') {
    col = new THREE.Color(1.85, 1.56, 0.92);
    radius = 0.014;
    opacity = 0.40;
  } else if (style === 'launcher') {
    col = new THREE.Color(1.85, 1.02, 0.28);
    radius = 0.022;
    opacity = 0.42;
  } else {
    col = isTracer ? new THREE.Color(2.05, 0.72, 0.20) : new THREE.Color(1.62, 0.92, 0.28);
    radius = isTracer ? 0.015 : 0.010;
    opacity = isTracer ? 0.44 : 0.28;
  }

  const mat = new THREE.MeshBasicMaterial({
    color: col,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(GEO.vaporTube, mat);
  mesh.position.set(startX, 1.05, startZ);
  mesh.rotation.y = Math.atan2(dx, dz);
  mesh.scale.set(radius, radius, len);
  mesh.userData = { startX, startZ, endX, endZ, baseR: radius, baseOpacity: opacity, len };
  return disableShadows(mesh);
}

export function buildSlipstreamWakeMesh(startX, startZ, endX, endZ, style = 'rifle', isTracer = false) {
  return buildWhipTracerMesh(startX, startZ, endX, endZ, style, isTracer, false);
}

export function buildImpactFlashStarMesh(kind = 'metal') {
  const g = new THREE.Group();
  let col;
  let scale = 0.45;
  let useAdditive = true;

  if (kind === 'crit') {
    col = new THREE.Color(3.1, 2.25, 0.45);
    scale = 0.82;
  } else if (kind === 'armor' || kind === 'armor_break') {
    col = new THREE.Color(0.55, 2.35, 3.2);
    scale = kind === 'armor_break' ? 0.92 : 0.58;
  } else if (kind === 'shield') {
    col = new THREE.Color(2.45, 2.65, 3.05);
    scale = 0.64;
  } else if (kind === 'flesh') {
    col = new THREE.Color(2.35, 0.38, 0.28);
    scale = 0.56;
    useAdditive = false;
  } else if (kind === 'metal' || kind === 'barrel') {
    col = new THREE.Color(3.0, 1.72, 0.42);
    scale = kind === 'barrel' ? 0.68 : 0.52;
  } else if (kind === 'wood') {
    col = new THREE.Color(1.45, 1.08, 0.62);
    scale = 0.42;
    useAdditive = false;
  } else if (kind === 'sand') {
    col = new THREE.Color(1.32, 1.15, 0.82);
    scale = 0.44;
    useAdditive = false;
  } else {
    col = new THREE.Color(1.65, 1.68, 1.72);
    scale = 0.44;
    useAdditive = false;
  }

  const mat = new THREE.MeshBasicMaterial({
    color: col,
    transparent: true,
    opacity: 0.94,
    side: THREE.DoubleSide,
    blending: useAdditive ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: false,
    toneMapped: false,
  });

  const a = new THREE.Mesh(GEO.flashPlane, mat);
  a.scale.set(scale, scale * 0.24, 1);
  const b = new THREE.Mesh(GEO.flashPlane, mat);
  b.scale.set(scale * 0.24, scale, 1);
  const c = new THREE.Mesh(GEO.flashPlane, mat);
  c.scale.set(scale * 0.86, scale * 0.22, 1);
  c.rotation.x = Math.PI * 0.5;
  c.rotation.z = Math.PI * 0.25;
  const d = new THREE.Mesh(GEO.flashPlane, mat);
  d.scale.set(scale * 0.86, scale * 0.22, 1);
  d.rotation.x = Math.PI * 0.5;
  d.rotation.z = -Math.PI * 0.25;
  g.add(a, b, c, d);
  g.userData.starMat = mat;
  g.userData.baseScale = 1.0;
  return disableShadows(g);
}

export function buildImpactDebrisMesh(kind = 'ricochet_spark') {
  let mesh;
  if (kind === 'blood') {
    mesh = new THREE.Mesh(GEO.bloodDrop, MAT.bloodFresh);
    mesh.scale.setScalar(0.068);
  } else if (kind === 'blood_heavy') {
    mesh = new THREE.Mesh(GEO.bloodDrop, MAT.bloodBright);
    mesh.scale.setScalar(0.092);
  } else if (kind === 'armor_shard') {
    mesh = new THREE.Mesh(GEO.armorShard, MAT.armorPlate);
  } else if (kind === 'wood_splinter') {
    mesh = new THREE.Mesh(GEO.woodSplinter, MAT.woodSplinter);
  } else if (kind === 'concrete_chip') {
    mesh = new THREE.Mesh(GEO.concreteChip, MAT.concreteChip);
  } else if (kind === 'sand_clod') {
    mesh = new THREE.Mesh(GEO.sandClod, MAT.sandClod);
  } else if (kind === 'shield_spark') {
    mesh = new THREE.Mesh(GEO.ricochetStreak, MAT.shieldSpark);
  } else if (kind === 'crit_diamond') {
    mesh = new THREE.Mesh(GEO.critDiamond, MAT.critGold);
  } else {
    mesh = new THREE.Mesh(GEO.ricochetStreak, MAT.ricochetHot);
  }
  return disableShadows(mesh);
}

export function buildGroundSplatterMesh(kind = 'blood', radius = 0.35) {
  let color = 0x5c0a12;
  let opacity = 0.62;
  if (kind === 'blood_kill') {
    color = 0x4b080e;
    opacity = 0.72;
  } else if (kind === 'scorch') {
    color = 0x161a20;
    opacity = 0.58;
  } else if (kind === 'wood_scatter') {
    color = 0x8d6336;
    opacity = 0.56;
  } else if (kind === 'armor_dust') {
    color = 0x38bdf8;
    opacity = 0.42;
  }
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(GEO.splatterBlob, mat);
  mesh.scale.set(radius, 1, radius * (0.78 + Math.random() * 0.45));
  mesh.userData.baseOpacity = opacity;
  return disableShadows(mesh);
}
