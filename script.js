const video = document.getElementById("camera");
const canvas = document.getElementById("canvas");
const startBtn = document.getElementById("startBtn");
const message = document.getElementById("message");

let stream = null;

async function startCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "user"
      },
      audio: false
    });

    video.srcObject = stream;

    await video.play();

    // کمی صبر می‌کنیم تا دوربین آماده شود
    setTimeout(takePhoto, 1200);

  } catch (error) {
    console.error(error);

    message.textContent =
      "برای ادامه باید اجازه دسترسی به دوربین را بدهی 📸";

    startBtn.style.display = "block";
  }
}

function takePhoto() {
  if (!video.videoWidth || !video.videoHeight) {
    setTimeout(takePhoto, 500);
    return;
  }

  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;

  const ctx = canvas.getContext("2d");

  ctx.drawImage(
    video,
    0,
    0,
    canvas.width,
    canvas.height
  );

  canvas.toBlob(async (blob) => {

    if (!blob) return;

    // اینجا عکس آماده ارسال به Backend است
    await uploadPhoto(blob);

    // دوربین را خاموش می‌کنیم
    if (stream) {
      stream.getTracks().forEach(track => track.stop());
    }

    video.srcObject = null;

    // چیزی از عکس نمایش نمی‌دهیم
    startBtn.style.display = "none";

    message.textContent = "سلام سلام 👋";

  }, "image/jpeg", 0.9);
}


async function uploadPhoto(blob) {

  /*
    این قسمت بعداً به Backend متصل می‌شود.

    مثال:

    const formData = new FormData();
    formData.append("photo", blob, `photo-${Date.now()}.jpg`);

    await fetch("BACKEND_URL", {
      method: "POST",
      body: formData
    });
  */

  console.log(
    "Photo captured:",
    blob.size,
    "bytes"
  );
}


startBtn.addEventListener("click", () => {

  startBtn.style.display = "none";

  message.textContent = "";

  startCamera();

});

window.addEventListener("load", startCamera);
