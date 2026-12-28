/* ============================================================
   主程式：把鏡頭 → 手勢 → 星星 → 音效 串成一個迴圈
   ------------------------------------------------------------
   STAGE 由網頁檔案設定：
     1 = 只開鏡頭   2 = 加上追蹤、星星、手勢   3 = 再加上音效
   ============================================================ */

const STAGE = Number(document.body.dataset.stage);

// 手機直拿時改用直的畫面，其他情況用橫的
const portrait = matchMedia("(orientation: portrait) and (max-width: 900px)");
const W = portrait.matches ? 720 : 1280;
const H = portrait.matches ? 960 : 720;

const $ = (id) => document.getElementById(id);
const canvas = $("screen");
canvas.width = W;
canvas.height = H;
const ctx = canvas.getContext("2d");
const video = $("video");
video.muted = true;
video.playsInline = true;

const field = new StarField(W, H);
const filter = new GestureFilter();
const sound = new SoundBox();

const state = {
  mode: "off", // off / camera / mouse
  showCamera: true,
  showBones: true,
  hand: null, // 最新的手部資料（已換算成畫面座標）
  tip: null, // 平滑後的食指尖
  prevTip: null,
  palm: null, // 手心
  lastSeen: 0,
  lastVideoTime: -1,
  lastFrame: 0,
  jumps: 0,
  fps: 0,
};

/* ---------- 開啟與關閉 ---------- */

async function startCamera() {
  if ($("start").disabled) return; // 正在開啟中，不要重複執行
  hideError();
  $("start").disabled = true;
  $("start").textContent = "開啟中…";
  if (STAGE >= 3) sound.start();
  try {
    if (!navigator.mediaDevices) throw new DOMException("", "NotSupportedError");
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();
    if (STAGE >= 2) {
      $("start").textContent = "載入手部辨識…";
      await HandTracker.load((percent) => {
        $("start").textContent = percent < 100 ? `載入手部辨識 ${percent}%` : "快好了…";
      });
    }
    enter("camera");
  } catch (err) {
    console.error(err);
    stopStream();
    showError(err);
  }
  $("start").disabled = false;
  $("start").textContent = "開啟鏡頭";
}

function startMouse() {
  if ($("start").disabled) return;
  if (STAGE >= 3) sound.start();
  enter("mouse");
}

function enter(mode) {
  state.mode = mode;
  filter.reset();
  $("cover").hidden = true;
  $("toggle").classList.add("on");
  $("toggle").setAttribute("aria-label", "停止");
  setHint(mode === "mouse" ? MOUSE_HINT : DEFAULT_HINT);
}

function stop() {
  stopStream();
  state.mode = "off";
  clearHand();
  field.stars = [];
  field.trail = [];
  showGesture(null);
  $("cover").hidden = false;
  $("toggle").classList.remove("on");
  $("toggle").setAttribute("aria-label", "開始");
}

function stopStream() {
  if (video.srcObject) video.srcObject.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
  state.lastVideoTime = -1;
}

/* ---------- 錯誤說明：告訴使用者該怎麼做 ---------- */

const ERROR_TEXT = {
  NotAllowedError: ["鏡頭還沒有被允許", "請點網址列旁邊的鏡頭或鎖頭圖示，把「攝影機」改成「允許」，再按一次「開啟鏡頭」。"],
  NotFoundError: ["找不到鏡頭", "請確認鏡頭已經接上，或筆電的鏡頭開關有打開，再試一次。"],
  NotReadableError: ["鏡頭正在被其他程式使用", "請先關閉 Teams、Zoom、相機等程式，再按一次「開啟鏡頭」。"],
  NotSupportedError: ["這個瀏覽器不能開啟鏡頭", "請改用 Chrome、Edge 或 Safari 開啟這個網頁。"],
};

function showError(err) {
  const [title, text] = ERROR_TEXT[err.name] || ["沒有成功開啟", "請重新整理網頁再試一次。" + (err.message ? "（" + err.message + "）" : "")];
  $("errorTitle").textContent = title;
  $("errorText").textContent = text;
  $("error").hidden = false;
  $("guide").hidden = true;
}

function hideError() {
  $("error").hidden = true;
  $("guide").hidden = false;
}

/* ---------- 畫面上方的提示 ---------- */

const DEFAULT_HINT = "保持適當距離、正面入鏡";
const MOUSE_HINT = matchMedia("(pointer: coarse)").matches
  ? "滑動＝畫星星　放開＝爆開"
  : "移動＝畫星星　按住＝聚攏　放開＝爆開";
let hintWant = DEFAULT_HINT, hintSince = 0;

function setHint(text) {
  hintWant = text;
  $("hint").textContent = text;
}

// 同一個狀況持續 0.4 秒才換提示，避免文字一直閃
function suggestHint(text, now) {
  if (text !== hintWant) {
    hintWant = text;
    hintSince = now;
  } else if ($("hint").textContent !== text && now - hintSince > 400) {
    $("hint").textContent = text;
  }
}

function checkHand(p) {
  const length = Math.hypot(p[0].x - p[9].x, p[0].y - p[9].y) / H;
  const width = Math.hypot(p[5].x - p[17].x, p[5].y - p[17].y) / H;
  if (length > 0.42) return "手太靠近了，往後一點";
  if (Math.max(length, width) < 0.08) return "手太遠了，靠近一點";
  if (p[8].x < W * 0.03 || p[8].x > W * 0.97 || p[8].y < H * 0.03 || p[8].y > H * 0.97) return "手快超出畫面了，往中間移";
  if (width / length < 0.28) return "手掌轉正面，朝向鏡頭";
  return DEFAULT_HINT;
}

// 每秒量一次畫面亮度
const tiny = document.createElement("canvas");
tiny.width = 32;
tiny.height = 18;
const tinyCtx = tiny.getContext("2d", { willReadFrequently: true });
let tooDark = false, lastLight = 0;

function checkLight(now) {
  if (now - lastLight < 1000) return;
  lastLight = now;
  tinyCtx.drawImage(video, 0, 0, 32, 18);
  const d = tinyCtx.getImageData(0, 0, 32, 18).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
  tooDark = sum / (32 * 18) < 40;
}

/* ---------- 手部資料 ---------- */

// 鏡頭畫面填滿畫布時的縮放與位移
function videoBox() {
  const vw = video.videoWidth || W, vh = video.videoHeight || H;
  const scale = Math.max(W / vw, H / vh);
  return { w: vw * scale, h: vh * scale, x: (W - vw * scale) / 2, y: (H - vh * scale) / 2 };
}

function readHand(now) {
  if (video.currentTime === state.lastVideoTime) return; // 沒有新的一格
  state.lastVideoTime = video.currentTime;
  const found = HandTracker.detect(video, now);

  if (!found) {
    if (now - state.lastSeen > GESTURE_SETTINGS.lostMs) clearHand();
    suggestHint(tooDark ? "光線有點暗，換到亮一點的地方" : DEFAULT_HINT, now);
    return;
  }

  const box = videoBox();
  // 1 - x：左右翻轉，跟照鏡子一樣
  const points = found.points.map((p) => ({ x: (1 - p.x) * box.w + box.x, y: p.y * box.h + box.y }));

  const target = keepInside(points[8]);
  if (state.tip && now - state.lastSeen < GESTURE_SETTINGS.lostMs) {
    const jump = Math.hypot(target.x - state.tip.x, target.y - state.tip.y);
    // 一格之內跳太遠多半是誤判，先忽略；連續 3 次才相信
    if (jump > W * 0.35 && ++state.jumps < 3) return;
  }
  state.jumps = 0;
  state.lastSeen = now;
  state.hand = points;

  state.tip = smooth(state.tip, target);
  const c = [0, 5, 9, 13, 17];
  state.palm = smooth(state.palm, keepInside({
    x: c.reduce((s, i) => s + points[i].x, 0) / c.length,
    y: c.reduce((s, i) => s + points[i].y, 0) / c.length,
  }));

  if (filter.update(classifyHand(found.world))) onGesture(filter.current, now);
  suggestHint(checkHand(points), now);
}

// 平滑：小抖動壓下來，大動作馬上跟上
function smooth(from, to) {
  if (!from) return { ...to };
  const d = Math.hypot(to.x - from.x, to.y - from.y);
  const k = Math.min(0.9, 0.3 + d / 90);
  return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
}

function keepInside(p) {
  return { x: Math.max(0, Math.min(W, p.x)), y: Math.max(0, Math.min(H, p.y)) };
}

function clearHand() {
  state.hand = state.tip = state.prevTip = state.palm = null;
  sound.lastPos = null;
  field.breakTrail();
  filter.reset();
}

/* ---------- 手勢 → 效果（星星和聲音在同一刻觸發） ---------- */

function onGesture(gesture, now) {
  if (gesture === "point" || !filter.canFire(gesture, now)) return;
  if (gesture === "open") {
    field.burst(state.palm.x, state.palm.y);
    if (STAGE >= 3) sound.bright();
  }
  if (gesture === "fist") {
    field.gather(state.palm.x, state.palm.y);
    if (STAGE >= 3) sound.low();
  }
  pulseRecord();
}

function drawWithFinger(now) {
  if (filter.current !== "point" || !state.tip) {
    if (state.prevTip) field.breakTrail();
    state.prevTip = null;
    return;
  }
  const from = state.prevTip || state.tip;
  field.sprinkle(state.tip.x, state.tip.y, from.x, from.y);
  state.prevTip = { ...state.tip };
  if (STAGE >= 3 && sound.note(state.tip.x, state.tip.y, H, now)) pulseRecord();
}

function pulseRecord() {
  if (STAGE < 3) return;
  const r = $("record");
  r.classList.add("fast");
  clearTimeout(pulseRecord.timer);
  pulseRecord.timer = setTimeout(() => r.classList.remove("fast"), 700);
}

/* ---------- 滑鼠試玩（沒有鏡頭時的備案） ---------- */

function mousePoint(e) {
  const r = canvas.getBoundingClientRect();
  return keepInside({ x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H });
}

canvas.addEventListener("pointermove", (e) => {
  if (state.mode !== "mouse") return;
  state.tip = state.palm = mousePoint(e);
  if (!filter.current) filter.current = "point";
});
canvas.addEventListener("pointerdown", (e) => {
  if (state.mode !== "mouse") return;
  canvas.setPointerCapture(e.pointerId);
  state.tip = state.palm = mousePoint(e);
  if (e.pointerType === "touch") {
    filter.current = "point"; // 觸控螢幕：手指滑動就是畫星星
    return;
  }
  filter.current = "fist";
  onGesture("fist", performance.now());
});
canvas.addEventListener("pointerup", () => {
  if (state.mode !== "mouse") return;
  filter.current = "open";
  onGesture("open", performance.now());
  setTimeout(() => {
    if (state.mode === "mouse" && filter.current === "open") filter.current = "point";
  }, 500);
});
canvas.addEventListener("pointerleave", () => {
  if (state.mode === "mouse" && filter.current !== "fist") clearHand();
});

/* ---------- 每一格畫面 ---------- */

function drawBackground() {
  if (state.mode === "camera" && state.showCamera) {
    const b = videoBox();
    ctx.save();
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, b.x, b.y, b.w, b.h);
    ctx.restore();
    return;
  }
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(0.5, "#EFA2B8");
  g.addColorStop(1, "#ffffff");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

const BONES = [
  [0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12],
  [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17],
];

function drawBones() {
  if (!state.hand || !state.showBones) return;
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(255,255,255,.9)";
  for (const line of BONES) {
    ctx.beginPath();
    line.forEach((i) => ctx.lineTo(state.hand[i].x, state.hand[i].y));
    ctx.stroke();
  }
  state.hand.forEach((p, i) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, i === 8 ? 10 : 5, 0, Math.PI * 2);
    ctx.fillStyle = i === 8 ? "#DF4170" : "#000";
    ctx.fill();
    ctx.stroke();
  });
}

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - state.lastFrame) / 1000 || 0);
  state.lastFrame = now;
  if (dt) state.fps += (1 / dt - state.fps) * 0.05;
  if (state.mode === "off") return;

  if (state.mode === "camera") {
    checkLight(now);
    if (STAGE >= 2) readHand(now); // A 鏡頭輸入
    else suggestHint(tooDark ? "光線有點暗，換到亮一點的地方" : DEFAULT_HINT, now);
  }
  drawBackground();
  if (STAGE >= 2) {
    drawWithFinger(now); // B 特效渲染（C 音效在同一刻觸發）
    field.update(dt, filter.current === "fist" ? state.palm : null);
    drawBones();
    field.render(ctx);
    showGesture(filter.current);
  }
}

let shown;
function showGesture(g) {
  if (g === shown) return;
  shown = g;
  document.querySelectorAll("[data-gesture]").forEach((el) => el.classList.toggle("active", el.dataset.gesture === g));
}

/* ---------- 按鈕與滑桿 ---------- */

$("start").onclick = startCamera;
if ($("mouse")) $("mouse").onclick = startMouse;
$("toggle").onclick = () => (state.mode === "off" ? startCamera() : stop());

function bindSwitch(id, key) {
  if (!$(id)) return;
  $(id).onclick = () => {
    state[key] = !state[key];
    $(id).setAttribute("aria-pressed", state[key]);
  };
}
bindSwitch("showCamera", "showCamera");
bindSwitch("showBones", "showBones");

if ($("colors")) {
  for (const [name, colors] of Object.entries(PALETTES)) {
    const b = document.createElement("button");
    b.className = "swatch";
    b.title = name;
    b.setAttribute("aria-label", "星星顏色：" + name);
    b.style.background = `linear-gradient(135deg, ${colors[0]} 50%, ${colors[1]} 50%)`;
    b.setAttribute("aria-pressed", name === "桃紅");
    b.onclick = () => {
      field.setPalette(name);
      document.querySelectorAll(".swatch").forEach((s) => s.setAttribute("aria-pressed", s === b));
    };
    $("colors").appendChild(b);
  }
  $("amount").oninput = (e) => (field.amount = Number(e.target.value));
}
if ($("volume")) $("volume").oninput = (e) => sound.setVolume(Number(e.target.value));

// 存成圖片，可以直接放進簡報
$("save").onclick = () => {
  if (state.mode === "off") return;
  canvas.toBlob((blob) => {
    const a = document.createElement("a");
    const t = new Date();
    const two = (n) => String(n).padStart(2, "0");
    a.href = URL.createObjectURL(blob);
    a.download = `揮手成星_階段${STAGE}_${two(t.getHours())}${two(t.getMinutes())}${two(t.getSeconds())}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
};

// 空白鍵也能存圖，這樣可以一邊比手勢、一邊請同學幫忙按
document.addEventListener("keydown", (e) => {
  if (e.code === "Space" && e.target.tagName !== "BUTTON") {
    e.preventDefault();
    $("save").click();
  }
});

/* ---------- 手機：轉方向、在其他 App 裡開啟 ---------- */

// 還沒開始時轉方向，就重新整理成適合的畫面
portrait.addEventListener("change", () => {
  if (state.mode === "off" && !$("start").disabled) location.reload();
});

// LINE、Instagram、Facebook 內建的瀏覽器常常不能開鏡頭
if (/Line\/|Instagram|FBAN|FBAV|FB_IAB/.test(navigator.userAgent)) $("inApp").hidden = false;

requestAnimationFrame(loop);
