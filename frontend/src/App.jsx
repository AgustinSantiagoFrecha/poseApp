import { useEffect, useRef, useState } from "react";

// Conexiones del esqueleto de MediaPipe (33 puntos).
const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 7], [0, 4], [4, 5], [5, 6], [6, 8], [9, 10],
  [11, 12], [11, 13], [13, 15], [15, 17], [15, 19], [15, 21], [17, 19],
  [12, 14], [14, 16], [16, 18], [16, 20], [16, 22], [18, 20],
  [11, 23], [12, 24], [23, 24], [23, 25], [24, 26], [25, 27], [26, 28],
  [27, 29], [28, 30], [29, 31], [30, 32], [27, 31], [28, 32],
];

const TARGET_FPS = 10;
const MIN_INTERVAL = 1000 / TARGET_FPS;
const SEND_WIDTH = 320;
const JPEG_QUALITY = 0.7;
const MIN_VISIBILITY = 0.3;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getInitialTheme() {
  try {
    const saved = localStorage.getItem("theme");
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Sin almacenamiento disponible.
  }

  return window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function cameraErrorMessage(err) {
  if (!navigator.mediaDevices?.getUserMedia) {
    return "El navegador bloquea la cámara. Abrí la página desde localhost o HTTPS.";
  }

  switch (err?.name) {
    case "NotAllowedError":
      return "No diste permiso para usar la cámara.";
    case "NotFoundError":
      return "No se encontró ninguna cámara.";
    case "NotReadableError":
      return "La cámara está siendo usada por otra aplicación.";
    default:
      return "No se pudo encender la cámara.";
  }
}

function grabFrame(video, canvas) {
  const scale = SEND_WIDTH / video.videoWidth;

  canvas.width = SEND_WIDTH;
  canvas.height = Math.round(video.videoHeight * scale);

  canvas.getContext("2d").drawImage(
    video,
    0,
    0,
    canvas.width,
    canvas.height
  );

  return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}

function clearOverlay(canvas) {
  if (!canvas) return;

  canvas.getContext("2d").clearRect(
    0,
    0,
    canvas.width,
    canvas.height
  );
}

// Dibuja el esqueleto tanto sobre videos como sobre imágenes.
function drawPose(canvas, source, landmarks) {
  const w = source.videoWidth || source.naturalWidth;
  const h = source.videoHeight || source.naturalHeight;

  if (!w || !h) return;

  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, w, h);

  if (!landmarks.length) return;

  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(2, w / 200);
  ctx.strokeStyle = "#2dd4bf";
  ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
  ctx.shadowBlur = 4;

  for (const [a, b] of CONNECTIONS) {
    const p = landmarks[a];
    const q = landmarks[b];

    if (
      !p ||
      !q ||
      p.visibility < MIN_VISIBILITY ||
      q.visibility < MIN_VISIBILITY
    ) {
      continue;
    }

    ctx.beginPath();
    ctx.moveTo(p.x * w, p.y * h);
    ctx.lineTo(q.x * w, q.y * h);
    ctx.stroke();
  }

  ctx.fillStyle = "#ffffff";

  for (const p of landmarks) {
    if (p.visibility < MIN_VISIBILITY) continue;

    ctx.beginPath();
    ctx.arc(
      p.x * w,
      p.y * h,
      Math.max(3, w / 150),
      0,
      Math.PI * 2
    );
    ctx.fill();
  }
}

function Switch({ label, hint, checked, onChange, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="switch"
      onClick={onChange}
      disabled={disabled}
    >
      <span>
        <span className="label">{label}</span>
        <span className="hint">{hint}</span>
      </span>

      <span className="track" aria-hidden="true" />
    </button>
  );
}

export default function App() {
  const videoRef = useRef(null);
  const imageRef = useRef(null);
  const overlayRef = useRef(null);
  const streamRef = useRef(null);
  const poseRef = useRef([]);

  const [theme, setTheme] = useState(getInitialTheme);
  const [cameraOn, setCameraOn] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [error, setError] = useState("");

  const [videoSize, setVideoSize] = useState({ w: 4, h: 3 });
  const [imageSize, setImageSize] = useState({ w: 4, h: 3 });

  const [imageSrc, setImageSrc] = useState("");
  const [imageData, setImageData] = useState("");
  const [imageName, setImageName] = useState("");
  const [imageLandmarks, setImageLandmarks] = useState([]);
  const [imageAnalyzed, setImageAnalyzed] = useState(false);
  const [analyzingImage, setAnalyzingImage] = useState(false);

  const [stats, setStats] = useState(null);

  // Tema claro / oscuro.
  useEffect(() => {
    document.documentElement.dataset.theme = theme;

    try {
      localStorage.setItem("theme", theme);
    } catch {
      // Ignorar.
    }
  }, [theme]);

  // Apagar la cámara al salir de la página.
  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  async function startCamera() {
    setError("");

    // Si había una imagen seleccionada, dejamos el visor libre.
    setImageSrc("");
    setImageData("");
    setImageName("");
    setImageLandmarks([]);
    setImageAnalyzed(false);
    setStats(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: "user",
        },
        audio: false,
      });

      streamRef.current = stream;

      const video = videoRef.current;
      video.srcObject = stream;

      await video.play();

      setVideoSize({
        w: video.videoWidth || 4,
        h: video.videoHeight || 3,
      });

      setCameraOn(true);
    } catch (err) {
      setError(cameraErrorMessage(err));
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    poseRef.current = [];
    clearOverlay(overlayRef.current);

    setDetecting(false);
    setCameraOn(false);
    setStats(null);
    setError("");
  }

  // Selección y carga de una imagen.
  function handleImageFile(event) {
    const file = event.target.files?.[0];

    // Permite volver a seleccionar el mismo archivo.
    event.target.value = "";

    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setError("Seleccioná un archivo de imagen válido.");
      return;
    }

    // El Base64 no debe superar el límite del backend.
    if (file.size > 3_500_000) {
      setError("La imagen es demasiado grande. Probá con una de menos de 3,5 MB.");
      return;
    }

    if (cameraOn) {
      stopCamera();
    }

    setError("");
    setStats(null);
    setImageLandmarks([]);
    setImageAnalyzed(false);
    clearOverlay(overlayRef.current);

    const reader = new FileReader();

    reader.onload = () => {
      const data = String(reader.result);
      const img = new Image();

      img.onload = () => {
        setImageSize({
          w: img.naturalWidth,
          h: img.naturalHeight,
        });

        setImageSrc(data);
        setImageData(data);
        setImageName(file.name);
      };

      img.onerror = () => {
        setError("No se pudo abrir la imagen.");
      };

      img.src = data;
    };

    reader.onerror = () => {
      setError("No se pudo leer el archivo.");
    };

    reader.readAsDataURL(file);
  }

  // Envía la imagen seleccionada al mismo endpoint de la cámara.
  async function analyzeImage() {
    if (!imageData || analyzingImage) return;

    setAnalyzingImage(true);
    setError("");
    setImageAnalyzed(false);

    try {
      const res = await fetch("/api/pose", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          image: imageData,
        }),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const { landmarks } = await res.json();

      setImageLandmarks(landmarks);
      setImageAnalyzed(true);

      setStats({
        latency: 0,
        fps: null,
        person: landmarks.length > 0,
        visible: landmarks.filter(
          (p) => p.visibility >= MIN_VISIBILITY
        ).length,
      });
    } catch {
      setError("No se pudo analizar la imagen. Revisá que uvicorn esté corriendo.");
    } finally {
      setAnalyzingImage(false);
    }
  }

  function removeImage() {
    setImageSrc("");
    setImageData("");
    setImageName("");
    setImageLandmarks([]);
    setImageAnalyzed(false);
    setStats(null);
    setError("");

    clearOverlay(overlayRef.current);
  }

  // Dibujo de los puntos sobre una imagen estática.
  useEffect(() => {
    if (!imageSrc) return;

    const image = imageRef.current;

    if (image?.complete) {
      drawPose(overlayRef.current, image, imageLandmarks);
    }
  }, [imageSrc, imageLandmarks, imageSize]);

  // Envío de frames de la cámara.
  useEffect(() => {
    if (!detecting || !cameraOn) {
      poseRef.current = [];
      clearOverlay(overlayRef.current);
      setStats(null);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const capture = document.createElement("canvas");

    async function loop() {
      let prevStart = null;
      let latency = null;
      let fps = null;

      while (!cancelled) {
        const video = videoRef.current;

        if (!video || video.readyState < 2 || !video.videoWidth) {
          await sleep(50);
          continue;
        }

        const t0 = performance.now();

        try {
          const image = grabFrame(video, capture);

          const res = await fetch("/api/pose", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ image }),
            signal: controller.signal,
          });

          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }

          const { landmarks } = await res.json();

          if (cancelled) break;

          poseRef.current = landmarks;

          const frameLatency = performance.now() - t0;

          latency =
            latency === null
              ? frameLatency
              : latency * 0.8 + frameLatency * 0.2;

          if (prevStart !== null) {
            const frameFps = 1000 / (t0 - prevStart);

            fps =
              fps === null
                ? frameFps
                : fps * 0.8 + frameFps * 0.2;
          }

          prevStart = t0;

          setError("");

          setStats({
            latency,
            fps,
            person: landmarks.length > 0,
            visible: landmarks.filter(
              (p) => p.visibility >= MIN_VISIBILITY
            ).length,
          });

          const elapsed = performance.now() - t0;

          if (elapsed < MIN_INTERVAL) {
            await sleep(MIN_INTERVAL - elapsed);
          }
        } catch {
          if (cancelled) break;

          setError(
            "No se pudo conectar con el servidor. Revisá que uvicorn esté corriendo."
          );

          await sleep(1000);
        }
      }
    }

    loop();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [detecting, cameraOn]);

  // Dibujo continuo para la cámara.
  useEffect(() => {
    if (!detecting || !cameraOn) return;

    let rafId;

    function frame() {
      const video = videoRef.current;
      const canvas = overlayRef.current;

      if (video && canvas) {
        drawPose(canvas, video, poseRef.current);
      }

      rafId = requestAnimationFrame(frame);
    }

    rafId = requestAnimationFrame(frame);

    return () => cancelAnimationFrame(rafId);
  }, [detecting, cameraOn]);

  const cameraHint = cameraOn ? "Encendida" : "Apagada";

  const detectHint = imageSrc
    ? analyzingImage
      ? "Analizando imagen..."
      : imageAnalyzed
        ? "Volver a analizar imagen"
        : "Analizar imagen seleccionada"
    : !cameraOn
      ? "Primero encendé la cámara"
      : detecting
        ? "Analizando cada frame"
        : "En pausa";

  return (
    <main className="app">
      <header>
        <h1>Detección de pose</h1>
      </header>

      <div className="layout">
        <div
          className="stage"
          style={{
            aspectRatio: imageSrc
              ? `${imageSize.w} / ${imageSize.h}`
              : `${videoSize.w} / ${videoSize.h}`,
          }}
        >
          <video
            ref={videoRef}
            className="mirror"
            playsInline
            muted
            style={{ display: cameraOn ? "block" : "none" }}
          />

          {imageSrc && (
            <img
              ref={imageRef}
              src={imageSrc}
              alt="Imagen seleccionada para analizar"
              onLoad={() =>
                drawPose(
                  overlayRef.current,
                  imageRef.current,
                  imageLandmarks
                )
              }
            />
          )}

          <canvas
            ref={overlayRef}
            className={cameraOn ? "mirror" : ""}
          />

          {!cameraOn && !imageSrc && (
            <div className="placeholder">
              <p>Encendé la cámara o cargá una imagen para empezar</p>
            </div>
          )}
        </div>

        <aside className="panel">
          <div className="image-tools">
            <label className="upload-button">
              Cargar imagen
              <input
                type="file"
                accept="image/*"
                onChange={handleImageFile}
              />
            </label>

            {imageSrc && (
              <button
                type="button"
                className="remove-button"
                onClick={removeImage}
              >
                Quitar imagen
              </button>
            )}
          </div>

          {imageName && (
            <p className="image-name" title={imageName}>
              Archivo: {imageName}
            </p>
          )}

          <div className="controls">
            <Switch
              label="Cámara"
              hint={cameraHint}
              checked={cameraOn}
              onChange={cameraOn ? stopCamera : startCamera}
            />

            <Switch
              label="Detectar pose"
              hint={detectHint}
              checked={imageSrc ? imageAnalyzed : detecting}
              disabled={!cameraOn && !imageSrc || analyzingImage}
              onChange={
                imageSrc
                  ? analyzeImage
                  : () => setDetecting((d) => !d)
              }
            />

            <Switch
              label="Modo nocturno"
              hint={theme === "dark" ? "Tema oscuro" : "Tema claro"}
              checked={theme === "dark"}
              onChange={() =>
                setTheme((t) => (t === "dark" ? "light" : "dark"))
              }
            />
          </div>

          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}

          <dl className="metrics">
            <div>
              <dt>Cuadros por segundo</dt>
              <dd>
                {stats && stats.fps !== null
                  ? stats.fps.toFixed(1)
                  : "—"}
              </dd>
            </div>

            <div>
              <dt>Latencia por frame</dt>
              <dd>
                {stats
                  ? stats.latency === 0
                    ? "—"
                    : `${Math.round(stats.latency)} ms`
                  : "—"}
              </dd>
            </div>

            <div>
              <dt>Puntos visibles</dt>
              <dd>
                {stats
                  ? stats.person
                    ? `${stats.visible} de 33`
                    : "Sin persona"
                  : "—"}
              </dd>
            </div>
          </dl>
        </aside>
      </div>
    </main>
  );
}