/**
 * Режим управления рукой для статичной версии страницы.
 *
 * Камера и MediaPipe поднимаются только при включении режима: библиотека грузится
 * динамическим import(), поэтому обычный посетитель её не скачивает.
 * Отрисовка landmarks — общий модуль drawHands.js, тот же, что и в React-сборке.
 */
import { drawHands } from "./drawHands.js";
import { createHandGestureController } from "./handGestures.js";

const MEDIAPIPE_VERSION = "0.10.12";
const MEDIAPIPE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}`;
const WASM_URL = `${MEDIAPIPE_URL}/wasm`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const DETECTION_INTERVAL_MS = 24;

export function createHandModePreview({ root, video, canvas, onStateChange, onRotate, onNavigate, onSelect, onBack, onGesture }) {
  let stream = null;
  let landmarker = null;
  let frameId = 0;
  let lastDetection = 0;
  let isActive = false;
  let gestureState = "idle";
  let holdProgress = 0;

  // Жесты не заводят свою навигацию: onRotate дергает то же кольцо, что и колесо мыши.
  const gestures = createHandGestureController({
    onRotate,
    onNavigate,
    onSelect,
    onBack,
    onStateChange: (state) => {
      gestureState = state;
      if (onGesture) onGesture(state);
    },
    onProgress: (value) => {
      holdProgress = value;
    },
  });

  const notify = (state) => {
    if (onStateChange) onStateChange(state);
  };

  const loadLandmarker = async () => {
    if (landmarker) return landmarker;

    const { FilesetResolver, HandLandmarker } = await import(/* @vite-ignore */ MEDIAPIPE_URL);
    const vision = await FilesetResolver.forVisionTasks(WASM_URL);
    const options = {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.35,
      minHandPresenceConfidence: 0.35,
      minTrackingConfidence: 0.35,
    };

    try {
      landmarker = await HandLandmarker.createFromOptions(vision, options);
    } catch {
      // На части машин GPU-делегат недоступен — тихо откатываемся на CPU.
      landmarker = await HandLandmarker.createFromOptions(vision, {
        ...options,
        baseOptions: { ...options.baseOptions, delegate: "CPU" },
      });
    }

    return landmarker;
  };

  const loop = (timestamp = performance.now()) => {
    if (!isActive) return;

    if (landmarker && video.readyState >= 2 && video.videoWidth > 0 && timestamp - lastDetection >= DETECTION_INTERVAL_MS) {
      lastDetection = timestamp;

      const result = landmarker.detectForVideo(video, timestamp);
      const hands = (result.landmarks || []).map((landmarks) => ({ landmarks }));

      gestures.update(hands, timestamp);

      drawHands(canvas, hands, {
        sourceWidth: video.videoWidth,
        sourceHeight: video.videoHeight,
        mirrored: true,
        pinching: gestureState === "pinching",
        progress: holdProgress,
      });
    }

    frameId = requestAnimationFrame(loop);
  };

  const start = async () => {
    if (isActive) return;

    isActive = true;
    notify("requesting");

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      });
    } catch (error) {
      isActive = false;
      notify("denied");

      return;
    }

    video.srcObject = stream;
    await video.play().catch(() => {});

    root.classList.add("is-visible");
    notify("ready");

    try {
      await loadLandmarker();
    } catch {
      // Камера уже показывает картинку — трекер просто останется пустым.
      notify("tracker-error");
    }

    if (isActive) loop();
  };

  const stop = () => {
    isActive = false;
    gestures.reset();
    cancelAnimationFrame(frameId);
    root.classList.remove("is-visible");

    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }

    video.srcObject = null;
    drawHands(canvas, null);
    notify("idle");
  };

  return {
    toggle: () => (isActive ? stop() : start()),
    start,
    stop,
    // В Detail View та же рука листает вертикальную ленту вместо вращения кольца.
    setDetail: (value) => gestures.setMode(value ? "detail" : "gallery"),
    isActive: () => isActive,
  };
}
