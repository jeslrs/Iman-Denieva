/**
 * Распознавание жестов для управления галереей.
 *
 * Жестов намеренно три, как в задании:
 *   движение по горизонтали → вращение кольца,
 *   pinch (большой + указательный) → открыть активный кадр,
 *   раскрытая ладонь с удержанием → назад.
 *
 * Модуль ничего не знает о галерее: он только считает и отдаёт значения наружу,
 * поэтому рука становится ещё одним источником ввода для той же механики,
 * которой управляет колесо мыши.
 *
 * Координаты MediaPipe заметно дрожат, поэтому положение ладони сглаживается
 * экспоненциально, а у pinch и ладони — гистерезис, чтобы состояние не мигало.
 */

const SMOOTHING = 0.15;
// Градусов поворота на единицу нормализованной ширины кадра.
const DEGREES_PER_UNIT = 200;
// Меньше этого считаем дрожанием, а не движением.
const MOVE_DEADZONE = 0.0016;
// В Detail View рука листает по вертикали: сколько кадров на единицу движения.
const PHOTOS_PER_UNIT = 5;
// Небольшой доворот по инерции, когда рука остановилась.
const FLING_FACTOR = 5;
const VELOCITY_SMOOTHING = 0.25;
// Пороги с запасом друг от друга (гистерезис): сведение засчитывается при 0.32,
// а отпускание — только при 0.5, иначе состояние мигает на дрожащих координатах.
// Верхний порог не задираем: у сжатой кисти большой палец и так лежит близко
// к указательному, и при 0.55 жест «залипал» бы после первого срабатывания.
const PINCH_ON = 0.32;
const PINCH_OFF = 0.5;
const OPEN_PALM_FINGERS = 4;
const OPEN_PALM_HOLD_MS = 600;

const PALM_POINTS = [0, 5, 9, 13, 17];
const FINGERS = [
  { tip: 8, pip: 6 },
  { tip: 12, pip: 10 },
  { tip: 16, pip: 14 },
  { tip: 20, pip: 18 },
];

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function getPalmCenter(landmarks) {
  const sum = PALM_POINTS.reduce(
    (acc, index) => ({ x: acc.x + landmarks[index].x, y: acc.y + landmarks[index].y }),
    { x: 0, y: 0 },
  );

  return { x: sum.x / PALM_POINTS.length, y: sum.y / PALM_POINTS.length };
}

/** Отношение расстояния между пальцами к размеру ладони — не зависит от удалённости руки. */
function getPinchRatio(landmarks) {
  const handScale = distance(landmarks[0], landmarks[9]) || 0.0001;

  return distance(landmarks[4], landmarks[8]) / handScale;
}

/** Палец считаем разогнутым, если кончик дальше от запястья, чем средний сустав. */
function countExtendedFingers(landmarks) {
  const wrist = landmarks[0];

  return FINGERS.reduce(
    (count, finger) =>
      distance(landmarks[finger.tip], wrist) > distance(landmarks[finger.pip], wrist) * 1.08
        ? count + 1
        : count,
    0,
  );
}

export function createHandGestureController(options = {}) {
  const {
    onRotate,
    onNavigate,
    onSelect,
    onBack,
    onStateChange,
    onProgress,
    degreesPerUnit = DEGREES_PER_UNIT,
    holdDuration = OPEN_PALM_HOLD_MS,
  } = options;

  let smoothX = null;
  let smoothY = null;
  let previousX = null;
  let previousY = null;
  // gallery — рука крутит кольцо, detail — листает вертикальную ленту.
  let mode = "gallery";
  let velocity = 0;
  let isPinching = false;
  let palmHoldStart = 0;
  let hasFiredBack = false;
  let state = "idle";
  let wasMoving = false;

  const setState = (next) => {
    if (next === state) return;

    state = next;
    if (onStateChange) onStateChange(state);
  };

  const setProgress = (value) => {
    if (onProgress) onProgress(value);
  };

  const reset = () => {
    smoothX = null;
    smoothY = null;
    previousX = null;
    previousY = null;
    velocity = 0;
    isPinching = false;
    palmHoldStart = 0;
    hasFiredBack = false;
    wasMoving = false;
    setProgress(0);
    setState("idle");
  };

  /** Вызывается на каждом кадре трекинга. hands — массив кистей MediaPipe. */
  const update = (hands, timestamp = performance.now()) => {
    const hand = hands && hands.length ? hands[0] : null;
    const landmarks = hand ? hand.landmarks || hand : null;

    if (!landmarks || landmarks.length < 21) {
      reset();

      return;
    }

    const palm = getPalmCenter(landmarks);
    const pinchRatio = getPinchRatio(landmarks);
    const extendedFingers = countExtendedFingers(landmarks);

    smoothX = smoothX === null ? palm.x : smoothX + (palm.x - smoothX) * SMOOTHING;
    smoothY = smoothY === null ? palm.y : smoothY + (palm.y - smoothY) * SMOOTHING;

    // pinch: срабатывает один раз на сведение, повтор — только после разжатия.
    if (!isPinching && pinchRatio < PINCH_ON) {
      isPinching = true;
      palmHoldStart = 0;
      setProgress(0);
      setState("pinching");
      if (onSelect) onSelect();
    } else if (isPinching && pinchRatio > PINCH_OFF) {
      isPinching = false;
      setState("idle");
    }

    if (isPinching) {
      previousX = smoothX;
      previousY = smoothY;
      velocity = 0;
      wasMoving = false;

      return;
    }

    // Раскрытая ладонь с удержанием — «назад».
    const isOpenPalm = extendedFingers >= OPEN_PALM_FINGERS && pinchRatio > PINCH_OFF;

    if (isOpenPalm) {
      if (!palmHoldStart) palmHoldStart = timestamp;

      const held = timestamp - palmHoldStart;

      setState("openPalm");
      setProgress(Math.min(1, held / holdDuration));

      if (held >= holdDuration && !hasFiredBack) {
        hasFiredBack = true;
        setProgress(1);
        if (onBack) onBack();
      }

      previousX = smoothX;
      previousY = smoothY;
      velocity = 0;
      wasMoving = false;

      return;
    }

    palmHoldStart = 0;
    hasFiredBack = false;
    setProgress(0);

    if (previousX === null || previousY === null) {
      previousX = smoothX;
      previousY = smoothY;

      return;
    }

    const deltaX = smoothX - previousX;
    const deltaY = smoothY - previousY;

    previousX = smoothX;
    previousY = smoothY;

    // В Detail View горизонталь больше не нужна: рука вверх — следующий кадр, вниз — предыдущий.
    if (mode === "detail") {
      if (Math.abs(deltaY) > MOVE_DEADZONE) {
        setState("moving");
        if (onNavigate) onNavigate(-deltaY * PHOTOS_PER_UNIT);
      } else {
        setState("idle");
      }

      return;
    }

    if (Math.abs(deltaX) > MOVE_DEADZONE) {
      velocity += (deltaX - velocity) * VELOCITY_SMOOTHING;
      wasMoving = true;
      setState("moving");
      if (onRotate) onRotate(deltaX * degreesPerUnit);

      return;
    }

    // Рука остановилась — добавляем небольшой доворот, дальше кольцо само доводится до кадра.
    if (wasMoving) {
      wasMoving = false;

      if (onRotate && Math.abs(velocity) > MOVE_DEADZONE) {
        onRotate(velocity * degreesPerUnit * FLING_FACTOR);
      }
    }

    velocity = 0;
    setState("idle");
  };

  return {
    update,
    reset,
    setMode: (next) => {
      mode = next;
      previousX = null;
      previousY = null;
    },
    getState: () => state,
  };
}
