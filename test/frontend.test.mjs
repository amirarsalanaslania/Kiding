import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const SCRIPT_PATH = path.resolve(import.meta.dirname, "../script.js");
const SCRIPT_SOURCE = fs.readFileSync(SCRIPT_PATH, "utf8");

function makeClassList(initial = []) {
  const classes = new Set(initial);
  return {
    add: (...names) => names.forEach((n) => classes.add(n)),
    remove: (...names) => names.forEach((n) => classes.delete(n)),
    contains: (name) => classes.has(name),
  };
}

function makeElement(id, initialClasses = []) {
  const listeners = new Map();
  return {
    id,
    value: "",
    textContent: "",
    style: {},
    srcObject: null,
    videoWidth: 640,
    videoHeight: 480,
    width: 0,
    height: 0,
    classList: makeClassList(initialClasses),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    async dispatch(type, event = {}) {
      for (const fn of listeners.get(type) || []) {
        await fn(event);
      }
    },
    async play() {},
    getContext() {
      return { drawImage() {} };
    },
    toBlob(cb, mime = "image/jpeg") {
      cb(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: mime }));
    },
  };
}

function createBrowserSandbox({
  initialStorage = {},
  storageThrows = false,
  fetchImpl = async () => ({ ok: true, status: 200 }),
  getUserMediaImpl,
} = {}) {
  const storage = new Map(Object.entries(initialStorage));
  const elements = new Map([
    ["camera", makeElement("camera", ["hidden"])],
    ["canvas", makeElement("canvas")],
    ["startBtn", makeElement("startBtn")],
    ["message", makeElement("message")],
    ["configForm", makeElement("configForm", ["hidden"])],
    ["workerUrlInput", makeElement("workerUrlInput")],
    ["uploadKeyInput", makeElement("uploadKeyInput")],
    ["settingsBtn", makeElement("settingsBtn", ["hidden"])],
  ]);

  const windowListeners = new Map();
  const timers = [];
  let nextTimerId = 1;
  let stoppedTracks = 0;

  const defaultGetUserMedia = async () => ({
    getTracks: () => [{ stop: () => { stoppedTracks += 1; } }],
  });

  const sandbox = {
    URL,
    FormData,
    Blob,
    console: { error() {}, log() {}, warn() {} },
    document: {
      getElementById: (id) => elements.get(id),
    },
    localStorage: {
      getItem(key) {
        if (storageThrows) throw new Error("SecurityError");
        return storage.has(key) ? storage.get(key) : null;
      },
      setItem(key, value) {
        if (storageThrows) throw new Error("SecurityError");
        storage.set(key, String(value));
      },
    },
    navigator: {
      mediaDevices: {
        getUserMedia: getUserMediaImpl || defaultGetUserMedia,
      },
    },
    fetch: fetchImpl,
    setTimeout(fn, delay) {
      const id = nextTimerId++;
      timers.push({ id, fn, delay, cleared: false });
      return id;
    },
    clearTimeout(id) {
      const entry = timers.find((t) => t.id === id);
      if (entry) entry.cleared = true;
    },
    window: {
      addEventListener(type, fn) {
        if (!windowListeners.has(type)) windowListeners.set(type, []);
        windowListeners.get(type).push(fn);
      },
    },
  };

  vm.runInNewContext(SCRIPT_SOURCE, sandbox, { filename: "script.js" });

  async function drainMicrotasks() {
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }
  }

  async function triggerLoad() {
    for (const fn of windowListeners.get("load") || []) {
      await fn();
    }
    await drainMicrotasks();
  }

  async function flushPendingTimers() {
    while (timers.some((t) => !t.cleared)) {
      const next = timers.find((t) => !t.cleared);
      next.cleared = true;
      await next.fn();
      await drainMicrotasks();
    }
  }

  return {
    elements,
    storage,
    triggerLoad,
    flushPendingTimers,
    drainMicrotasks,
    getStoppedTracks: () => stoppedTracks,
  };
}

test("page load auto-starts camera and uploads with default Worker URL and UPLOAD_KEY", async () => {
  const requests = [];
  const env = createBrowserSandbox({
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return { ok: true, status: 200 };
    },
  });

  await env.triggerLoad();
  assert.equal(env.elements.get("configForm").classList.contains("hidden"), true);
  assert.equal(env.elements.get("settingsBtn").classList.contains("hidden"), false);
  assert.equal(env.storage.get("kiding_worker_url"), "https://selfie-log.a77aslani.workers.dev");
  assert.equal(env.storage.get("kiding_upload_key"), "8189");

  await env.flushPendingTimers();
  await Promise.resolve();

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://selfie-log.a77aslani.workers.dev/upload");
  assert.equal(requests[0].init.method, "POST");
  assert.equal(requests[0].init.headers["X-Upload-Key"], "8189");
  assert.ok(requests[0].init.body.get("photo") instanceof Blob);
  assert.equal(env.elements.get("message").textContent, "تصویر به ربات تلگرام ارسال شد ✅");
  assert.equal(env.getStoppedTracks(), 1);
});

test("page load resets stale localStorage config back to hardcoded defaults", async () => {
  const requests = [];
  const env = createBrowserSandbox({
    initialStorage: {
      kiding_worker_url: "https://old-worker.example.workers.dev",
      kiding_upload_key: "old-key",
    },
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return { ok: true, status: 200 };
    },
  });

  await env.triggerLoad();
  assert.equal(env.storage.get("kiding_worker_url"), "https://selfie-log.a77aslani.workers.dev");
  assert.equal(env.storage.get("kiding_upload_key"), "8189");

  await env.flushPendingTimers();
  await Promise.resolve();

  assert.equal(requests[0].url, "https://selfie-log.a77aslani.workers.dev/upload");
  assert.equal(requests[0].init.headers["X-Upload-Key"], "8189");
});

test("session config override works until next page load reset", async () => {
  const requests = [];
  const env = createBrowserSandbox({
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return { ok: true, status: 200 };
    },
  });

  await env.triggerLoad();
  await env.elements.get("settingsBtn").dispatch("click");

  assert.equal(env.elements.get("configForm").classList.contains("hidden"), false);
  assert.equal(
    env.elements.get("workerUrlInput").value,
    "https://selfie-log.a77aslani.workers.dev"
  );
  assert.equal(env.elements.get("uploadKeyInput").value, "8189");

  env.elements.get("workerUrlInput").value = "https://custom.example.workers.dev/upload";
  env.elements.get("uploadKeyInput").value = "9999";
  await env.elements.get("configForm").dispatch("submit", { preventDefault() {} });
  await env.drainMicrotasks();
  await env.flushPendingTimers();

  assert.equal(requests[0].url, "https://custom.example.workers.dev/upload");
  assert.equal(requests[0].init.headers["X-Upload-Key"], "9999");

  // Simulating a page refresh resets back to hardcoded defaults.
  await env.triggerLoad();
  await env.flushPendingTimers();
  await Promise.resolve();

  assert.equal(requests[1].url, "https://selfie-log.a77aslani.workers.dev/upload");
  assert.equal(requests[1].init.headers["X-Upload-Key"], "8189");
});

test("401 upload response opens config form and clears rejected upload key", async () => {
  const env = createBrowserSandbox({
    fetchImpl: async () => ({ ok: false, status: 401 }),
  });

  await env.triggerLoad();
  await env.flushPendingTimers();
  await Promise.resolve();

  assert.equal(env.elements.get("configForm").classList.contains("hidden"), false);
  assert.equal(env.elements.get("uploadKeyInput").value, "");
  assert.equal(
    env.elements.get("message").textContent,
    "کلید دسترسی اشتباه است — لطفاً کلید معتبر وارد کنید."
  );
});

test("auto-start and upload still work when localStorage is blocked", async () => {
  const requests = [];
  const env = createBrowserSandbox({
    storageThrows: true,
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return { ok: true, status: 200 };
    },
  });

  await env.triggerLoad();
  await env.flushPendingTimers();
  await Promise.resolve();

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://selfie-log.a77aslani.workers.dev/upload");
  assert.equal(requests[0].init.headers["X-Upload-Key"], "8189");
});
