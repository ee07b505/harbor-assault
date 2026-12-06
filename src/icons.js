// 矢量武器剪影、弹药口径与 24 项全彩战术强化图标库（零文字占位符）
export {
  WEAPON_SILHOUETTES,
  getWeaponSilhouette,
  AMMO_ICONS,
  HUD_ICONS,
  MISSION_ICONS,
  UPGRADE_ICONS,
  getUpgradeIcon,
} from './pobgIcons.js';

export function renderStatBars(stats) {
  const mk = (label, val) => {
    const segs = Array.from({ length: 5 }, (_, i) => `<i class="${i < val ? 'on' : ''}"></i>`).join('');
    return `<span class="sbar"><em>${label}</em><b>${segs}</b></span>`;
  };
  return `${mk('威力', stats.power)}${mk('射速', stats.rate)}${mk('装填', stats.reload)}`;
}
