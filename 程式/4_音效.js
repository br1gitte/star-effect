/* ============================================================
   音效：全部由瀏覽器即時合成，不需要音樂檔
   ============================================================ */

const SOUND_SETTINGS = {
  maxVolume: 0.5, // 音量上限：滑桿拉到底也只到這裡
  noteCooldown: 130, // 食指音符至少間隔 0.13 秒
  noteDistance: 26, // 手指要移動這麼遠才會響，輕微晃動不會連發
};

// 五聲音階：不管怎麼組合都好聽
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98];

class SoundBox {
  constructor() {
    this.volume = 0.6;
    this.lastNote = -Infinity;
    this.lastPos = null;
  }

  // 瀏覽器規定：要等使用者按過按鈕才能發出聲音
  start() {
    if (this.audio) return this.audio.resume();
    this.audio = new AudioContext({ latencyHint: "interactive" });
    this.master = this.audio.createGain();
    const limiter = this.audio.createDynamicsCompressor(); // 防止疊音爆音
    limiter.threshold.value = -14;
    limiter.ratio.value = 12;
    this.master.connect(limiter).connect(this.audio.destination);
    this.setVolume(this.volume);
    this.audio.resume(); // iPhone 需要這一行才會出聲
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v * SOUND_SETTINGS.maxVolume;
  }

  // 一個音：頻率、延遲、長度、大小聲
  tone(freq, { delay = 0, length = 0.5, gain = 0.3, type = "sine", endFreq } = {}) {
    const t = this.audio.currentTime + delay;
    const osc = this.audio.createOscillator();
    const env = this.audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + length);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(env).connect(this.master);
    osc.start(t);
    osc.stop(t + length + 0.05);
  }

  // ☝️ 食指：手越高，音越高。有發出聲音時回傳 true
  note(x, y, height, now) {
    if (!this.audio) return false;
    if (!this.lastPos) this.lastPos = { x, y };
    const moved = Math.hypot(x - this.lastPos.x, y - this.lastPos.y);
    if (moved < SOUND_SETTINGS.noteDistance) return false;
    if (now - this.lastNote < SOUND_SETTINGS.noteCooldown) return false;
    this.lastNote = now;
    this.lastPos = { x, y };
    const step = Math.round((1 - y / height) * (SCALE.length - 1));
    const freq = SCALE[Math.max(0, Math.min(SCALE.length - 1, step))];
    this.tone(freq, { length: 0.45, gain: 0.2 });
    this.tone(freq * 2, { length: 0.25, gain: 0.05 });
    return true;
  }

  // ✋ 張開：明亮的上行和弦
  bright() {
    if (!this.audio) return;
    [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) =>
      this.tone(f, { delay: i * 0.045, length: 0.9, gain: 0.24, type: "triangle" })
    );
  }

  // ✊ 握拳：往下沉的低音
  low() {
    if (!this.audio) return;
    this.tone(196, { length: 0.9, gain: 0.6, endFreq: 82, type: "triangle" });
    this.tone(98, { length: 1.0, gain: 0.5, endFreq: 55 });
  }
}
