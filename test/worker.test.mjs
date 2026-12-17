import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

function makeEnv(overrides = {}) {
  return {
    ALLOWED_ORIGIN: "https://amirarsalanaslania.github.io",
    TELEGRAM_BOT_TOKEN: "123456:TEST_TOKEN",
    TELEGRAM_CHAT_ID: "987654321",
    UPLOAD_KEY: "super-secret-upload-key",
    ...overrides,
  };
}

function makeUploadRequest({
  origin = "https://amirarsalanaslania.github.io",
  key = "super-secret-upload-key",
  mimeType = "image/jpeg",
  bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
  omitFile = false,
} = {}) {
  const form = new FormData();
  if (!omitFile) {
    form.append("photo", new Blob([bytes], { type: mimeType }), "capture.jpg");
  }
  const headers = new Headers();
  if (origin) headers.set("Origin", origin);
  if (key !== null) headers.set("X-Upload-Key", key);

  return new Request("https://selfie-log.example.workers.dev/upload", {
    method: "POST",
    headers,
    body: form,
  });
}

test("GET / and GET /health return health status", async () => {
  for (const pathname of ["/", "/health"]) {
    const res = await worker.fetch(
      new Request(`https://selfie-log.example.workers.dev${pathname}`),
      makeEnv()
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
  }
});

test("OPTIONS /upload handles single and comma-separated allowed origins", async () => {
  const multiOriginEnv = makeEnv({
    ALLOWED_ORIGIN: "https://kiding.startstar.ir, https://amirarsalanaslania.github.io",
  });

  for (const allowedOrigin of [
    "https://kiding.startstar.ir",
    "https://amirarsalanaslania.github.io",
  ]) {
    const okRes = await worker.fetch(
      new Request("https://kiding.startstar.ir/upload", {
        method: "OPTIONS",
        headers: { Origin: allowedOrigin },
      }),
      multiOriginEnv
    );
    assert.equal(okRes.status, 204);
    assert.equal(okRes.headers.get("Access-Control-Allow-Origin"), allowedOrigin);
  }

  const badRes = await worker.fetch(
    new Request("https://kiding.startstar.ir/upload", {
      method: "OPTIONS",
      headers: { Origin: "https://evil.example" },
    }),
    multiOriginEnv
  );
  assert.equal(badRes.status, 403);
});

test("POST /upload rejects invalid UPLOAD_KEY and disallowed Origin", async () => {
  const badOriginRes = await worker.fetch(
    makeUploadRequest({ origin: "https://evil.example" }),
    makeEnv()
  );
  assert.equal(badOriginRes.status, 403);

  const badKeyRes = await worker.fetch(
    makeUploadRequest({ key: "wrong-key" }),
    makeEnv()
  );
  assert.equal(badKeyRes.status, 401);
});

test("POST /upload rejects missing secrets, invalid MIME type, and missing photo", async () => {
  const unconfiguredRes = await worker.fetch(
    makeUploadRequest(),
    makeEnv({ TELEGRAM_BOT_TOKEN: "" })
  );
  assert.equal(unconfiguredRes.status, 500);

  const badMimeRes = await worker.fetch(
    makeUploadRequest({ mimeType: "text/plain" }),
    makeEnv()
  );
  assert.equal(badMimeRes.status, 415);

  const missingFileRes = await worker.fetch(
    makeUploadRequest({ omitFile: true }),
    makeEnv()
  );
  assert.equal(missingFileRes.status, 400);
});

test("POST /upload forwards valid photo to Telegram sendPhoto", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  let capturedUrl = "";
  let capturedForm = null;

  globalThis.fetch = async (url, init) => {
    capturedUrl = String(url);
    capturedForm = init.body;
    return Response.json({ ok: true, result: { message_id: 42 } });
  };

  const res = await worker.fetch(makeUploadRequest(), makeEnv());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(capturedUrl, "https://api.telegram.org/bot123456:TEST_TOKEN/sendPhoto");
  assert.equal(capturedForm.get("chat_id"), "987654321");
  assert.ok(capturedForm.get("photo") instanceof Blob);
});

test("POST /upload returns 502 without leaking bot token when Telegram fails", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async () =>
    Response.json({ ok: false, error_code: 400, description: "Bad Request" }, { status: 400 });

  const res = await worker.fetch(makeUploadRequest(), makeEnv());
  assert.equal(res.status, 502);
  const bodyText = await res.text();
  assert.equal(bodyText.includes("TEST_TOKEN"), false);
});
