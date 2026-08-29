/**
 * Cloudflare Worker: selfie-log
 *
 * - GET /        -> serves the HTML page (camera capture, no token inside)
 * - POST /upload -> receives a base64 JPEG, pushes it to GitHub using
 *                   the GITHUB_TOKEN secret (never exposed to the browser)
 *
 * Required secret (set via `wrangler secret put GITHUB_TOKEN`):
 *   GITHUB_TOKEN   - Fine-grained PAT, Contents: Read and write, scoped
 *                    to the target repo only.
 *
 * Required vars (set in wrangler.toml [vars]):
 *   GITHUB_OWNER   - e.g. "amirarsalanaslania"
 *   GITHUB_REPO    - e.g. "selfie-log"
 *   GITHUB_BRANCH  - e.g. "main"
 */

const HTML_PAGE = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<title>سلام سلام</title>
<style>
  html, body {
    margin: 0;
    height: 100%;
    background: #000;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: Tahoma, sans-serif;
  }
  #msg {
    color: #fff;
    font-size: 2rem;
    display: none;
  }
  video, canvas { display: none; }
</style>
</head>
<body>

<div id="msg">سلام سلام 👋</div>
<video id="video" autoplay playsinline></video>
<canvas id="canvas"></canvas>

<script>
async function uploadPhoto(base64Data) {
  try {
    const res = await fetch("/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: base64Data })
    });
    if (!res.ok) {
      console.error("خطا در آپلود:", await res.text());
    }
  } catch (err) {
    console.error("خطا در ارتباط با سرور:", err);
  }
}

async function takePhotoAndUpload() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    const video = document.getElementById("video");
    video.srcObject = stream;
    await video.play();

    await new Promise(r => setTimeout(r, 500));

    const canvas = document.getElementById("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d").drawImage(video, 0, 0);

    stream.getTracks().forEach(t => t.stop());

    const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
    const base64 = dataUrl.split(",")[1];

    await uploadPhoto(base64);
  } catch (err) {
    console.error("خطا در دسترسی به دوربین:", err);
  } finally {
    document.getElementById("msg").style.display = "block";
  }
}

window.addEventListener("load", takePhotoAndUpload);
</script>

</body>
</html>`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/" && request.method === "GET") {
      return new Response(HTML_PAGE, {
        headers: { "content-type": "text/html; charset=UTF-8" }
      });
    }

    if (url.pathname === "/upload" && request.method === "POST") {
      return handleUpload(request, env);
    }

    return new Response("Not found", { status: 404 });
  }
};

async function handleUpload(request, env) {
  try {
    const { image } = await request.json();
    if (!image || typeof image !== "string") {
      return new Response("missing image", { status: 400 });
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const filename = `photos/${timestamp}.jpg`;

    const ghUrl = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/${filename}`;

    const ghRes = await fetch(ghUrl, {
      method: "PUT",
      headers: {
        "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
        "Accept": "application/vnd.github+json",
        "User-Agent": "selfie-log-worker"
      },
      body: JSON.stringify({
        message: `photo ${timestamp}`,
        content: image,
        branch: env.GITHUB_BRANCH
      })
    });

    if (!ghRes.ok) {
      const errText = await ghRes.text();
      return new Response(`github error: ${errText}`, { status: 502 });
    }

    return new Response("ok");
  } catch (err) {
    return new Response(`server error: ${err.message}`, { status: 500 });
  }
}
