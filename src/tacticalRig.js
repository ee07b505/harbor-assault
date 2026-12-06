// 海港突击 · HARBOR ASSAULT — 49 节 Mixamo 骨骼 3D 协调姿态叠加、精确脚底贴地与 100% 双臂解析 IK
// 核心设计：
// 1. 全部骨骼旋转基于角色局部空间轴(+X=左, +Y=上, +Z=前)转换到骨骼父空间，彻底免疫 Mixamo 骨骼轴向翻转；
// 2. 零 rollPivot.scale 畸变，自动采样脚踝高度贴地接地（绝不下陷地面或悬空）；
// 3. 同步背包/信标/天线刚性跟随 Spine2 胸骨（翻越/滑铲/深蹲绝不脱背飘浮）；
// 4. 任何姿态变化后均以 1.0 权重(Quaternion.slerp)重解双臂 2-Bone IK，保证双手始终紧锁枪把与护木/沙袋顶面。
import * as THREE from '../vendor/three.module.min.js';

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vPole = new THREE.Vector3();
const _vBend = new THREE.Vector3();
const _vElbow = new THREE.Vector3();
const _vCur = new THREE.Vector3();
const _vDes = new THREE.Vector3();
const _vAxisWorld = new THREE.Vector3();
const _vTmp = new THREE.Vector3();
const _vChestNow = new THREE.Vector3();
const _vChestDelta = new THREE.Vector3();
const _qChar = new THREE.Quaternion();
const _qCharInv = new THREE.Quaternion();
const _qWorld = new THREE.Quaternion();
const _qParent = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qTarget = new THREE.Quaternion();
const _qSpineNow = new THREE.Quaternion();
const _qSpineDelta = new THREE.Quaternion();
const _wTarget = new THREE.Vector3();
const _wPole = new THREE.Vector3();

const CHAR_X = new THREE.Vector3(1, 0, 0); // +X = 士兵左侧（绕+X正旋：脊柱前倾 / 大腿后摆）
const CHAR_Y = new THREE.Vector3(0, 1, 0); // +Y = 竖直向上（绕+Y正旋：朝士兵左侧转向）
const CHAR_Z = new THREE.Vector3(0, 0, 1); // +Z = 士兵正前（绕+Z正旋：上身向右倾 / 腿向左外摆）

const GRIP_TABLE = {
  pistol: { mount: [-0.04, 1.27, 0.25], rightGrip: [0.0, -0.04, 0.06], leftGrip: [0.045, -0.05, 0.08], blade: -0.14, isPistol: true },
  sawedoff: { mount: [-0.11, 1.23, 0.14], rightGrip: [0.0, -0.03, 0.06], leftGrip: [0.02, -0.02, 0.34], blade: -0.32 },
  shotgun: { mount: [-0.11, 1.23, 0.13], rightGrip: [0.0, -0.03, 0.06], leftGrip: [0.02, -0.02, 0.36], blade: -0.34 },
  crossbow: { mount: [-0.10, 1.23, 0.14], rightGrip: [0.0, -0.02, 0.08], leftGrip: [0.02, -0.01, 0.35], blade: -0.30 },
  smg: { mount: [-0.10, 1.24, 0.16], rightGrip: [0.0, -0.04, 0.06], leftGrip: [0.02, -0.03, 0.31], blade: -0.28 },
  rifle: { mount: [-0.11, 1.23, 0.13], rightGrip: [0.0, -0.04, 0.06], leftGrip: [0.02, -0.01, 0.36], blade: -0.34 },
  sniper: { mount: [-0.11, 1.23, 0.13], rightGrip: [0.0, -0.03, 0.06], leftGrip: [0.02, -0.01, 0.37], blade: -0.34 },
  lmg: { mount: [-0.12, 1.19, 0.14], rightGrip: [0.0, -0.04, 0.06], leftGrip: [0.04, -0.02, 0.36], blade: -0.34 },
  crowbar: { mount: [-0.18, 1.15, 0.18], rightGrip: [0.0, 0.0, 0.04], leftGrip: null, blade: -0.18 },
};

/** 绕角色局部空间指定轴旋转任意骨骼，100% 免疫 Mixamo 骨骼局部轴向反转 */
function rotateBoneInCharSpace(bone, rollPivot, charAxis, angle) {
  if (!bone || !bone.parent || Math.abs(angle) < 0.001) return;
  rollPivot.getWorldQuaternion(_qChar);
  _vAxisWorld.copy(charAxis).applyQuaternion(_qChar).normalize();
  _qDelta.setFromAxisAngle(_vAxisWorld, angle);
  bone.getWorldQuaternion(_qWorld);
  _qWorld.premultiply(_qDelta);
  bone.parent.getWorldQuaternion(_qParent).invert();
  _qTarget.copy(_qParent).multiply(_qWorld);
  bone.quaternion.slerp(_qTarget, 1.0);
  bone.updateMatrixWorld(true);
}

/** 2 节解析手臂 IK（全四元数 slerp 锁定，保证手掌精准贴合枪把/护木/沙袋顶面） */
function solveTwoBoneIK(upperBone, lowerBone, endBone, targetWorld, poleWorld, blend = 1.0) {
  if (!upperBone || !lowerBone || !endBone || !upperBone.parent || !lowerBone.parent) return;
  const alpha = Math.max(0, Math.min(1, blend));
  if (alpha < 0.01) return;

  upperBone.updateMatrixWorld(true);
  upperBone.getWorldPosition(_pA);
  lowerBone.getWorldPosition(_pB);
  endBone.getWorldPosition(_pC);

  const l1 = _pA.distanceTo(_pB);
  const l2 = _pB.distanceTo(_pC);
  if (l1 < 0.001 || l2 < 0.001) return;

  _vDir.subVectors(targetWorld, _pA);
  const rawDist = _vDir.length();
  if (rawDist < 0.0005) return;
  const minD = Math.abs(l1 - l2) + 0.015;
  const maxD = (l1 + l2) * 0.992;
  const d = Math.max(minD, Math.min(maxD, rawDist));
  _vDir.divideScalar(rawDist);

  const proj = (l1 * l1 + d * d - l2 * l2) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - proj * proj));

  _vPole.subVectors(poleWorld, _pA);
  const dot = _vPole.dot(_vDir);
  _vBend.copy(_vPole).addScaledVector(_vDir, -dot);
  if (_vBend.lengthSq() < 1e-6) {
    _vBend.set(0, -1, 0).addScaledVector(_vDir, _vDir.y);
  }
  _vBend.normalize();

  _vElbow.copy(_pA).addScaledVector(_vDir, proj).addScaledVector(_vBend, h);

  _vCur.subVectors(_pB, _pA).normalize();
  _vDes.subVectors(_vElbow, _pA).normalize();
  _qDelta.setFromUnitVectors(_vCur, _vDes);
  upperBone.getWorldQuaternion(_qWorld);
  _qWorld.premultiply(_qDelta);
  upperBone.parent.getWorldQuaternion(_qParent).invert();
  _qTarget.copy(_qParent).multiply(_qWorld);
  upperBone.quaternion.slerp(_qTarget, alpha);
  upperBone.updateMatrixWorld(true);

  lowerBone.getWorldPosition(_pB);
  endBone.getWorldPosition(_pC);
  _vCur.subVectors(_pC, _pB).normalize();
  _vDes.subVectors(targetWorld, _pB).normalize();
  _qDelta.setFromUnitVectors(_vCur, _vDes);
  lowerBone.getWorldQuaternion(_qWorld);
  _qWorld.premultiply(_qDelta);
  lowerBone.parent.getWorldQuaternion(_qParent).invert();
  _qTarget.copy(_qParent).multiply(_qWorld);
  lowerBone.quaternion.slerp(_qTarget, alpha);
  lowerBone.updateMatrixWorld(true);
}

/** 懒索引 49 节 Mixamo 骨骼 + 记录背包 3 件静态部件初始偏移，零侵入 models.js */
export function ensureSoldierRigMeta(pv) {
  if (!pv || !pv.bodyPivot) return null;
  if (pv._tacticalMeta && pv._tacticalMeta.owner === pv.bodyPivot) {
    return pv._tacticalMeta;
  }
  const bones = {};
  let count = 0;
  pv.bodyPivot.traverse(obj => {
    if (obj.isBone) {
      const clean = obj.name.replace(/^mixamorig:?/, '');
      bones[clean] = obj;
      count++;
    }
  });
  const backpack = [];
  for (const ch of pv.bodyPivot.children) {
    if (ch.isMesh) {
      backpack.push({
        mesh: ch,
        basePos: ch.position.clone(),
        baseQuat: ch.quaternion.clone(),
      });
    }
  }
  pv._tacticalMeta = {
    owner: pv.bodyPivot,
    bones: count > 0 ? bones : null,
    backpack,
    restFootY: null,
    restChestPos: null,
    restSpineQuatInv: null,
    backpackDirty: false,
  };
  return pv._tacticalMeta;
}

function captureNeutralBaseline(pv, meta) {
  const bones = meta.bones;
  if (!bones || !bones.Spine2) return;
  pv.root.updateMatrixWorld(true);

  // 记录站立时最低脚踝/脚尖高度
  const footNodes = [bones.LeftFoot, bones.RightFoot, bones.LeftToeBase, bones.RightToeBase].filter(Boolean);
  if (footNodes.length > 0 && meta.restFootY === null) {
    let minY = Infinity;
    for (const fn of footNodes) {
      fn.getWorldPosition(_vTmp);
      pv.root.worldToLocal(_vTmp);
      if (_vTmp.y < minY) minY = _vTmp.y;
    }
    if (Number.isFinite(minY)) meta.restFootY = minY;
  }

  // 记录站立时胸骨 Spine2 在 rollPivot 局部空间中的基准位姿
  if (meta.restChestPos === null) {
    bones.Spine2.getWorldPosition(_vTmp);
    pv.bodyPivot.worldToLocal(_vTmp);
    meta.restChestPos = _vTmp.clone();

    pv.bodyPivot.getWorldQuaternion(_qCharInv).invert();
    bones.Spine2.getWorldQuaternion(_qWorld);
    meta.restSpineQuatInv = _qCharInv.clone().multiply(_qWorld).invert();
  }
}

function syncBackpackToSpine(pv, meta, restoreOnly = false) {
  if (!meta.backpack.length) return;
  if (restoreOnly) {
    if (!meta.backpackDirty) return;
    for (const item of meta.backpack) {
      item.mesh.position.copy(item.basePos);
      item.mesh.quaternion.slerp(item.baseQuat, 1.0);
    }
    meta.backpackDirty = false;
    return;
  }
  const bones = meta.bones;
  if (!bones?.Spine2 || !meta.restChestPos || !meta.restSpineQuatInv) return;

  pv.bodyPivot.updateMatrixWorld(true);
  bones.Spine2.getWorldPosition(_vChestNow);
  pv.bodyPivot.worldToLocal(_vChestNow);

  pv.bodyPivot.getWorldQuaternion(_qCharInv).invert();
  bones.Spine2.getWorldQuaternion(_qSpineNow);
  _qSpineNow.premultiply(_qCharInv);
  _qSpineDelta.copy(_qSpineNow).multiply(meta.restSpineQuatInv);

  for (const item of meta.backpack) {
    _vTmp.subVectors(item.basePos, meta.restChestPos).applyQuaternion(_qSpineDelta).add(_vChestNow);
    item.mesh.position.copy(_vTmp);
    _qTarget.copy(_qSpineDelta).multiply(item.baseQuat);
    item.mesh.quaternion.slerp(_qTarget, 1.0);
  }
  meta.backpackDirty = true;
}

/** 测量最低脚踝高度并自动接地，保证靴底贴地既不下陷也不悬空 */
function applyFootGrounding(pv, meta, minPelvisY = 0.28) {
  const bones = meta.bones;
  if (!bones) return;
  pv.root.updateMatrixWorld(true);

  const footNodes = [bones.LeftFoot, bones.RightFoot, bones.LeftToeBase, bones.RightToeBase].filter(Boolean);
  if (footNodes.length === 0) return;

  let minFootY = Infinity;
  for (const fn of footNodes) {
    fn.getWorldPosition(_vTmp);
    pv.root.worldToLocal(_vTmp);
    if (_vTmp.y < minFootY) minFootY = _vTmp.y;
  }
  if (!Number.isFinite(minFootY)) return;

  const restY = meta.restFootY ?? 0.10;
  let shiftY = restY - minFootY;

  if (bones.Hips) {
    bones.Hips.getWorldPosition(_vTmp);
    pv.root.worldToLocal(_vTmp);
    if (_vTmp.y + shiftY < minPelvisY) {
      shiftY = minPelvisY - _vTmp.y;
    }
  }
  pv.bodyPivot.position.y += Math.max(-0.56, Math.min(0.24, shiftY));
  pv.root.updateMatrixWorld(true);
}

/**
 * 在原版 models.js updateAnim 之后同帧叠加协调的 3D 战术动作与 100% 锁定双臂 IK。
 */
export function applyTacticalRigOverlay(pv, p, weaponType) {
  if (!pv || !pv.root || !pv.bodyPivot || !p) return;
  const meta = ensureSoldierRigMeta(pv);
  if (!meta) return;

  if (p.action === 'DEAD' || p.action === 'ROLLING') {
    syncBackpackToSpine(pv, meta, true);
    return;
  }

  const rollPivot = pv.bodyPivot;
  const weaponMount = pv.weaponMount;
  const bones = meta.bones;
  const grip = GRIP_TABLE[weaponType] || GRIP_TABLE.rifle;

  const isVaulting = p.action === 'VAULTING';
  const isSliding = p.action === 'SLIDING';
  const coverBlend = p.coverBlend || 0;
  const crouchBlend = p.crouchBlend || 0;
  const slideBlend = p.slideBlend || 0;
  const peekProg = p.peekProgress || 0;
  const weaponTuck = p.weaponTuck || 0;
  const leanBank = p.leanBank || 0;
  const glanceYaw = p.glanceYaw || 0;
  const blindLob = (p.blindLobTimer || 0) > 0 ? Math.sin(Math.min(1, p.blindLobTimer / 0.26) * Math.PI) : 0;

  const needsPose =
    isVaulting ||
    isSliding ||
    coverBlend > 0.015 ||
    crouchBlend > 0.015 ||
    slideBlend > 0.015 ||
    peekProg > 0.015 ||
    weaponTuck > 0.02 ||
    Math.abs(leanBank) > 0.008 ||
    Math.abs(glanceYaw) > 0.01 ||
    blindLob > 0.01;

  if (!needsPose) {
    captureNeutralBaseline(pv, meta);
    syncBackpackToSpine(pv, meta, true);
    return;
  }

  // 若尚未采样中性基准，先兜底记录一次
  if (meta.restChestPos === null && bones) {
    captureNeutralBaseline(pv, meta);
  }

  // 永不压扁人物比例！
  rollPivot.scale.set(1, 1, 1);
  rollPivot.position.set(0, 0, 0);
  rollPivot.rotation.set(0, 0, 0);

  const bodyYaw = p.bodyVisualYaw != null ? p.bodyVisualYaw : p.yaw;
  pv.root.rotation.y = bodyYaw;
  pv.root.updateMatrixWorld(true);

  let relAimYaw = 0;
  if (slideBlend > 0.04) {
    const diff = ((p.yaw - bodyYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    relAimYaw = Math.max(-2.05, Math.min(2.05, diff));
  }

  // === 1. 躯干、腿部与头部协调骨骼姿态（全部在角色局部空间旋转） ===
  if (bones) {
    if (isVaulting) {
      // 单手撑越沙袋：标准侧身跨栏姿态（身体前倾+微侧倾，双腿收起向右摆越沙袋）
      const vp = Math.max(0, Math.min(1, 1 - p.vaultTimer / Math.max(0.01, p.vaultDuration)));
      const arc = Math.sin(vp * Math.PI);
      rollPivot.position.set(0, -0.08 * arc, 0.06 * arc);
      rotateBoneInCharSpace(bones.Spine, rollPivot, CHAR_X, 0.24 * arc);
      rotateBoneInCharSpace(bones.Spine1, rollPivot, CHAR_X, 0.24 * arc);
      rotateBoneInCharSpace(bones.Spine1, rollPivot, CHAR_Z, 0.28 * arc);
      rotateBoneInCharSpace(bones.Spine2, rollPivot, CHAR_Y, -grip.blade * 0.65 * arc);

      rotateBoneInCharSpace(bones.LeftUpLeg, rollPivot, CHAR_X, -1.12 * arc);
      rotateBoneInCharSpace(bones.LeftUpLeg, rollPivot, CHAR_Z, -0.36 * arc);
      rotateBoneInCharSpace(bones.LeftLeg, rollPivot, CHAR_X, 1.38 * arc);

      rotateBoneInCharSpace(bones.RightUpLeg, rollPivot, CHAR_X, -0.92 * arc);
      rotateBoneInCharSpace(bones.RightUpLeg, rollPivot, CHAR_Z, -0.52 * arc);
      rotateBoneInCharSpace(bones.RightLeg, rollPivot, CHAR_X, 1.24 * arc);
    } else if (slideBlend > 0.04) {
      // 360° 战术滑铲：前腿伸直贴地前滑 + 后腿外展屈膝折收 + 上身顺滑后仰 + 四节脊柱自然分摊 360° 瞄准扭腰
      const s = slideBlend;
      rotateBoneInCharSpace(bones.LeftUpLeg, rollPivot, CHAR_X, -1.24 * s);
      rotateBoneInCharSpace(bones.LeftUpLeg, rollPivot, CHAR_Z, 0.10 * s);
      rotateBoneInCharSpace(bones.LeftLeg, rollPivot, CHAR_X, 0.22 * s);
      rotateBoneInCharSpace(bones.LeftFoot, rollPivot, CHAR_X, 0.25 * s);

      rotateBoneInCharSpace(bones.RightUpLeg, rollPivot, CHAR_X, -0.52 * s);
      rotateBoneInCharSpace(bones.RightUpLeg, rollPivot, CHAR_Z, -0.52 * s);
      rotateBoneInCharSpace(bones.RightLeg, rollPivot, CHAR_X, 1.56 * s);

      // 上身后仰抵消高速重心 + 四节柔顺扭腰
      rotateBoneInCharSpace(bones.Spine, rollPivot, CHAR_X, -0.22 * s);
      rotateBoneInCharSpace(bones.Spine1, rollPivot, CHAR_X, -0.20 * s);

      rotateBoneInCharSpace(bones.Spine, rollPivot, CHAR_Y, relAimYaw * s * 0.20);
      rotateBoneInCharSpace(bones.Spine1, rollPivot, CHAR_Y, relAimYaw * s * 0.30);
      rotateBoneInCharSpace(bones.Spine2, rollPivot, CHAR_Y, relAimYaw * s * 0.35);
      rotateBoneInCharSpace(bones.Neck, rollPivot, CHAR_Y, relAimYaw * s * 0.15);

      applyFootGrounding(pv, meta, 0.32);
    } else {
      // 背身贴墙 / 墙角探头 / 沙袋半跪低姿掩蔽
      const isLow = p.coverKind === 'low';
      const shimmyBob = Math.abs(p.shimmySpeed || 0) > 0.12 ? Math.sin((p.walkCycle || 0) * 1.3) * 0.024 : 0;
      rollPivot.position.set(
        blindLob * (p.cornerSide || 1) * 0.20,
        shimmyBob,
        -0.08 * coverBlend + 0.05 * peekProg
      );

      // 1) 腿部协调弯曲（矮掩体深度战斗半跪；高掩体贴墙微屈膝低重心）
      if (isLow && crouchBlend > 0.05) {
        const c = crouchBlend;
        // 左腿前踏屈膝、右腿后跪支撑（标准单膝低姿射击预备）
        rotateBoneInCharSpace(bones.LeftUpLeg, rollPivot, CHAR_X, -1.04 * c);
        rotateBoneInCharSpace(bones.LeftUpLeg, rollPivot, CHAR_Z, 0.09 * c);
        rotateBoneInCharSpace(bones.LeftLeg, rollPivot, CHAR_X, 1.24 * c);
        rotateBoneInCharSpace(bones.LeftFoot, rollPivot, CHAR_X, -0.20 * c);

        rotateBoneInCharSpace(bones.RightUpLeg, rollPivot, CHAR_X, 0.16 * c);
        rotateBoneInCharSpace(bones.RightUpLeg, rollPivot, CHAR_Z, -0.10 * c);
        rotateBoneInCharSpace(bones.RightLeg, rollPivot, CHAR_X, 1.36 * c);
        rotateBoneInCharSpace(bones.RightFoot, rollPivot, CHAR_X, -0.18 * c);

        // 上身微前倾隐蔽于沙袋后缘下方
        rotateBoneInCharSpace(bones.Spine, rollPivot, CHAR_X, 0.14 * c);
        rotateBoneInCharSpace(bones.Spine1, rollPivot, CHAR_X, 0.12 * c);
      } else if (coverBlend > 0.05 || peekProg > 0.05) {
        const w = Math.max(coverBlend, peekProg * 0.55);
        // 贴墙/闪身运动型宽步微屈膝（绝不僵直如木偶）
        rotateBoneInCharSpace(bones.LeftUpLeg, rollPivot, CHAR_X, -0.32 * w);
        rotateBoneInCharSpace(bones.LeftUpLeg, rollPivot, CHAR_Z, 0.08 * w);
        rotateBoneInCharSpace(bones.LeftLeg, rollPivot, CHAR_X, 0.54 * w);
        rotateBoneInCharSpace(bones.LeftFoot, rollPivot, CHAR_X, -0.22 * w);

        rotateBoneInCharSpace(bones.RightUpLeg, rollPivot, CHAR_X, -0.24 * w);
        rotateBoneInCharSpace(bones.RightUpLeg, rollPivot, CHAR_Z, -0.08 * w);
        rotateBoneInCharSpace(bones.RightLeg, rollPivot, CHAR_X, 0.44 * w);
        rotateBoneInCharSpace(bones.RightFoot, rollPivot, CHAR_X, -0.20 * w);
      }

      // 2) 贴墙时展平双肩紧贴墙面（抵消原版持枪侧身角）
      if (coverBlend > 0.02) {
        const cancelBlade = -grip.blade * coverBlend * 0.90;
        rotateBoneInCharSpace(bones.Spine2, rollPivot, CHAR_Y, cancelBlade);
        if (bones.Neck) {
          rotateBoneInCharSpace(bones.Neck, rollPivot, CHAR_Y, -cancelBlade * 0.85);
        }
        // 背部微靠贴实集装箱壁
        rotateBoneInCharSpace(bones.Spine, rollPivot, CHAR_X, -0.07 * coverBlend);
      }

      // 3) CQB 墙角闪身外倾 + 拐角盲投探肩
      const totalLeanZ = leanBank - blindLob * (p.cornerSide || 1) * 0.24;
      if (Math.abs(totalLeanZ) > 0.005) {
        rotateBoneInCharSpace(bones.Spine1, rollPivot, CHAR_Z, totalLeanZ * 0.45);
        rotateBoneInCharSpace(bones.Spine2, rollPivot, CHAR_Z, totalLeanZ * 0.55);
      }
      if (peekProg > 0.02) {
        rotateBoneInCharSpace(bones.Spine1, rollPivot, CHAR_X, 0.11 * peekProg);
      }

      // 4) 墙角待机颈/头自然转望空旷拐角方向
      if (Math.abs(glanceYaw) > 0.01) {
        rotateBoneInCharSpace(bones.Neck, rollPivot, CHAR_Y, glanceYaw * 0.55);
        rotateBoneInCharSpace(bones.Head, rollPivot, CHAR_Y, glanceYaw * 0.45);
      }

      applyFootGrounding(pv, meta, 0.34);
    }
  }

  // === 2. 同步背部战术包、识别灯条与天线，彻底消除浮空脱背 ===
  syncBackpackToSpine(pv, meta, false);

  // === 3. 武器随胸骨协同定位 + 100% 锁定双臂 2-Bone IK ===
  if (weaponMount && !p.reloading && (p.meleeTimer || 0) <= 0) {
    pv.root.updateMatrixWorld(true);
    const [mx, my, mz] = grip.mount;
    const kick = Math.min(0.12, (p.recoilKick || 0) * 0.11);

    // 读取实时胸骨相对站立时的位移增量，让武器严格跟随蹲伏/后仰/侧倾移动！
    _vChestDelta.set(0, 0, 0);
    if (bones?.Spine2 && meta.restChestPos) {
      bones.Spine2.getWorldPosition(_vChestNow);
      rollPivot.worldToLocal(_vChestNow);
      _vChestDelta.subVectors(_vChestNow, meta.restChestPos);
    }

    if (isVaulting) {
      weaponMount.position.set(
        -0.25 + _vChestDelta.x * 0.7,
        1.06 + _vChestDelta.y * 0.85,
        0.16 + _vChestDelta.z * 0.7
      );
      weaponMount.rotation.set(0.32, -0.25, -0.25);
    } else if (slideBlend > 0.04) {
      // 以当前胸骨为中心按 relAimYaw 旋转持枪挂点，确保 360° 射击枪身永不穿胸
      const baseX = mx;
      const baseZ = mz + 0.08 - kick;
      const cosA = Math.cos(relAimYaw);
      const sinA = Math.sin(relAimYaw);
      const rx = baseX * cosA + baseZ * sinA;
      const rz = -baseX * sinA + baseZ * cosA;
      weaponMount.position.set(
        _vChestNow.x + rx,
        _vChestNow.y + (my - 1.24) - 0.03 * slideBlend,
        _vChestNow.z + rz
      );
      weaponMount.rotation.set(-kick * 1.1, relAimYaw, 0);
    } else {
      // 正常抵肩 vs 高预备贴胸收枪（优雅、自然、双肘紧贴体侧绝不拧麻花）
      const t = Math.max(0, Math.min(1, weaponTuck));
      const tuckX = grip.isPistol ? -0.05 : -0.09;
      const tuckY = grip.isPistol ? 1.24 : 1.18;
      const tuckZ = grip.isPistol ? 0.23 : 0.21;
      const tuckRx = grip.isPistol ? -0.34 : -0.44; // 枪口略微朝上高预备收枪
      const tuckRy = grip.isPistol ? 0.24 : 0.46;   // 枪身自然斜向左侧胸前(+X)
      const tuckRz = grip.isPistol ? -0.08 : -0.14;

      weaponMount.position.set(
        mx + (tuckX - mx) * t + _vChestDelta.x * 0.85,
        my + (tuckY - my) * t + _vChestDelta.y * 0.92,
        mz + (tuckZ - mz) * t + _vChestDelta.z * 0.85 - kick * (1 - t)
      );
      weaponMount.rotation.set(
        (-kick * 1.12) * (1 - t) + tuckRx * t,
        tuckRy * t,
        tuckRz * t + leanBank * 0.65
      );
    }

    // 每次姿态叠加后均以 1.0 权重重解双臂 IK，保证双手丝滑紧锁握把与护木/沙袋顶面！
    if (bones) {
      pv.root.updateMatrixWorld(true);

      // 随滑铲扭腰同步旋转肘部极向量，避免背后开火时肘关节反折
      const poleYaw = slideBlend > 0.04 ? relAimYaw : 0;
      const cosP = Math.cos(poleYaw);
      const sinP = Math.sin(poleYaw);
      const chestX = bones.Spine2 && meta.restChestPos ? _vChestNow.x : 0;
      const chestY = bones.Spine2 && meta.restChestPos ? _vChestNow.y : 1.24;
      const chestZ = bones.Spine2 && meta.restChestPos ? _vChestNow.z : 0;

      // 右手紧锁握把
      const [rgx, rgy, rgz] = grip.rightGrip;
      _wTarget.set(rgx, rgy, rgz);
      weaponMount.localToWorld(_wTarget);
      const rpX = -0.58 * cosP + (-0.36) * sinP;
      const rpZ = -(-0.58) * sinP + (-0.36) * cosP;
      _wPole.set(chestX + rpX, chestY - 0.50, chestZ + rpZ);
      rollPivot.localToWorld(_wPole);
      solveTwoBoneIK(bones.RightArm, bones.RightForeArm, bones.RightHand, _wTarget, _wPole, 1.0);

      // 左手紧锁护木（或撑越时按压沙袋顶面）
      const vp = isVaulting ? Math.max(0, Math.min(1, 1 - p.vaultTimer / Math.max(0.01, p.vaultDuration))) : 0;
      if (isVaulting && vp > 0.06 && vp < 0.80 && p.vaultHandX != null) {
        _wTarget.set(p.vaultHandX, p.vaultHandY ?? 0.90, p.vaultHandZ);
      } else if (grip.leftGrip) {
        const [lgx, lgy, lgz] = grip.leftGrip;
        _wTarget.set(lgx, lgy, lgz);
        weaponMount.localToWorld(_wTarget);
      } else {
        _wTarget.set(chestX + 0.24, chestY - 0.08, chestZ + 0.22);
        rollPivot.localToWorld(_wTarget);
      }
      const lpX = 0.58 * cosP + (-0.22) * sinP;
      const lpZ = -(0.58) * sinP + (-0.22) * cosP;
      _wPole.set(chestX + lpX, chestY - 0.52, chestZ + lpZ);
      rollPivot.localToWorld(_wPole);
      solveTwoBoneIK(bones.LeftArm, bones.LeftForeArm, bones.LeftHand, _wTarget, _wPole, 1.0);
    }
  }
}
