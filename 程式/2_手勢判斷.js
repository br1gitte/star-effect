/* ============================================================
   手勢判斷：從 21 個關鍵點看出是哪一種手勢
   ------------------------------------------------------------
   point = 食指、open = 張開手掌、fist = 握拳、null = 看不出來
   ============================================================ */

const GESTURE_SETTINGS = {
  holdFrames: 4, // 連續偵測門檻：連續 4 格都一樣才算數
  lostMs: 250, // 手消失超過 0.25 秒才算真的離開
  sameCooldown: 800, // 同一個手勢 0.8 秒內不會重複觸發
  anyCooldown: 250, // 任兩個手勢之間至少隔 0.25 秒
};

const distance3D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// 只看「這一格」的手勢。
// 作法：指尖離手腕比第二關節離手腕還遠 → 伸直；比較近 → 彎曲。
function classifyHand(world) {
  const wrist = world[0];
  const fingers = [
    [8, 6], // 食指：指尖, 第二關節
    [12, 10], // 中指
    [16, 14], // 無名指
    [20, 18], // 小指
  ].map(([tip, joint]) => {
    const ratio = distance3D(world[tip], wrist) / distance3D(world[joint], wrist);
    if (ratio > 1.08) return "伸直";
    if (ratio < 1.0) return "彎曲";
    return "不確定"; // 模糊地帶不硬猜，避免誤判
  });

  const [index, ...others] = fingers;
  if (fingers.every((f) => f === "伸直")) return "open";
  if (fingers.every((f) => f === "彎曲")) return "fist";
  if (index === "伸直" && others.every((f) => f === "彎曲")) return "point";
  return null;
}

// 把每一格的結果變成穩定的手勢
class GestureFilter {
  constructor() {
    this.reset();
    this.lastFired = {};
    this.lastAny = -Infinity;
  }

  reset() {
    this.current = null; // 目前確定的手勢
    this.candidate = null; // 正在觀察的手勢
    this.count = 0;
  }

  // 回傳 true 代表「剛剛換成新的手勢」
  update(raw) {
    if (raw === this.candidate) this.count++;
    else {
      this.candidate = raw;
      this.count = 1;
    }
    if (this.count >= GESTURE_SETTINGS.holdFrames && raw !== this.current) {
      this.current = raw;
      return raw !== null;
    }
    return false;
  }

  // 冷卻時間檢查：可以觸發才回傳 true
  canFire(gesture, now) {
    const last = this.lastFired[gesture] ?? -Infinity;
    if (now - last < GESTURE_SETTINGS.sameCooldown) return false;
    if (now - this.lastAny < GESTURE_SETTINGS.anyCooldown) return false;
    this.lastFired[gesture] = now;
    this.lastAny = now;
    return true;
  }
}
