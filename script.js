const video = document.getElementById("camera");
const canvas = document.getElementById("canvas");
const startBtn = document.getElementById("startBtn");
const message = document.getElementById("message");
const configForm = document.getElementById("configForm");
const workerUrlInput = document.getElementById("workerUrlInput");
const uploadKeyInput = document.getElementById("uploadKeyInput");
const settingsBtn = document.getElementById("settingsBtn");

// Optional: set your deployed Worker URL here so only UPLOAD_KEY needs to be entered.
const DEFAULT_WORKER_URL = "";

const STORAGE_KEYS = {
  workerUrl: "kiding_worker_url",
  uploadKey: "kiding_upload_key",
};

let stream = null;

function normalizeWorkerUrl(rawUrl) {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return "";

  try {
    const parsed = new URL(trimmed);
    const isLocalHttp =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (parsed.protocol !== "https:" && !isLocalHttp) {
      return "";
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, "").replace(/\/upload$/, "");
  } catch {
    return "";
  }
}

function getSavedConfig() {
  const storedUrl = normalizeWorkerUrl(localStorage.getItem(STORAGE_KEYS.workerUrl));
  const workerUrl = storedUrl || normalizeWorkerUrl(DEFAULT_WORKER_URL);
  const uploadKey = (localStorage.getItem(STORAGE_KEYS.uploadKey) || "").trim();
  return { workerUrl, uploadKey };
}

function saveConfig(workerUrl, uploadKey) {
  localStorage.setItem(STORAGE_KEYS.workerUrl, workerUrl);
  localStorage.setItem(STORAGE_KEYS.uploadKey, uploadKey);
}

function stopCamera() {
  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }
  video.srcObject = null;
  video.classList.add("hidden");
}

function showConfigForm(promptText) {
  stopCamera();
  startBtn.style.display = "none";

  const { workerUrl } = getSavedConfig();
  workerUrlInput.value = workerUrl;
  uploadKeyInput.value = "";

  configForm.classList.remove("hidden");
  settingsBtn.classList.add("hidden");
  message.textContent = promptText;
}

async function startCamera() {
  const { workerUrl, uploadKey } = getSavedConfig();
  if (!workerUrl || !uploadKey) {
    showConfigForm("برای اتصال به ربات تلگرام، آدرس Worker و کلید دسترسی را وارد کنید.");
    return;
  }

  configForm.classList.add("hidden");
  settingsBtn.classList.remove("hidden");
  startBtn.style.display = "none";
  message.textContent = "در حال آماده‌سازی دوربین...";

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user" },
      audio: false,
    });

    video.srcObject = stream;
    video.classList.remove("hidden");
    await video.play();

    // Wait briefly so camera exposure stabilizes before capture.
    setTimeout(takePhoto, 1200);
  } catch (error) {
    console.error(error);
    stopCamera();
    message.textContent = "برای ادامه باید اجازه دسترسی به دوربین را بدهی 📸";
    startBtn.style.display = "block";
  }
}

function takePhoto() {
  if (!stream) return;

  if (!video.videoWidth || !video.videoHeight) {
    setTimeout(takePhoto, 500);
    return;
  }

  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;

  const ctx = canvas.getContext("2d");
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

  canvas.toBlob(async (blob) => {
    stopCamera();

    if (!blob) {
      message.textContent = "ثبت تصویر ناموفق بود — دوباره تلاش کنید.";
      startBtn.style.display = "block";
      return;
    }

    message.textContent = "در حال ارسال تصویر به ربات تلگرام...";
    const result = await uploadPhoto(blob);

    if (result.ok) {
      startBtn.style.display = "none";
      message.textContent = "تصویر به ربات تلگرام ارسال شد ✅";
      return;
    }

    if (result.status === 401) {
      showConfigForm("کلید دسترسی اشتباه است — لطفاً کلید معتبر وارد کنید.");
      return;
    }

    message.textContent = "ارسال به تلگرام ناموفق بود — دوباره تلاش کنید.";
    startBtn.style.display = "block";
  }, "image/jpeg", 0.9);
}

async function uploadPhoto(blob) {
  const { workerUrl, uploadKey } = getSavedConfig();
  if (!workerUrl || !uploadKey) {
    return { ok: false, status: 0 };
  }

  const formData = new FormData();
  formData.append("photo", blob, `capture-${Date.now()}.jpg`);

  try {
    const response = await fetch(`${workerUrl}/upload`, {
      method: "POST",
      headers: {
        "X-Upload-Key": uploadKey,
      },
      body: formData,
    });

    return { ok: response.ok, status: response.status };
  } catch (error) {
    console.error("Upload failed:", error);
    return { ok: false, status: 0 };
  }
}

configForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const normalizedUrl = normalizeWorkerUrl(workerUrlInput.value);
  const key = uploadKeyInput.value.trim();
  if (!normalizedUrl || !key) {
    message.textContent = "لطفاً آدرس معتبر Worker و کلید دسترسی را وارد کنید.";
    return;
  }

  saveConfig(normalizedUrl, key);
  startCamera();
});

settingsBtn.addEventListener("click", () => {
  showConfigForm("تنظیمات اتصال به Cloudflare Worker را به‌روزرسانی کنید.");
});

startBtn.addEventListener("click", () => {
  startCamera();
});

window.addEventListener("load", () => {
  const { workerUrl, uploadKey } = getSavedConfig();
  if (!workerUrl || !uploadKey) {
    showConfigForm("برای اتصال به ربات تلگرام، آدرس Worker و کلید دسترسی را وارد کنید.");
    return;
  }
  startCamera();
});
