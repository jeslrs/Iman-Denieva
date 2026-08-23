/**
 * Отрисовка кисти в техническом preview: чёрное поле, точки суставов и линии между ними.
 *
 * Кадрирование повторяет camera preview (object-fit: cover) и его зеркальность,
 * поэтому рука в обоих окнах стоит в одном и том же месте и одного размера —
 * два окна читаются как пара «сырое видео» и «то, что видит трекер».
 *
 * Модуль без зависимостей и без React: его используют и сборка, и статичный index.html.
 */

export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

const FINGERTIPS = new Set([4, 8, 12, 16, 20]);
const LINE_COLOR = "rgba(255, 255, 255, 0.72)";
const POINT_COLOR = "#fff";

/** Подгоняет размер буфера канваса под его CSS-размер и плотность экрана. */
export function resizeCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();

  // Канвас может быть ещё не разложен (стили не применились, окно скрыто на узком экране).
  // Тогда не трогаем буфер: обнулив его, мы бы стёрли уже нарисованный кадр.
  if (rect.width === 0 || rect.height === 0) {
    return { width: canvas.width, height: canvas.height };
  }

  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(rect.width * ratio);
  const height = Math.round(rect.height * ratio);

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  return { width, height };
}

export function drawHands(canvas, hands, options = {}) {
  const context = canvas.getContext("2d");

  if (!context) return;

  const { width, height } = resizeCanvas(canvas);

  if (!width || !height) return;

  const { sourceWidth = 4, sourceHeight = 3, mirrored = true, pinching = false, progress = 0 } = options;

  context.clearRect(0, 0, width, height);

  // Удержание раскрытой ладони: тонкое кольцо в углу окна заполняется по кругу.
  if (progress > 0) {
    const unit = Math.min(width, height);
    const radius = unit * 0.13;
    const cx = width - radius - unit * 0.08;
    const cy = height - radius - unit * 0.08;

    context.lineWidth = Math.max(1, unit * 0.014);
    context.strokeStyle = "rgba(255, 255, 255, 0.25)";
    context.beginPath();
    context.arc(cx, cy, radius, 0, Math.PI * 2);
    context.stroke();

    context.strokeStyle = "#fff";
    context.beginPath();
    context.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, progress));
    context.stroke();
  }

  if (!hands || hands.length === 0) return;

  // «Cover»: кадр заполняет окно целиком, лишнее уходит за края — как у видео рядом.
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  const drawWidth = sourceWidth * scale;
  const drawHeight = sourceHeight * scale;
  const toX = (x) => width / 2 + (mirrored ? -1 : 1) * (x - 0.5) * drawWidth;
  const toY = (y) => height / 2 + (y - 0.5) * drawHeight;
  const unit = Math.min(width, height);

  // Во время pinch скелет становится чуть тоньше и мельче — этого хватает как отклика.
  const pointScale = pinching ? 0.78 : 1;

  context.lineWidth = Math.max(1, unit * (pinching ? 0.009 : 0.012));
  context.lineCap = "round";
  context.lineJoin = "round";

  hands.forEach((hand) => {
    const landmarks = hand.landmarks || hand;

    if (!landmarks || landmarks.length < 21) return;

    context.strokeStyle = pinching ? "rgba(255, 255, 255, 0.5)" : LINE_COLOR;
    context.beginPath();

    HAND_CONNECTIONS.forEach(([from, to]) => {
      const start = landmarks[from];
      const end = landmarks[to];

      if (!start || !end) return;

      context.moveTo(toX(start.x), toY(start.y));
      context.lineTo(toX(end.x), toY(end.y));
    });

    context.stroke();
    context.fillStyle = POINT_COLOR;

    landmarks.forEach((landmark, index) => {
      const radius = unit * (FINGERTIPS.has(index) ? 0.026 : 0.017) * pointScale;

      context.beginPath();
      context.arc(toX(landmark.x), toY(landmark.y), radius, 0, Math.PI * 2);
      context.fill();
    });
  });
}
