// 多层次海港工业 WebAudio 音频引擎（海浪环境底噪 + 三态自适应配乐 + 分枪型机械拟音 + 材质脚步/弹壳/击杀/UI 触感音）

export class HarborAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.bgmGain = null;
    this.sfxGain = null;
    this.ambGain = null;
    this.muted = false;
    this.masterVolume = 0.78;
    this.bgmEnabled = true;
    this.sfxEnabled = true;
    this.bgmTimer = null;
    this.ambTimer = null;
    this.bgmStep = 0;
    this.bossMode = false;
    this.combatIntensity = 0; // 0 = 探索整备，1 = 激战，2 = Boss
    this.noiseBuffer = null;
    this.ambNode = null;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.ratio.value = 5;
      comp.attack.value = 0.005;
      comp.release.value = 0.16;
      comp.connect(this.ctx.destination);

      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.masterVolume;
      this.master.connect(comp);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.bgmEnabled ? 0.24 : 0;
      this.bgmGain.connect(this.master);

      this.ambGain = this.ctx.createGain();
      this.ambGain.gain.value = this.bgmEnabled ? 0.14 : 0;
      this.ambGain.connect(this.master);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxEnabled ? 0.88 : 0;
      this.sfxGain.connect(this.master);

      // 预生成 2 秒粉噪/白噪混合缓冲，提供自然海浪与膛爆质感
      const len = Math.floor(this.ctx.sampleRate * 2.0);
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.029;
        b1 = 0.985 * b1 + w * 0.032;
        b2 = 0.950 * b2 + w * 0.048;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.55) * 0.72));
      }
      this.startAmbience();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.startBgm();
  }

  _syncGains() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, t, 0.03);
    if (this.bgmGain) this.bgmGain.gain.setTargetAtTime(this.bgmEnabled ? 0.24 : 0, t, 0.05);
    if (this.ambGain) this.ambGain.gain.setTargetAtTime(this.bgmEnabled ? 0.14 : 0, t, 0.08);
    if (this.sfxGain) this.sfxGain.gain.setTargetAtTime(this.sfxEnabled ? 0.88 : 0, t, 0.03);
  }

  setMuted(m) {
    this.muted = Boolean(m);
    this._syncGains();
  }

  setMasterVolume(v) {
    this.masterVolume = Math.max(0, Math.min(1, Number(v) || 0));
    this._syncGains();
  }

  setBgmEnabled(en) {
    this.bgmEnabled = Boolean(en);
    this._syncGains();
  }

  setSfxEnabled(en) {
    this.sfxEnabled = Boolean(en);
    this._syncGains();
  }

  setBossMode(isBoss) {
    this.bossMode = Boolean(isBoss);
    if (this.bossMode) this.combatIntensity = 2;
  }

  setCombatActive(active) {
    if (this.bossMode) { this.combatIntensity = 2; return; }
    this.combatIntensity = active ? 1 : 0;
  }

  // 持续海港环境氛围层（低通滤波海浪拍岸 + 偶发远景低沉港口雾笛）
  startAmbience() {
    if (this.ambNode || !this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    lp.Q.value = 0.9;

    // 用极低频 LFO 调制海浪潮汐起伏
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.14;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 110;
    lfo.connect(lfoGain);
    lfoGain.connect(lp.frequency);

    src.connect(lp);
    lp.connect(this.ambGain);
    src.start();
    lfo.start();
    this.ambNode = { src, lfo };

    // 每 ~18 秒偶尔响起一声遥远柔和的海港船笛
    this.ambTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted || !this.bgmEnabled) return;
      if (this.combatIntensity === 0 && Math.random() < 0.45) {
        this._foghorn(0.085, 1.8);
      }
    }, 16000);
  }

  _foghorn(vol = 0.14, dur = 1.6) {
    if (!this.ctx || this.muted || !this.bgmEnabled) return;
    const now = this.ctx.currentTime;
    const freqs = [92.5, 138.6]; // F#2 + C#3 沉稳港口铜管五度
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.linearRampToValueAtTime(f * 0.985, now + dur);
      lp.type = 'lowpass';
      lp.frequency.value = 320;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(vol, now + 0.35);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.ambGain);
      osc.start(now);
      osc.stop(now + dur + 0.05);
    }
  }

  // 三态自适应工业海港配乐（整备氛围 / 激战律动 / Boss 重压）
  startBgm() {
    if (this.bgmTimer || !this.ctx) return;
    const calmNotes = [55, 0, 65.4, 0, 55, 0, 49, 0];
    const combatNotes = [55, 55, 65.4, 55, 73.4, 55, 61.7, 49];
    const bossNotes = [55, 58.3, 55, 73.4, 82.4, 73.4, 65.4, 58.3];
    this.bgmTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted || !this.bgmEnabled) return;
      const now = this.ctx.currentTime;
      const step = this.bgmStep++;
      const mode = this.bossMode ? 2 : this.combatIntensity;
      const seq = mode === 2 ? bossNotes : mode === 1 ? combatNotes : calmNotes;
      const freq = seq[step % seq.length];

      if (freq > 0) {
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        osc.type = mode === 2 ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(mode === 2 ? 460 : mode === 1 ? 300 : 185, now);
        const peak = mode === 2 ? 0.26 : mode === 1 ? 0.20 : 0.12;
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(peak, now + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.001, now + (mode === 0 ? 0.34 : 0.22));
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.bgmGain);
        osc.start(now);
        osc.stop(now + 0.36);
      }

      // 激战与 Boss 态加入扎实底鼓与切分高频军鼓
      if (mode >= 1 && (step % 4 === 0 || (mode === 2 && step % 4 === 2))) {
        const kick = this.ctx.createOscillator();
        const kg = this.ctx.createGain();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(118, now);
        kick.frequency.exponentialRampToValueAtTime(36, now + 0.11);
        kg.gain.setValueAtTime(mode === 2 ? 0.30 : 0.24, now);
        kg.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        kick.connect(kg);
        kg.connect(this.bgmGain);
        kick.start(now);
        kick.stop(now + 0.14);
      }
      if (mode >= 1 && step % 4 === 2 && this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 1950;
        const hg = this.ctx.createGain();
        hg.gain.setValueAtTime(mode === 2 ? 0.095 : 0.055, now);
        hg.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
        src.connect(hp);
        hp.connect(hg);
        hg.connect(this.bgmGain);
        src.start(now);
        src.stop(now + 0.075);
      }
    }, 250);
  }

  _jitter(val, pct = 0.05) {
    return val * (1 + (Math.random() * 2 - 1) * pct);
  }

  _noiseBurst(dur, filterType, freq, vol, q = 1, delay = 0) {
    if (!this.ctx || !this.noiseBuffer || this.muted || !this.sfxEnabled) return;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(this._jitter(freq, 0.06), now);
    flt.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.001, vol), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  _tone(type, f0, f1, dur, vol, delay = 0) {
    if (!this.ctx || this.muted || !this.sfxEnabled) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, now);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + dur);
    g.gain.setValueAtTime(Math.max(0.001, vol), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  // 分枪型多轨拟音（高频撞针起音 + 中频膛爆 + 低频胸腔冲击 + 泵动/拉栓尾音）
  playShot(profile = 'ar', isEnemy = false) {
    if (!this.ctx || this.muted || !this.sfxEnabled) return;
    const v = isEnemy ? 0.42 : 1.0;
    if (profile === 'shotgun') {
      this._noiseBurst(0.03, 'highpass', 2600, 0.34 * v);
      this._noiseBurst(0.26, 'lowpass', 880, 0.62 * v);
      this._tone('sine', this._jitter(142), 36, 0.21, 0.48 * v);
      if (!isEnemy) {
        // 清脆泵动拉筒机械音
        this._noiseBurst(0.045, 'bandpass', 1800, 0.14, 2.2, 0.16);
        this._tone('triangle', 420, 680, 0.045, 0.10, 0.21);
      }
    } else if (profile === 'sniper') {
      this._noiseBurst(0.04, 'highpass', 3000, 0.40 * v);
      this._noiseBurst(0.36, 'bandpass', 1050, 0.66 * v, 0.75);
      this._tone('sawtooth', this._jitter(215), 42, 0.28, 0.48 * v);
      if (!isEnemy) {
        // 栓狙拉栓金属清脆声
        this._tone('triangle', 840, 1280, 0.04, 0.12, 0.28);
        this._tone('triangle', 1120, 680, 0.05, 0.12, 0.36);
      }
    } else if (profile === 'crossbow') {
      this._tone('triangle', this._jitter(440), 145, 0.14, 0.30 * v);
      this._tone('sine', this._jitter(820), 340, 0.08, 0.18 * v);
      this._noiseBurst(0.07, 'highpass', 2200, 0.16 * v);
    } else if (profile === 'smg') {
      this._noiseBurst(0.025, 'highpass', 2800, 0.22 * v);
      this._noiseBurst(0.08, 'bandpass', 1650, 0.36 * v, 1.1);
      this._tone('triangle', this._jitter(230), 82, 0.06, 0.18 * v);
    } else if (profile === 'lmg') {
      this._noiseBurst(0.03, 'highpass', 2400, 0.28 * v);
      this._noiseBurst(0.15, 'lowpass', 1300, 0.48 * v);
      this._tone('sawtooth', this._jitter(160), 56, 0.11, 0.28 * v);
    } else if (profile === 'suppressed') {
      // VSS 消音低沉气声 + 轻微枪机咔嗒
      this._noiseBurst(0.045, 'bandpass', 1900, 0.14 * v, 1.6);
      this._tone('sine', this._jitter(175), 62, 0.055, 0.12 * v);
    } else if (profile === 'launcher') {
      // M79 榴弹发射器空腔闷响 "Thump!"
      this._tone('sine', this._jitter(158), 44, 0.18, 0.44 * v);
      this._noiseBurst(0.12, 'lowpass', 540, 0.34 * v);
      if (!isEnemy) this._tone('triangle', 520, 340, 0.05, 0.10, 0.14);
    } else if (profile === 'dmr') {
      this._noiseBurst(0.032, 'highpass', 2800, 0.34 * v);
      this._noiseBurst(0.22, 'bandpass', 1150, 0.56 * v, 0.85);
      this._tone('sawtooth', this._jitter(198), 48, 0.17, 0.36 * v);
    } else if (profile === 'pistol') {
      this._noiseBurst(0.025, 'highpass', 2600, 0.24 * v);
      this._noiseBurst(0.11, 'bandpass', 1420, 0.38 * v, 0.9);
      this._tone('triangle', this._jitter(250), 72, 0.085, 0.24 * v);
    } else {
      // ar
      this._noiseBurst(0.028, 'highpass', 2600, 0.28 * v);
      this._noiseBurst(0.14, 'bandpass', 1280, 0.45 * v, 0.85);
      this._tone('sawtooth', this._jitter(188), 62, 0.095, 0.26 * v);
    }
  }

  playLowAmmoTick() {
    this._tone('triangle', 1480, 1120, 0.035, 0.14);
  }

  playShellClink() {
    this._tone('sine', this._jitter(3400, 0.12), 2600, 0.045, 0.055, 0.32);
    this._tone('sine', this._jitter(4100, 0.12), 3200, 0.035, 0.035, 0.41);
  }

  playFootstep(surface = 'yard') {
    if (!this.ctx || this.muted || !this.sfxEnabled) return;
    if (surface === 'fuel') {
      this._noiseBurst(0.055, 'bandpass', 720, 0.10, 2.4);
      this._tone('triangle', this._jitter(140, 0.1), 88, 0.05, 0.08);
    } else if (surface === 'customs') {
      this._noiseBurst(0.042, 'bandpass', 1100, 0.085, 1.5);
      this._tone('sine', this._jitter(120, 0.1), 70, 0.04, 0.06);
    } else {
      this._noiseBurst(0.05, 'lowpass', 680, 0.09, 1.0);
    }
  }

  playEmptyClick() {
    this._tone('triangle', 1120, 740, 0.035, 0.18);
  }

  playWeaponSwap() {
    this._noiseBurst(0.05, 'bandpass', 1900, 0.12, 1.8);
    this._tone('triangle', 380, 560, 0.055, 0.13);
  }

  playReloadStart() {
    this._tone('triangle', 340, 220, 0.08, 0.20);
    this._noiseBurst(0.055, 'highpass', 2200, 0.13);
  }

  playReloadDone(instant = false) {
    if (instant) {
      this._tone('triangle', 680, 1020, 0.10, 0.28);
      this._tone('sine', 1360, 1520, 0.13, 0.22, 0.045);
      this._noiseBurst(0.04, 'highpass', 2800, 0.14);
    } else {
      this._tone('triangle', 480, 720, 0.085, 0.22);
      this._noiseBurst(0.04, 'bandpass', 1800, 0.10, 1.6, 0.04);
    }
  }

  playRoll() {
    this._noiseBurst(0.20, 'bandpass', 480, 0.26, 0.75);
    this._tone('sine', 165, 82, 0.16, 0.16);
  }

  playMelee(isLunge = false) {
    this._noiseBurst(isLunge ? 0.19 : 0.12, 'bandpass', isLunge ? 860 : 1350, isLunge ? 0.38 : 0.26);
    this._tone('sawtooth', isLunge ? 250 : 330, 82, isLunge ? 0.17 : 0.10, isLunge ? 0.28 : 0.16);
  }

  playHit(kind = 'flesh') {
    if (kind === 'crit') {
      this._tone('triangle', 980, 1520, 0.085, 0.28);
      this._noiseBurst(0.045, 'highpass', 3200, 0.16);
    } else if (kind === 'shield') {
      this._tone('triangle', 1280, 760, 0.075, 0.24);
      this._noiseBurst(0.04, 'highpass', 3400, 0.14);
    } else if (kind === 'armor') {
      this._tone('triangle', 560, 320, 0.06, 0.20);
    } else {
      this._tone('sine', this._jitter(250), 105, 0.06, 0.20);
    }
  }

  playKillConfirm(isCrit = false) {
    this._tone('sine', 175, 68, 0.11, 0.28);
    if (isCrit) this._tone('triangle', 1220, 1680, 0.09, 0.20, 0.02);
  }

  playArmorBreak() {
    this._noiseBurst(0.14, 'highpass', 2400, 0.28);
    this._tone('triangle', 920, 360, 0.16, 0.26);
  }

  playPlayerHurt(blocked = false) {
    if (blocked) {
      this._tone('triangle', 860, 1320, 0.14, 0.32);
      return;
    }
    this._tone('sawtooth', 155, 58, 0.19, 0.38);
    this._noiseBurst(0.15, 'lowpass', 580, 0.32);
  }

  playGrenadePin() {
    this._tone('sine', 1850, 2400, 0.045, 0.14);
  }

  playSmokeHiss() {
    this._noiseBurst(0.85, 'bandpass', 1650, 0.24, 0.9);
    this._tone('sine', 340, 180, 0.22, 0.10);
  }

  playFlashbang() {
    this._noiseBurst(0.18, 'highpass', 2800, 0.52);
    this._tone('sine', 2900, 1800, 0.42, 0.20);
    this._tone('triangle', 190, 52, 0.18, 0.35);
  }

  playChipPickup() {
    this._tone('triangle', 1180, 1580, 0.06, 0.16);
    this._tone('sine', 1760, 2120, 0.07, 0.12, 0.04);
  }

  playMarketBuy() {
    this._tone('triangle', 523.25, 659.25, 0.10, 0.22);
    this._tone('triangle', 783.99, 1046.5, 0.15, 0.22, 0.06);
  }

  playAdrenaline() {
    this._noiseBurst(0.12, 'highpass', 2600, 0.18);
    this._tone('sine', 420, 1120, 0.24, 0.24);
  }

  playRescueBeep() {
    this._tone('sine', 880, 1320, 0.09, 0.18);
    this._tone('sine', 1320, 1760, 0.12, 0.16, 0.10);
  }

  playExplosion(big = false) {
    this._noiseBurst(big ? 0.64 : 0.44, 'lowpass', big ? 440 : 600, big ? 0.76 : 0.60);
    this._tone('sine', big ? 105 : 128, 24, big ? 0.52 : 0.36, big ? 0.62 : 0.46);
  }

  playLaserLock() {
    this._tone('sine', 740, 1360, 0.36, 0.15);
  }

  playRadioAlert() {
    this._tone('sine', 1040, 1320, 0.05, 0.09);
    this._tone('sine', 1320, 1040, 0.05, 0.07, 0.055);
  }

  playCrateOpen() {
    this._noiseBurst(0.14, 'bandpass', 1400, 0.18, 1.4);
    this._tone('triangle', 280, 520, 0.12, 0.22);
  }

  playParachuteWind() {
    this._noiseBurst(0.55, 'bandpass', 620, 0.16, 0.7);
  }

  playZoneTransition() {
    this._foghorn(0.20, 1.35);
    this._noiseBurst(0.25, 'lowpass', 480, 0.22);
  }

  playBossHorn() {
    this._foghorn(0.28, 2.0);
    this._tone('sawtooth', 65.4, 55, 1.2, 0.24);
  }

  playUiHover() {
    this._tone('sine', 820, 920, 0.025, 0.05);
  }

  playUiClick() {
    this._tone('triangle', 540, 740, 0.045, 0.13);
  }

  playPickup(kind = 'ammo') {
    if (kind === 'weapon') {
      this._noiseBurst(0.05, 'highpass', 2200, 0.14);
      this._tone('triangle', 440, 680, 0.09, 0.24);
      this._tone('triangle', 680, 920, 0.11, 0.22, 0.065);
    } else if (kind === 'heal') {
      this._tone('sine', 520, 780, 0.14, 0.24);
      this._tone('sine', 780, 1040, 0.16, 0.20, 0.075);
    } else {
      this._tone('sine', this._jitter(760, 0.08), 1040, 0.06, 0.15);
    }
  }

  playRoomClear() {
    const notes = [392.0, 523.25, 659.25, 783.99];
    notes.forEach((f, idx) => this._tone('triangle', f, f * 1.005, 0.22, 0.20, idx * 0.075));
  }

  playBingo() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, idx) => this._tone('triangle', f, f * 1.01, 0.28, 0.25, idx * 0.07));
  }

  playVictory() {
    this._foghorn(0.22, 1.8);
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, idx) => this._tone('triangle', f, f, 0.36, 0.24, idx * 0.095));
  }

  playDefeat() {
    const notes = [293.66, 261.63, 220.0, 174.61];
    notes.forEach((f, idx) => this._tone('triangle', f, f * 0.94, 0.34, 0.22, idx * 0.14));
  }
}
