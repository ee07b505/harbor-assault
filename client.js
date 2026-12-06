// 海港突击 · HARBOR ASSAULT — 入口文件（纯实时 3D ESM，不导入 logic.js）
import { HarborAssaultGame } from './src/game.js';
import { applyPobgUi } from './src/uiAdapter.js';
import { applyTacticalActions } from './src/tacticalAdapter.js';
import { applyBallisticVfx } from './src/ballisticAdapter.js';
import { applyCommandosTacticalAI } from './src/tacticalAiAdapter.js';
import { applyCodexAndGuides } from './src/codexAndGuides.js';
import { applyGamepadAndPerf } from './src/gamepadAndPerf.js';
import { applyTouchControls } from './src/touchAdapter.js';
import { applyVisionAndInputFixes } from './src/visionAndInputAdapter.js';

applyPobgUi(HarborAssaultGame);
applyTacticalActions(HarborAssaultGame);
applyBallisticVfx(HarborAssaultGame);
applyCommandosTacticalAI(HarborAssaultGame);
applyCodexAndGuides(HarborAssaultGame);
applyGamepadAndPerf(HarborAssaultGame);
applyTouchControls(HarborAssaultGame);
applyVisionAndInputFixes(HarborAssaultGame);

window.addEventListener('DOMContentLoaded', () => {
  new HarborAssaultGame();
});
