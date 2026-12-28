/* ============================================================
   手部追蹤：把鏡頭畫面交給 MediaPipe，換回 21 個手部關鍵點
   ------------------------------------------------------------
   引擎和模型都放在「引擎」資料夾，所以不用網路也能執行。
   ============================================================ */

const HandTracker = {
  landmarker: null,
  loading: null,

  // 載入引擎（只會載入一次）
  load() {
    if (!this.loading) this.loading = this._load();
    return this.loading;
  },

  async _load() {
    const files = ["mediapipe.js", "data-loader.js", "data-wasm.js", "data-model.js"];
    await Promise.all(files.map((f) => addScript("程式/引擎/" + f)));

    const data = window.ENGINE_DATA;
    const fileset = {
      wasmLoaderPath: toBlobUrl(data.loader, "text/javascript"),
      wasmBinaryPath: toBlobUrl(data.wasm, "application/wasm"),
    };
    const model = toBytes(data.model);
    window.ENGINE_DATA = null; // 用完就釋放記憶體

    const create = (delegate) =>
      MediaPipeVision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetBuffer: model.slice(), delegate },
        runningMode: "VIDEO",
        numHands: 1, // 只追蹤一隻手，避免兩隻手互相打架
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.6,
        minTrackingConfidence: 0.6,
      });

    // 先試顯示卡（比較快），不行再用 CPU
    try {
      this.landmarker = await create("GPU");
    } catch (err) {
      console.warn("GPU 無法使用，改用 CPU", err);
      this.landmarker = await create("CPU");
    }
  },

  // 找不到手時回傳 null
  detect(video, time) {
    if (!this.landmarker) return null;
    const result = this.landmarker.detectForVideo(video, time);
    if (!result.landmarks.length) return null;
    return {
      points: result.landmarks[0], // 畫面座標（0～1）
      world: result.worldLandmarks[0], // 立體座標（公尺），用來判斷手指彎曲
    };
  },
};

function addScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error("找不到檔案：" + src));
    document.head.appendChild(s);
  });
}

function toBytes(base64) {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

function toBlobUrl(base64, type) {
  return URL.createObjectURL(new Blob([toBytes(base64)], { type }));
}
