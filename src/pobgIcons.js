// 海港突击 · HARBOR ASSAULT — 原创 POBG 风格简洁战术图标库（纯内联 SVG，零外部图片依赖）

// === 武器剪影（POBG 右下角竖排 5 槽 & 选枪界面横置剪影，64×24 viewBox） ===
export const WEAPON_SILHOUETTES = {
  BasicSawedOff: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M9 17.5l4-5.5 7-1h31v2.6H26v1.6h-5.5l-1.5 2.4h-3.2l1.2-2.4H15l-2.6 4.2z"/>
    <rect x="22" y="7.5" width="32" height="3.2" rx="0.8"/>
    <rect x="24" y="11" width="13" height="2.4" rx="0.6" opacity="0.72"/>
  </svg>`,

  BasicPistol: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M18 6h27c1.1 0 2 .9 2 2v3.6c0 .8-.6 1.4-1.4 1.4H30.5l-1 3.4h-3.8l.9-3.4H24l-2.8 7.5h-5.6l3-9.5H17V7.2c0-.7.5-1.2 1-1.2z"/>
    <rect x="26.5" y="13" width="4.5" height="1.5" rx="0.4" opacity="0.55"/>
    <rect x="44" y="5" width="2.4" height="1.5" rx="0.3"/>
  </svg>`,

  BasicCrossbow: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M8 13.5l5-2.5h33v2.5H24l-4 4.5h-4.5l2.5-3.2H11l-3 1.4z"/>
    <path d="M41 3.5c6 2.5 8 6.5 8 8.7s-2 6.2-8 8.7l-1.8-1.6c4.5-2 6.2-4.8 6.2-7.1s-1.7-5.1-6.2-7.1z"/>
    <line x1="29" y1="12.2" x2="41" y2="4.2" stroke="currentColor" stroke-width="1.3" opacity="0.75"/>
    <line x1="29" y1="12.2" x2="41" y2="20.2" stroke="currentColor" stroke-width="1.3" opacity="0.75"/>
    <polygon points="48,10.2 58,12.2 48,14.2" opacity="0.95"/>
    <rect x="22" y="7.5" width="9" height="2.4" rx="0.7"/>
  </svg>`,

  AK74M: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M4 11.5l9-2h27v2h19v2H40v1.5h-5.5l2.8 6.5-3.8 1-3.2-7.5h-5l-1.8 5.2h-3.6l1.4-5.2H14l-9.5 3.6z"/>
    <path d="M27 7.2h15l2 2.3H27z" opacity="0.82"/>
    <rect x="53" y="8.2" width="2" height="3.4"/>
  </svg>`,

  MP7: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M12 10h6V7.5h24V10h11v2.6H42v1.8h-4.5l-1 4.2h-3l.8-4.2H29l-2 7.2h-4.4l1.8-7.2H18v-1.8h-6z"/>
    <rect x="24" y="5.5" width="9" height="2" rx="0.5"/>
    <rect x="44" y="13.5" width="2.6" height="4.8" rx="0.5" opacity="0.8"/>
  </svg>`,

  M870: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M5 13l9-3.5h45v2.4H33v2.3h-7l-2.4 2.8h-3.4l1.4-2.8H14l-8.5 3.4z"/>
    <rect x="33" y="12" width="16" height="2.8" rx="0.7" opacity="0.82"/>
    <rect x="25" y="8" width="10" height="1.8" rx="0.4"/>
  </svg>`,

  M24: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M3 13l10-3h18v1.2h29v2H32v2.2h-8l-2 3.2h-3.6l1.4-3.2h-7.5L3.6 17.5z"/>
    <path d="M20 5.6h15v2.6H20z"/>
    <rect x="24" y="8.2" width="1.8" height="2"/>
    <rect x="30" y="8.2" width="1.8" height="2"/>
    <rect x="47" y="13.5" width="2" height="5.5" transform="rotate(14 48 13.5)" opacity="0.75"/>
  </svg>`,

  M249: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M4 11l9-2.2h27v2h19v2.4H41v2h-6.5v5.5h-10v-5.5h-4l-2 4.6h-3.6l1.5-4.6H12l-7.5 2.4z"/>
    <rect x="22" y="6.2" width="14" height="2.6" rx="0.5"/>
    <rect x="47" y="13.5" width="2" height="6.2" transform="rotate(16 48 13.5)" opacity="0.8"/>
    <rect x="26.5" y="15.8" width="6" height="3.4" rx="0.4" fill="#0c1016" opacity="0.55"/>
  </svg>`,

  MP9: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M16 9.5h25v2.2h10v2.4H41v1.8H30l-1.5 5.8h-4.4l1.5-5.8H19v-2h-5l2-4.4z"/>
    <rect x="24" y="6.5" width="10" height="2.2" rx="0.6"/>
    <rect x="37" y="15" width="3" height="5.5" rx="0.5" opacity="0.85"/>
  </svg>`,

  Vector45: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M9 10.5l7-2.2h26v2.2h12v2.4H42v3.6h-8l-1.8 5.2h-4.2l1.8-5.2h-5.8l-1.8 4.2h-4l1.5-5.4H15l-6 2z"/>
    <rect x="33" y="14" width="6" height="5.6" rx="0.8" opacity="0.78"/>
    <rect x="22" y="6" width="11" height="2.2" rx="0.5"/>
  </svg>`,

  AUG: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M6 12l8-3h26v2h18v2.2H40v1.8H26l-1.5 4.8h-4l1.2-4.8h-5.2l-1.2 5.4h-4.2l1.2-5.4H7.5z"/>
    <path d="M22 6.2h12v2.8H22z" opacity="0.9"/>
    <rect x="39" y="14.5" width="3" height="5.2" rx="0.6" opacity="0.82"/>
  </svg>`,

  VSS: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M4 12.2l10-2.6h20v1.4h26v3.2H34v1.6h-7.5l-1.4 4.8h-4l1.2-4.8h-6.5l-1.4 3.4H7.2l-3.2 1.2z"/>
    <rect x="19" y="6" width="14" height="2.6" rx="0.6"/>
    <rect x="40" y="10.4" width="19" height="4.2" rx="1.6" opacity="0.86"/>
  </svg>`,

  AA12: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M5 10.2h37v2h16v2.8H42v1.8H26l-1.5 4.6h-4l1.2-4.6H12l-7 2.2z"/>
    <circle cx="33" cy="17.8" r="4.6"/>
    <circle cx="33" cy="17.8" r="1.8" fill="#0c1016" opacity="0.55"/>
    <rect x="20" y="7" width="14" height="2.4" rx="0.5"/>
  </svg>`,

  M79: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M5 13.5l10-3.8h12v-1.2h29v5.4H27v1.4h-7.5l-2.4 3.5h-4l1.8-3.8-9.5 3.6z"/>
    <rect x="31" y="6" width="3" height="3.2" rx="0.4"/>
    <rect x="52" y="8" width="4.5" height="6.2" rx="0.8" opacity="0.85"/>
  </svg>`,

  MK14: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M4 12.6l10-2.8h22v1.6h24v2.2H36v1.8h-6l-1.6 5.4h-4.2l1.4-5.4h-6.2l-1.4 3.8h-3.6l1-3.8H11l-7 2.6z"/>
    <rect x="21" y="5.8" width="15" height="2.6" rx="0.5"/>
    <rect x="46" y="13.8" width="2" height="4.8" opacity="0.72"/>
  </svg>`,

  DP28: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M4 12.2l10-2.2h27v1.8h19v2.4H41v1.8H21l-2.2 4.6h-3.8l1.6-4.6H12l-8 2.4z"/>
    <ellipse cx="30" cy="8.2" rx="10.5" ry="2.4"/>
    <rect x="49" y="14" width="2" height="5.6" transform="rotate(14 50 14)" opacity="0.78"/>
  </svg>`,

  GADGET_smoke: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <g transform="translate(20,0)">
      <rect x="9" y="2.5" width="6" height="2.8" rx="0.7"/>
      <rect x="7.5" y="5.8" width="9" height="15" rx="2.2"/>
      <rect x="7.5" y="10.2" width="9" height="3" fill="#0c1016" opacity="0.55"/>
    </g>
  </svg>`,

  GADGET_flash: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <g transform="translate(20,0)">
      <rect x="8.5" y="3" width="7" height="16.5" rx="2"/>
      <path d="M3 9l3 2M21 9l-3 2M2 14h4M18 14h4M4 19l3-2M20 19l-3-2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    </g>
  </svg>`,

  GADGET_molotov: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <g transform="translate(20,0)">
      <path d="M12 2c1.8 2 2.8 3.2 2.8 4.8a2.8 2.8 0 1 1-5.6 0C9.2 5.2 10.2 4 12 2z"/>
      <path d="M10 8h4v2.6l3 3.4v7.5H7V14l3-3.4V8z"/>
    </g>
  </svg>`,

  MELEE: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <path d="M12 16.5L43 6.2c3.5-1.2 7.2-.2 9.4 2.4l-2.4 2.1c-1.3-1.4-3.3-1.8-5.4-1.1L16.5 19l-5.8.8 1.3-3.3z"/>
    <path d="M12.5 14.2l-3.8 4.4 2.6 1.5 3.3-2.5z" opacity="0.8"/>
  </svg>`,

  GRENADE: `<svg viewBox="0 0 64 24" class="wpn-svg" fill="currentColor" aria-hidden="true">
    <g transform="translate(20,0)">
      <rect x="9" y="2.5" width="6" height="3" rx="0.8"/>
      <path d="M15 4h3.5c1.5 0 2.5 1 2.5 2.5v3.5h-2V6.8c0-.5-.3-.8-.8-.8H15z"/>
      <circle cx="7.2" cy="5.2" r="2.2" fill="none" stroke="currentColor" stroke-width="1.5"/>
      <rect x="6.5" y="6.5" width="11" height="14.5" rx="5.2"/>
      <line x1="6.8" y1="11.5" x2="17.2" y2="11.5" stroke="#0c1016" stroke-width="1.2" opacity="0.6"/>
      <line x1="6.8" y1="16" x2="17.2" y2="16" stroke="#0c1016" stroke-width="1.2" opacity="0.6"/>
      <line x1="12" y1="7" x2="12" y2="20.5" stroke="#0c1016" stroke-width="1.2" opacity="0.6"/>
    </g>
  </svg>`,

  EMPTY_RIFLE: `<svg viewBox="0 0 64 24" class="wpn-svg ghost" fill="currentColor" aria-hidden="true">
    <path d="M6 12.2l9-2.2h39v2.2H36v2.2h-5l1.5 4.6h-3.4l-1.4-4.6h-5.2l-1.4 3.6h-3l1-3.6h-5.5L6.6 16z"/>
  </svg>`,

  EMPTY_PISTOL: `<svg viewBox="0 0 64 24" class="wpn-svg ghost" fill="currentColor" aria-hidden="true">
    <path d="M19 7h24c1 0 1.8.8 1.8 1.8v3.2c0 .7-.5 1.2-1.2 1.2H27l-2.5 6.8h-5l2.5-8.2H19z"/>
  </svg>`,
};

export function getWeaponSilhouette(id, slotIdx = 0) {
  if (!id) return slotIdx <= 1 ? WEAPON_SILHOUETTES.EMPTY_RIFLE : WEAPON_SILHOUETTES.EMPTY_PISTOL;
  return WEAPON_SILHOUETTES[id] || WEAPON_SILHOUETTES.AK74M;
}

// === 弹药口径图标（POBG 底部中央弹药计数旁） ===
export const AMMO_ICONS = {
  '12g': `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
    <rect x="6" y="3" width="8" height="10" rx="1.2" fill="#e05642"/>
    <rect x="6" y="13" width="8" height="4.2" rx="0.6" fill="#f5b952"/>
    <line x1="6" y1="13" x2="14" y2="13" stroke="#141820" stroke-width="1.2"/>
  </svg>`,
  '762': `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
    <path d="M10 2l2.4 5.2v9.8H7.6V7.2L10 2z" fill="#f5b952"/>
    <path d="M10 2l2.4 5.2H7.6L10 2z" fill="#d97706"/>
    <rect x="7" y="16.2" width="6" height="1.6" fill="#fde68a"/>
  </svg>`,
  '556': `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
    <path d="M7 2.5l1.8 4.4v10H5.2v-10L7 2.5z" fill="#93c5fd"/>
    <path d="M13 2.5l1.8 4.4v10h-3.6v-10L13 2.5z" fill="#60a5fa"/>
  </svg>`,
  'smg': `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
    <path d="M6.5 5.5c0-1.6 1-2.8 2-2.8s2 1.2 2 2.8v11.5h-4V5.5z" fill="#f5b952"/>
    <path d="M11.8 6.5c0-1.4.9-2.5 1.8-2.5s1.8 1.1 1.8 2.5V17h-3.6V6.5z" fill="#e5962c"/>
  </svg>`,
  'melee': `<svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor" aria-hidden="true">
    <path d="M4 15.5L13.5 5c1.5-1.5 3.2-1.5 4.2-.2l-1.4 1.3c-.6-.6-1.4-.5-2.1.2L6.2 16.5l-2.6.5z"/>
  </svg>`,
  'grenade': `<svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor" aria-hidden="true">
    <rect x="7.5" y="2" width="5" height="2.4" rx="0.6"/>
    <path d="M12.5 3.2h2.2c1 0 1.8.8 1.8 1.8v2.5h-1.6V5.3c0-.4-.2-.6-.6-.6h-1.8z"/>
    <rect x="5.5" y="5.5" width="9" height="12" rx="4.2"/>
  </svg>`,
};

// === 通用小图标 ===
export const HUD_ICONS = {
  clock: `<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><circle cx="10" cy="10.5" r="7"/><path d="M10 6.5v4l2.8 1.6"/><path d="M8 2h4"/></svg>`,
  skull: `<svg viewBox="0 0 20 20" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M10 2.5c-4 0-7 2.8-7 6.5 0 2.2 1.1 4 2.6 5.1V17h2.2v-1.8h1.1V17h2.2v-1.8h1.1V17h2.2v-2.9c1.5-1.1 2.6-2.9 2.6-5.1 0-3.7-3-6.5-7-6.5zM7.4 10.6a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm5.2 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z"/></svg>`,
  grenade: `<svg viewBox="0 0 20 20" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="7.5" y="2" width="5" height="2.4" rx="0.6"/><path d="M12.5 3.2h2.2c1 0 1.8.8 1.8 1.8v2.8h-1.6V5.3c0-.4-.2-.6-.6-.6h-1.8z"/><rect x="5.5" y="5.5" width="9" height="12" rx="4.2"/></svg>`,
  shield: `<svg viewBox="0 0 20 20" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M10 2L3.5 4.8v4.8c0 4.2 2.8 7.6 6.5 8.9 3.7-1.3 6.5-4.7 6.5-8.9V4.8L10 2z"/></svg>`,
  roll: `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M15 10a5 5 0 1 1-1.5-3.5L16 9"/><path d="M16 4.5V9h-4.5"/></svg>`,
  pan: `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><circle cx="8.5" cy="9.5" r="5.5" fill="currentColor" fill-opacity="0.22"/><path d="M12.8 13.8L17.5 18" stroke-linecap="round" stroke-width="2.4"/><path d="M6.5 8l4 3" stroke="#fde68a" stroke-width="1.4"/></svg>`,
  bingo: `<svg viewBox="0 0 20 20" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="2.5" y="2.5" width="4" height="4" rx="0.6"/><rect x="8" y="2.5" width="4" height="4" rx="0.6"/><rect x="13.5" y="2.5" width="4" height="4" rx="0.6"/><rect x="2.5" y="8" width="4" height="4" rx="0.6" opacity="0.45"/><rect x="8" y="8" width="4" height="4" rx="0.6"/><rect x="13.5" y="8" width="4" height="4" rx="0.6" opacity="0.45"/><rect x="2.5" y="13.5" width="4" height="4" rx="0.6" opacity="0.45"/><rect x="8" y="13.5" width="4" height="4" rx="0.6" opacity="0.45"/><rect x="13.5" y="13.5" width="4" height="4" rx="0.6"/></svg>`,
  trophy: `<svg viewBox="0 0 20 20" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M5 3h10v3.5c0 2.7-2 4.8-4.2 5.2v2.1h2.7v2H6.5v-2h2.7v-2.1C7 11.3 5 9.2 5 6.5V3zM3 4.5h1.8v3.2C3.6 7.4 3 6.3 3 5.2v-.7zm14 0h-1.8v3.2c1.2-.3 1.8-1.4 1.8-2.5v-.7z"/></svg>`,
  crate: `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="4" width="14" height="12" rx="1.2"/><path d="M3 8.5h14M10 4v12"/></svg>`,
  bolt: `<svg viewBox="0 0 20 20" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M11.5 2L4.5 11h5l-1 7 7-9h-5l1-7z"/></svg>`,
  flame: `<svg viewBox="0 0 20 20" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M10.5 2c.6 3-1.8 4.6-1.8 6.8 0 1.1.8 1.9 1.7 1.9 1.2 0 2-1.2 2-2.8 1.9 1.6 3.1 3.7 3.1 6a5.5 5.5 0 1 1-11 0c0-3.2 2.4-6.3 6-11.9z"/></svg>`,
  helmet: `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 3C7.2 3 4 6.5 4 11.2V16h16v-4.8C20 6.5 16.8 3 12 3zm-4.5 7h9v3.2h-9V10z"/><rect x="6.5" y="17.2" width="11" height="2.4" rx="1" opacity="0.8"/></svg>`,
  chip: `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7.5" fill="#f5b041" stroke="#fef08a" stroke-width="1.6"/><circle cx="10" cy="10" r="4" stroke="#78350f" stroke-width="1.4"/><circle cx="10" cy="10" r="1.5" fill="#78350f"/></svg>`,
  syringe: `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M13 3l4 4M14.5 4.5l-8.5 8.5L3 17l4-3 8.5-8.5"/><path d="M8 8l4 4"/></svg>`,
};

// === 4 个任务勋章图标 ===
export const MISSION_ICONS = {
  firstClear: `<svg viewBox="0 0 20 20" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M10 2l2.3 4.8 5.2.7-3.8 3.6.9 5.2L10 13.8l-4.6 2.5.9-5.2-3.8-3.6 5.2-.7L10 2z"/></svg>`,
  hardClear: HUD_ICONS.skull,
  barrelKills: HUD_ICONS.flame,
  bingoMaster: HUD_ICONS.bingo,
};

// === 24 个升级专属图标（16 基础升级 + 8 Bingo 爆发奖励） ===
export const UPGRADE_ICONS = {
  LuckyPan: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#1d3228"/>
    <circle cx="16" cy="17" r="9" fill="#64748b" stroke="#e2e8f0" stroke-width="2"/>
    <path d="M22.5 23.5l6.5 6.5" stroke="#cbd5e1" stroke-width="3.6" stroke-linecap="round"/>
    <path d="M12 14l7 5m0-6l-6 7" stroke="#fde047" stroke-width="2" stroke-linecap="round"/>
    <circle cx="16" cy="17" r="2.2" fill="#fef08a"/>
  </svg>`,
  TacticalRoll: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#3a1c22"/>
    <path d="M26 19a9 9 0 1 1-3-6.8L28 16" fill="none" stroke="#f87171" stroke-width="3" stroke-linecap="round"/>
    <polygon points="29,9 30,18 21,16" fill="#fbbf24"/>
    <circle cx="17" cy="19" r="3" fill="#fef08a"/>
  </svg>`,
  ExtMagazine: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#1e293b"/>
    <path d="M12 7h9l3 21h-9.5L12 7z" fill="#94a3b8" stroke="#e2e8f0" stroke-width="1.6"/>
    <line x1="14" y1="13" x2="21" y2="13" stroke="#1e293b" stroke-width="1.8"/>
    <line x1="15" y1="19" x2="22" y2="19" stroke="#1e293b" stroke-width="1.8"/>
    <path d="M26 9v8m-4-4h8" stroke="#fbbf24" stroke-width="2.6" stroke-linecap="round"/>
  </svg>`,
  QuickdrawMag: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#2c2414"/>
    <path d="M9 10h7l2 17h-7L9 10z" fill="#94a3b8" opacity="0.85"/>
    <path d="M23 6l-7 11h5.5l-2 13 8.5-13h-5.5L23 6z" fill="#fbbf24"/>
  </svg>`,
  LastStand: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#3b151a"/>
    <path d="M18 29s-10-6.2-10-13.2A5.5 5.5 0 0 1 18 12a5.5 5.5 0 0 1 10 3.8C28 22.8 18 29 18 29z" fill="#ef4444"/>
    <path d="M18 11l-2.5 6 4 2-2.5 6" fill="none" stroke="#fef08a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,
  Momentum: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#172c38"/>
    <path d="M6 12h9M4 18h10M7 24h8" stroke="#38bdf8" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M16 10h6v10l7 2.5V26H16V10z" fill="#e2e8f0"/>
    <rect x="16" y="25" width="13" height="2.8" fill="#fbbf24"/>
  </svg>`,
  ShoulderPads: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#1e293b"/>
    <path d="M7 22c0-7.5 4.8-13 11-13s11 5.5 11 13l-5 4H12l-5-4z" fill="#475569" stroke="#cbd5e1" stroke-width="1.8"/>
    <path d="M12 16c2-2 10-2 12 0" fill="none" stroke="#38bdf8" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M14 21h8" stroke="#fbbf24" stroke-width="2.2" stroke-linecap="round"/>
  </svg>`,
  Vest: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#132a3a"/>
    <path d="M11 7h4l3 4 3-4h4l3 6-2 3v12H10V16l-2-3 3-6z" fill="#38bdf8" stroke="#e0f2fe" stroke-width="1.6"/>
    <rect x="13.5" y="16" width="9" height="8" rx="1" fill="#0f172a" opacity="0.45"/>
  </svg>`,
  FirstBlood: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#3a161b"/>
    <circle cx="18" cy="18" r="10.5" fill="none" stroke="#f87171" stroke-width="2.2"/>
    <circle cx="18" cy="18" r="5" fill="none" stroke="#fca5a5" stroke-width="1.8"/>
    <path d="M18 4v6m0 16v6M4 18h6m16 0h6" stroke="#fde68a" stroke-width="2"/>
    <circle cx="18" cy="18" r="2.2" fill="#ef4444"/>
  </svg>`,
  Patience: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#231d38"/>
    <circle cx="18" cy="19" r="10" fill="none" stroke="#a78bfa" stroke-width="2.4"/>
    <rect x="15" y="5" width="6" height="2.6" rx="1" fill="#c4b5fd"/>
    <path d="M18 19v-6.5m0 6.5l5 3" stroke="#fef08a" stroke-width="2.4" stroke-linecap="round"/>
  </svg>`,
  HardHitter: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#352014"/>
    <path d="M9 26L23 11c2-2 4.5-2 6 0l-2 2c-.7-.6-1.8-.6-2.7.3L12 28l-3.5.6z" fill="#e2e8f0"/>
    <path d="M12 8l2 4m7-5l-1 4m-11 2l4 1" stroke="#fbbf24" stroke-width="2.2" stroke-linecap="round"/>
  </svg>`,
  StunGrenade: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#172b3d"/>
    <rect x="13.5" y="10" width="9" height="16" rx="3" fill="#e2e8f0"/>
    <rect x="13.5" y="15" width="9" height="4" fill="#38bdf8"/>
    <path d="M18 4v4M7 11l3 2M29 11l-3 2M6 20h4M26 20h4M8 28l3-2M28 28l-3-2" stroke="#fde047" stroke-width="2.2" stroke-linecap="round"/>
  </svg>`,
  Molotov: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#3b1b12"/>
    <path d="M16 14h4v3l4 4v9H12v-9l4-4v-3z" fill="#fb923c" stroke="#fed7aa" stroke-width="1.5"/>
    <path d="M18 5c2.2 2.4 3.5 4.3 3.5 6.3a3.5 3.5 0 1 1-7 0c0-2 1.3-3.9 3.5-6.3z" fill="#fde047"/>
  </svg>`,
  Backpack: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#232d22"/>
    <path d="M14 10V8a4 4 0 0 1 8 0v2" fill="none" stroke="#d9f99d" stroke-width="2"/>
    <rect x="9" y="10" width="18" height="19" rx="4" fill="#65a30d" stroke="#ecfccb" stroke-width="1.6"/>
    <rect x="12" y="17" width="12" height="8" rx="1.5" fill="#365314"/>
    <line x1="15" y1="17" x2="15" y2="21" stroke="#fbbf24" stroke-width="2"/>
    <line x1="21" y1="17" x2="21" y2="21" stroke="#fbbf24" stroke-width="2"/>
  </svg>`,
  MedicalTraining: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#153226"/>
    <rect x="7" y="9" width="22" height="18" rx="3" fill="#f8fafc"/>
    <path d="M18 13v10m-5-5h10" stroke="#ef4444" stroke-width="3.6" stroke-linecap="round"/>
  </svg>`,
  RedDotSight: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#291a24"/>
    <rect x="7" y="10" width="22" height="16" rx="6" fill="none" stroke="#cbd5e1" stroke-width="2.6"/>
    <circle cx="18" cy="18" r="3.6" fill="#ef4444"/>
    <circle cx="18" cy="18" r="1.4" fill="#fecaca"/>
  </svg>`,
  RunAndGun: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#421c14"/>
    <circle cx="14" cy="10" r="3.2" fill="#fde68a"/>
    <path d="M10 19l5-4 5 2h8m-15 2l-4 8m8-6l5 7" fill="none" stroke="#fef3c7" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
    <polygon points="28,14 33,17 28,20" fill="#fbbf24"/>
  </svg>`,
  Exploiter: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#421a1a"/>
    <polygon points="18,4 21.5,13 31,13.5 23.5,19.5 26,29 18,23.5 10,29 12.5,19.5 5,13.5 14.5,13" fill="#fbbf24" stroke="#fef08a" stroke-width="1.4"/>
    <circle cx="18" cy="17.5" r="3.2" fill="#dc2626"/>
  </svg>`,
  TacticoolReloads: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#3a2810"/>
    <path d="M27 16a9 9 0 0 0-16.5-3M9 20a9 9 0 0 0 16.5 3" fill="none" stroke="#fbbf24" stroke-width="2.8" stroke-linecap="round"/>
    <polygon points="28,10 29,18 22,16" fill="#fef08a"/>
    <polygon points="8,26 7,18 14,20" fill="#fef08a"/>
    <path d="M19 12l-4 6h3.5l-1 6 4.5-6h-3.5l.5-6z" fill="#fff"/>
  </svg>`,
  Sniper: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#172838"/>
    <circle cx="18" cy="18" r="11" fill="none" stroke="#fbbf24" stroke-width="2.2"/>
    <path d="M18 4v9m0 10v9M4 18h9m10 0h9" stroke="#e2e8f0" stroke-width="2"/>
    <circle cx="18" cy="18" r="2.2" fill="#ef4444"/>
  </svg>`,
  PointBlank: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#44171a"/>
    <rect x="4" y="15" width="12" height="6" rx="1" fill="#e2e8f0"/>
    <path d="M18 18l12-9m-12 9l14 0m-14 0l12 9" stroke="#fbbf24" stroke-width="2.8" stroke-linecap="round"/>
    <circle cx="19" cy="18" r="3" fill="#fef08a"/>
  </svg>`,
  TriggerHappy: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#42200e"/>
    <path d="M8 10h14l6 3-6 3H8z" fill="#fbbf24"/>
    <path d="M6 17h16l6 3-6 3H6z" fill="#f97316"/>
    <path d="M9 24h13l6 3-6 3H9z" fill="#fde047"/>
  </svg>`,
  Sharpshooter: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#3a1626"/>
    <path d="M18 6l9 12-9 12-9-12L18 6z" fill="#f43f5e" stroke="#fde68a" stroke-width="2"/>
    <circle cx="18" cy="18" r="3.4" fill="#fef08a"/>
  </svg>`,
  Looter: `<svg viewBox="0 0 36 36" class="upg-svg" aria-hidden="true">
    <rect width="36" height="36" rx="5" fill="#2c2612"/>
    <rect x="7" y="15" width="22" height="14" rx="2" fill="#d97706" stroke="#fde68a" stroke-width="1.8"/>
    <path d="M7 20h22" stroke="#451a03" stroke-width="2"/>
    <path d="M13 13V8h3v5m4 0V6h3v7" fill="#fef08a"/>
  </svg>`,
};

export function getUpgradeIcon(id) {
  return UPGRADE_ICONS[id] || UPGRADE_ICONS.RedDotSight;
}

export const UPGRADE_SHORT_DESC = {
  LuckyPan: '格挡下一次伤害 · CD 7s',
  TacticalRoll: '翻滚后下击伤害 150%',
  ExtMagazine: '全武器弹匣扩容并装满',
  QuickdrawMag: '换弹时间 -0.75s',
  LastStand: 'HP < 33% 伤害 150%',
  Momentum: '翻滚后移速 +35%',
  ShoulderPads: '翻滚冷却减半',
  Vest: '护甲 +65 · 换区回满',
  FirstBlood: '满血目标伤害 150%',
  Patience: '停火 3s 必暴击',
  HardHitter: '近战眩晕减速 4.5s',
  StunGrenade: '手雷震荡减速 5s',
  Molotov: '手雷引爆留火场 5s',
  Backpack: '备弹上限 250%',
  MedicalTraining: '医疗回血 175%',
  RedDotSight: '基础暴击率 +12%',
  RunAndGun: '移动零散布 · 跑打精准',
  Exploiter: '异常状态目标必暴击',
  TacticoolReloads: '全部换弹耗时减半',
  Sniper: '远距射击最高 250%',
  PointBlank: '贴脸射击最高 250%',
  TriggerHappy: '连射伤害递增至 200%',
  Sharpshooter: '暴击伤害 150% → 225%',
  Looter: '弹药补给回复 250%',
};

export const UPGRADE_SHORT_TITLE = {
  LuckyPan: '防弹板',
  TacticalRoll: '战术翻滚',
  ExtMagazine: '扩容弹匣',
  QuickdrawMag: '快速换弹',
  LastStand: '孤注一掷',
  Momentum: '借力冲刺',
  ShoulderPads: '轻装护肩',
  Vest: '防弹衣',
  FirstBlood: '先发制人',
  Patience: '屏息隐忍',
  HardHitter: '重拳撬击',
  StunGrenade: '震爆雷',
  Molotov: '燃烧雷',
  Backpack: '扩容包',
  MedicalTraining: '战地急救',
  RedDotSight: '红点镜',
  RunAndGun: '打带跑',
  Exploiter: '趁虚而入',
  TacticoolReloads: '飞速换弹',
  Sniper: '港湾神射',
  PointBlank: '勇闯龙潭',
  TriggerHappy: '扳机狂欢',
  Sharpshooter: '致命精确',
  Looter: '海港掠夺',
};
