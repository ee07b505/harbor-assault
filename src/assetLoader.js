// 统一 3D GLB 与 AI PBR 纹理资源预加载器（骨架克隆、尺寸归一化、防塑料粗糙度强制校准）
import * as THREE from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import * as SkeletonUtils from '../vendor/SkeletonUtils.js';

const MODEL_PATHS = {
  soldier: './assets/models/soldier.glb',
  barrel_fuel: './assets/models/barrel_fuel.glb',
  ammo_box: './assets/models/ammo_box.glb',
  wooden_crate: './assets/models/wooden_crate.glb',
  warehouse_rack: './assets/models/warehouse_rack.glb',
  propane_tank: './assets/models/propane_tank.glb',
  sandbag: './assets/models/sandbag.glb',
  crowbar: './assets/models/crowbar.glb',
  // CC0 写实 3D 枪械精模（均原生朝 +Z，适配双手解析 IK 握把锚点）
  weapon_pistol: './assets/models/weapon_pistol.glb',
  weapon_sawedoff: './assets/models/weapon_sawedoff.glb',
  weapon_shotgun: './assets/models/weapon_shotgun.glb',
  weapon_smg: './assets/models/weapon_smg.glb',
  weapon_rifle: './assets/models/weapon_rifle.glb',
  weapon_dmr: './assets/models/weapon_dmr.glb',
  weapon_sniper: './assets/models/weapon_sniper.glb',
  weapon_lmg: './assets/models/weapon_lmg.glb',
  weapon_launcher: './assets/models/weapon_launcher.glb',
  // Boss「铁锚统领」重型海港机械外骨骼精模部件
  boss_gatling: './assets/models/boss_gatling.glb',
  boss_head: './assets/models/boss_head.glb',
  boss_torso: './assets/models/boss_torso.glb',
};

const TEXTURE_NAMES = [
  'yard_asphalt',
  'fuel_pier',
  'warehouse_floor',
  'container_steel',
  'wood_crate',
  'seawall',
  'industrial_plate',
];

export class HarborAssetBank {
  constructor() {
    this.models = {};
    this.textures = {};
    this.bumps = {};
    this.ready = false;
  }

  async loadAll(renderer = null) {
    const gltfLoader = new GLTFLoader();
    const texLoader = new THREE.TextureLoader();
    const maxAniso = renderer ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 2;

    const modelJobs = Object.entries(MODEL_PATHS).map(([key, url]) =>
      new Promise(resolve => {
        gltfLoader.load(
          url,
          gltf => {
            this.models[key] = gltf;
            resolve();
          },
          undefined,
          () => resolve()
        );
      })
    );

    const texJobs = [];
    for (const name of TEXTURE_NAMES) {
      texJobs.push(new Promise(resolve => {
        texLoader.load(
          `./assets/textures/${name}.jpg`,
          tex => {
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
            tex.anisotropy = maxAniso;
            this.textures[name] = tex;
            resolve();
          },
          undefined,
          () => resolve()
        );
      }));
      texJobs.push(new Promise(resolve => {
        texLoader.load(
          `./assets/textures/${name}_bump.jpg`,
          tex => {
            tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
            tex.anisotropy = maxAniso;
            this.bumps[name] = tex;
            resolve();
          },
          undefined,
          () => resolve()
        );
      }));
    }

    await Promise.all([...modelJobs, ...texJobs]);
    this.ready = true;
    return this;
  }

  hasModel(key) {
    return Boolean(this.models[key]?.scene);
  }

  // 克隆并归一化静态 CC0 道具模型（XZ 居中、底部严格贴合 y=0、强制哑光/缎面材质防塑料反光）
  cloneProp(key, targetHeight, opts = {}) {
    const gltf = this.models[key];
    if (!gltf?.scene) return null;

    const clone = gltf.scene.clone(true);
    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const h = Math.max(0.001, size.y);
    const s = targetHeight / h;
    clone.scale.multiplyScalar(s);

    // 重新测量缩放后的包围盒以便精确接地
    const wrap = new THREE.Group();
    wrap.add(clone);
    wrap.updateMatrixWorld(true);
    const box2 = new THREE.Box3().setFromObject(clone);
    const c2 = new THREE.Vector3();
    box2.getCenter(c2);
    clone.position.x -= c2.x;
    clone.position.z -= c2.z;
    clone.position.y -= box2.min.y;

    const minRough = opts.minRoughness ?? 0.64;
    const tint = opts.tintHex != null ? new THREE.Color(opts.tintHex) : null;
    const boost = opts.colorBoost ?? 1.0;
    clone.traverse(child => {
      if (!child.isMesh) return;
      child.castShadow = opts.castShadow !== false;
      child.receiveShadow = opts.receiveShadow !== false;
      if (child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        const cloned = mats.map(m => {
          const nm = m.clone();
          if (opts.stripMap) nm.map = null;
          if (typeof nm.roughness === 'number') nm.roughness = Math.max(minRough, nm.roughness);
          if (typeof nm.metalness === 'number' && opts.maxMetalness != null) {
            nm.metalness = Math.min(opts.maxMetalness, nm.metalness);
          }
          if (tint && nm.color) {
            if (opts.stripMap) nm.color.copy(tint);
            else nm.color.multiply(tint);
          }
          if (boost !== 1.0 && nm.color) nm.color.multiplyScalar(boost);
          if (opts.emissiveHex != null && nm.emissive) {
            nm.emissive.setHex(opts.emissiveHex);
            nm.emissiveIntensity = opts.emissiveIntensity ?? 0.2;
          }
          nm.needsUpdate = true;
          return nm;
        });
        child.material = Array.isArray(child.material) ? cloned : cloned[0];
      }
    });
    return wrap;
  }

  // 克隆并归一化 CC0 枪械 GLB：沿 +Z 对齐总长、锚定握把至 (0, yOffset, rearOffset)，保持精准枪口坐标
  cloneWeapon(key, targetLength = 0.92, opts = {}) {
    const gltf = this.models[key];
    if (!gltf?.scene) return null;

    const clone = gltf.scene.clone(true);
    clone.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    box.getSize(size);
    const curLen = Math.max(0.01, size.z);
    const s = targetLength / curLen;
    clone.scale.multiplyScalar(s);

    const wrap = new THREE.Group();
    wrap.add(clone);
    wrap.updateMatrixWorld(true);
    const box2 = new THREE.Box3().setFromObject(clone);
    const c2 = new THREE.Vector3();
    box2.getCenter(c2);
    const rearOffset = opts.rearOffset ?? -0.14;
    const yOffset = opts.yOffset ?? 0.035;
    clone.position.x -= c2.x;
    clone.position.y += yOffset - c2.y;
    clone.position.z += rearOffset - box2.min.z;

    const tint = opts.tintHex != null ? new THREE.Color(opts.tintHex) : null;
    const boost = opts.colorBoost ?? 1.25;
    clone.traverse(child => {
      if (!child.isMesh) return;
      child.castShadow = opts.castShadow !== false;
      child.receiveShadow = false;
      if (child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        const cloned = mats.map(m => {
          const nm = m.clone();
          if (typeof nm.roughness === 'number') nm.roughness = Math.max(0.34, Math.min(0.78, nm.roughness));
          if (typeof nm.metalness === 'number') nm.metalness = Math.min(0.78, nm.metalness);
          if (tint && nm.color) nm.color.lerp(tint, opts.tintStrength ?? 0.34);
          if (boost !== 1.0 && nm.color) nm.color.multiplyScalar(boost);
          nm.needsUpdate = true;
          return nm;
        });
        child.material = Array.isArray(child.material) ? cloned : cloned[0];
      }
    });
    return wrap;
  }

  // 克隆 Boss 重装外骨骼部件，并收集可高速自转的加特林枪管节点
  cloneBossPart(key, targetHeight = 1.0, opts = {}) {
    const wrap = this.cloneProp(key, targetHeight, {
      minRoughness: 0.38,
      maxMetalness: 0.78,
      colorBoost: opts.colorBoost ?? 1.22,
      ...opts,
    });
    if (!wrap) return null;
    const rotors = [];
    wrap.traverse(ch => {
      if (ch.name && ch.name.toLowerCase().includes('rotor')) rotors.push(ch);
    });
    wrap.userData.rotors = rotors;
    return wrap;
  }

  // 克隆带 49 节 Mixamo 骨架与 Idle/Walk/Run 动画的写实战术士兵
  cloneSoldier({ tintHex = 0x7a96b2, visorHex = 0x7dd3fc, visorEmissive = 1.4, targetHeight = 1.82 } = {}) {
    const gltf = this.models.soldier;
    if (!gltf?.scene) return null;

    const model = SkeletonUtils.clone(gltf.scene);
    // Three.js Soldier.glb 默认面向 -Z，旋转 180° 与游戏 +Z 正前向完全一致
    model.rotation.y = Math.PI;
    model.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    box.getSize(size);
    const curH = Math.max(0.1, size.y);
    const scale = targetHeight / curH;
    model.scale.multiplyScalar(scale);

    model.updateMatrixWorld(true);
    const box2 = new THREE.Box3().setFromObject(model);
    model.position.y -= box2.min.y;

    const bodyMats = [];
    let visorMat = null;
    const bones = {};

    model.traverse(obj => {
      if (obj.isBone) {
        const clean = obj.name.replace(/^mixamorig:?/, '');
        bones[clean] = obj;
      }
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false; // 避免骨骼动画位移导致错误视锥剔除
        if (obj.material) {
          const nm = obj.material.clone();
          const matName = (nm.name || obj.name || '').toLowerCase();
          if (matName.includes('visor')) {
            nm.color.setHex(visorHex);
            nm.emissive.setHex(visorHex);
            nm.emissiveIntensity = visorEmissive;
            nm.roughness = 0.16;
            nm.metalness = 0.35;
            visorMat = nm;
          } else {
            // 适度补偿 Soldier.glb 偏暗原贴图：保留军工哑光立体明暗，同时保证俯视角下兵种色相分明
            nm.color.setHex(tintHex).multiplyScalar(1.58);
            nm.roughness = 0.74;
            nm.metalness = 0.14;
            nm.emissive.setHex(tintHex);
            nm.emissiveIntensity = 0.09;
            nm.userData = nm.userData || {};
            nm.userData.baseEmissiveHex = tintHex;
            nm.userData.baseEmissiveIntensity = 0.09;
            bodyMats.push(nm);
          }
          obj.material = nm;
        }
      }
    });

    const mixer = new THREE.AnimationMixer(model);
    const actions = {};
    for (const clip of gltf.animations || []) {
      actions[clip.name] = mixer.clipAction(clip);
    }
    if (actions.Idle) {
      actions.Idle.play();
    }

    return { model, mixer, actions, bones, bodyMats, visorMat, scale };
  }
}
