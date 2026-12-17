/**
 * Cloudflare Worker: selfie-log Telegram relay
 *
 * - GET  /        -> health check
 * - POST /upload  -> verifies X-Upload-Key and ALLOWED_ORIGIN, validates the
 *                    uploaded image, and forwards it to Telegram sendPhoto.
 *
 * Required secrets (set via `npx wrangler secret put <NAME>`):
 *   TELEGRAM_BOT_TOKEN - Bot token from @BotFather
 *   TELEGRAM_CHAT_ID   - Target Telegram chat ID
 *   UPLOAD_KEY         - Personal access key sent by the client in X-Upload-Key
 *
 * Required vars (in wrangler.toml [vars]):
 *   ALLOWED_ORIGIN     - Allowed frontend origin for CORS (e.g. https://amirarsalanaslania.github.io)
 */

const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // Telegram sendPhoto 10 MB limit
const MAX_REQUEST_BYTES = MAX_PHOTO_BYTES + 64 * 1024;
const ALLOWED_MIME_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

function normalizeOrigin(origin) {
  return (origin || "").trim().replace(/\/+$/, "");
}

function getAllowedOrigins(env) {
  return (env.ALLOWED_ORIGIN || "")
    .split(",")
    .map(normalizeOrigin)
    .filter(Boolean);
}

function getCorsHeaders(request, env) {
  const origin = normalizeOrigin(request.headers.get("Origin"));
  const allowedOrigins = getAllowedOrigins(env);

  if (origin && allowedOrigins.includes(origin)) {
    return {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Upload-Key",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin",
    };
  }

  return { "Vary": "Origin" };
}

function isOriginAllowed(request, env) {
  const origin = normalizeOrigin(request.headers.get("Origin"));
  if (!origin) return true;
  const allowedOrigins = getAllowedOrigins(env);
  return allowedOrigins.includes(origin);
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return Response.json(payload, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function timingSafeEqualBytes(a, b) {
  if (typeof crypto.subtle?.timingSafeEqual === "function") {
    return crypto.subtle.timingSafeEqual(a, b);
  }
  const viewA = new Uint8Array(a);
  const viewB = new Uint8Array(b);
  if (viewA.byteLength !== viewB.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < viewA.byteLength; i++) {
    diff |= viewA[i] ^ viewB[i];
  }
  return diff === 0;
}

async function verifyUploadKey(provided, expected) {
  if (!provided || !expected) return false;
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  return timingSafeEqualBytes(providedHash, expectedHash);
}

async function parsePhotoUpload(request) {
  const contentType = request.headers.get("Content-Type") || "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return { error: "Expected multipart/form-data", status: 415 };
  }

  const contentLengthHeader = request.headers.get("Content-Length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
      return { error: "Payload too large", status: 413 };
    }
  }

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return { error: "Invalid multipart body", status: 400 };
  }

  const photo = formData.get("photo");
  if (!photo || typeof photo === "string") {
    return { error: "Missing photo file field", status: 400 };
  }

  if (photo.size <= 0) {
    return { error: "Empty photo file", status: 400 };
  }

  if (photo.size > MAX_PHOTO_BYTES) {
    return { error: "Photo exceeds 10 MB limit", status: 413 };
  }

  const ext = ALLOWED_MIME_TYPES.get(photo.type);
  if (!ext) {
    return { error: "Unsupported image type", status: 415 };
  }

  return { photo, ext };
}

async function sendPhotoToTelegram(photo, ext, env) {
  const timestamp = new Date().toISOString();
  const tgForm = new FormData();
  tgForm.append("chat_id", env.TELEGRAM_CHAT_ID);
  tgForm.append("photo", photo, `capture-${timestamp.replace(/[:.]/g, "-")}.${ext}`);
  tgForm.append("caption", `Capture at ${timestamp}`);

  const tgRes = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendPhoto`,
    {
      method: "POST",
      body: tgForm,
    }
  );

  const tgBody = await tgRes.json().catch(() => null);
  if (!tgRes.ok || !tgBody?.ok) {
    console.error(
      JSON.stringify({
        message: "telegram sendPhoto failed",
        status: tgRes.status,
        errorCode: tgBody?.error_code ?? null,
      })
    );
    return false;
  }

  return true;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = getCorsHeaders(request, env);

    try {
      if (url.pathname === "/upload" && request.method === "OPTIONS") {
        if (!isOriginAllowed(request, env)) {
          return jsonResponse({ ok: false, error: "Origin not allowed" }, 403, corsHeaders);
        }
        return new Response(null, { status: 204, headers: corsHeaders });
      }

      if ((url.pathname === "/" || url.pathname === "/health") && request.method === "GET") {
        return jsonResponse({ ok: true, service: "selfie-log-telegram-worker" });
      }

      if (url.pathname === "/upload" && request.method === "POST") {
        if (!isOriginAllowed(request, env)) {
          return jsonResponse({ ok: false, error: "Origin not allowed" }, 403, corsHeaders);
        }

        if (!env.UPLOAD_KEY || !env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
          console.error(JSON.stringify({ message: "missing worker secrets" }));
          return jsonResponse({ ok: false, error: "Worker is not configured" }, 500, corsHeaders);
        }

        const providedKey = request.headers.get("X-Upload-Key") || "";
        const authorized = await verifyUploadKey(providedKey, env.UPLOAD_KEY);
        if (!authorized) {
          console.warn(JSON.stringify({ message: "unauthorized upload attempt" }));
          return jsonResponse({ ok: false, error: "Unauthorized" }, 401, corsHeaders);
        }

        const parsed = await parsePhotoUpload(request);
        if (parsed.error) {
          return jsonResponse({ ok: false, error: parsed.error }, parsed.status, corsHeaders);
        }

        const sent = await sendPhotoToTelegram(parsed.photo, parsed.ext, env);
        if (!sent) {
          return jsonResponse({ ok: false, error: "Telegram upload failed" }, 502, corsHeaders);
        }

        console.log(
          JSON.stringify({
            message: "telegram photo sent",
            size: parsed.photo.size,
            type: parsed.photo.type,
          })
        );
        return jsonResponse({ ok: true }, 200, corsHeaders);
      }

      return jsonResponse({ ok: false, error: "Not found" }, 404, corsHeaders);
    } catch (error) {
      console.error(
        JSON.stringify({
          message: "unhandled worker error",
          error: error instanceof Error ? error.message : String(error),
          path: url.pathname,
        })
      );
      return jsonResponse({ ok: false, error: "Internal server error" }, 500, corsHeaders);
    }
  },
};
