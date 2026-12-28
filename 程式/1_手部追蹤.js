/* ============================================================
   手部追蹤：把鏡頭畫面交給 MediaPipe，換回 21 個手部關鍵點
   ------------------------------------------------------------
   引擎和模型都放在「引擎」資料夾，所以不用網路也能執行。
   ============================================================ */

const HandTracker = {
  landmarker: null,
  loading: null,

  // 載入引擎（只會載入一次；失敗的話下次可以重試）
  // onProgress 會收到 0～100 的進度
  load(onProgress = () => {}) {
    if (!this.loading) {
      this.loading = this._load(onProgress).catch((err) => {
        this.loading = null;
        throw err;
      });
    }
    return this.loading;
  },

  async _load(onProgress) {
    await loadEngine(onProgress);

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

// 引擎的檔案和大小（位元組），用來計算載入進度
const ENGINE_FILES = {
  "mediapipe.js": 168413,
  "data-loader.js": 460367,
  "data-wasm.js": 18391957,
  "data-model.js": 10425530,
};

async function loadEngine(onProgress) {
  const names = Object.keys(ENGINE_FILES);

  // 直接點兩下開啟檔案時，檔案就在電腦裡，不需要進度
  if (location.protocol === "file:") {
    await Promise.all(names.map((n) => addScript("程式/引擎/" + n)));
    return;
  }

  // 線上版：一邊下載一邊回報進度
  const total = Object.values(ENGINE_FILES).reduce((a, b) => a + b);
  let done = 0;
  await Promise.all(names.map(async (name) => {
    const res = await fetch("程式/引擎/" + name);
    if (!res.ok) throw new Error("下載失敗：" + name);
    const reader = res.body.getReader();
    const parts = [];
    for (;;) {
      const { done: finished, value } = await reader.read();
      if (finished) break;
      parts.push(value);
      done += value.length;
      onProgress(Math.min(100, Math.floor((done / total) * 100)));
    }
    const url = URL.createObjectURL(new Blob(parts, { type: "text/javascript" }));
    await addScript(url);
    URL.revokeObjectURL(url);
  }));
}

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
