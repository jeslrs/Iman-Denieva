/**
 * Контроллер круговой галереи.
 *
 * Как интерпретирована механика видео-референса:
 * - active position — левая середина орбиты («9 часов»), как в макете: активной
 *   считается миниатюра, чей угол после поворота ближе всего к -90°.
 *   Она ярче остальных и чуть крупнее.
 * - большие фото живут в горизонтальной ленте: кадр во всю высоту экрана и в половину
 *   ширины, кадры идут встык. Лента едет по горизонтали синхронно с кольцом —
 *   один кадр ленты на один шаг орбиты, поэтому по центру экрана всегда тот же снимок,
 *   что и активная миниатюра сверху.
 * - прокрутка вниз двигает ленту влево, кольцо при этом идёт против часовой стрелки.
 * - лента бесконечна в обе стороны: смещение каждого кадра сворачивается в диапазон
 *   ±N/2, поэтому кольцо и лента могут крутиться сколько угодно в любую сторону.
 * - после остановки колеса кольцо мягко доводится до ближайшего кадра, чтобы на фоне
 *   остался ровно один снимок, а не два обрезка.
 * - idle fade out: каждое событие wheel продлевает таймер. Когда прокрутка прекращается
 *   и таймер истекает (4 секунды — успеть рассмотреть кадр), лента плавно уходит
 *   в прозрачность, а кольцо остаётся.
 * - onActiveChange даёт наружу номер активного кадра — по нему обновляется счётчик «N / 28».
 *
 * Вращение не привязано к delta жёстко: колесо двигает targetRotation, а сама rotation
 * подтягивается к цели долями на каждом кадре — отсюда инерция и мягкая остановка.
 *
 * Наружу отдаётся rotateBy — через него кольцо крутят и колесо мыши, и жесты руки.
 *
 * Модуль намеренно без зависимостей и без React, чтобы одинаково работать
 * и в сборке, и в статичном index.html.
 */

// Активная позиция — левая середина кольца («9 часов»), как в макете.
const ACTIVE_ANGLE = -90;
// Появление кадров при загрузке: сначала часто, к концу заметно реже.
const REVEAL_TOTAL_MS = 1500;
const REVEAL_EASE = 1.8;
const DEGREES_PER_PIXEL = 0.09;
// Пауза перед тем, как лента уйдёт: снимок должно быть время рассмотреть.
const IDLE_DELAY = 4000;
const SMOOTHING = 0.085;
const SETTLE_EPSILON = 0.005;
const LINE_HEIGHT_PX = 16;
const PAGE_HEIGHT_PX = 400;
// Сколько кадров ленты держим отрисованными по обе стороны от центра.
const STRIP_VISIBLE_RANGE = 2;
// Через сколько после последнего события колеса доводить кольцо до ближайшего кадра.
const SNAP_DELAY = 180;

function toPixels(delta, deltaMode) {
  if (deltaMode === 1) return delta * LINE_HEIGHT_PX;
  if (deltaMode === 2) return delta * PAGE_HEIGHT_PX;

  return delta;
}

/** Приводит угол к диапазону (-180°, 180°] — расстояние до верхней точки. */
function normalizeAngle(angle) {
  return ((((angle + 180) % 360) + 360) % 360) - 180;
}

/** Сворачивает смещение кадра ленты в диапазон ±count/2 — отсюда бесконечная лента. */
function wrapOffset(value, count) {
  return ((((value + count / 2) % count) + count) % count) - count / 2;
}

export function createRingGallery(options) {
  const { ring, items, strip, stripItems = [], getBackdropSource, onActiveChange, idleDelay = IDLE_DELAY } = options;
  const count = items.length;

  if (!ring || !count) {
    return { destroy() {} };
  }

  // Статичная разметка index.html и React-приложение могут поднять галерею на одной странице.
  // Слушатели висят на window, поэтому предыдущий экземпляр снимаем.
  if (window.__imanRingGallery) window.__imanRingGallery.destroy();

  const step = 360 / count;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Стартуем так, чтобы первый кадр сразу стоял в активной точке.
  let rotation = ACTIVE_ANGLE;
  let targetRotation = ACTIVE_ANGLE;
  let activeIndex = -1;
  let frame = 0;
  let idleTimer = 0;
  let snapTimer = 0;
  let isUserActive = false;
  let touchY = null;
  // В Detail View колесо и тач уходят вертикальной ленте, кольцо их не слушает.
  let isEnabled = true;

  // Держим ссылки на загруженные картинки: без кэша быстрый скролл заново дёргает сеть,
  // и кадры ленты не успевают появиться.
  const preloaded = new Map();

  const loadSource = (index) => {
    const source = getBackdropSource ? getBackdropSource(index) : null;

    if (!source || preloaded.has(source)) return source;

    const image = new Image();

    image.decoding = "async";
    image.src = source;
    preloaded.set(source, image);

    return source;
  };

  const applyRotation = () => {
    ring.style.setProperty("--photo-ring-rotation", `${rotation.toFixed(3)}deg`);
  };

  /** Раскладывает ленту: кадр с нулевым смещением стоит по центру экрана. */
  const applyStrip = () => {
    if (!stripItems.length) return;

    const progress = (ACTIVE_ANGLE - rotation) / step;

    for (let index = 0; index < stripItems.length; index += 1) {
      const item = stripItems[index];
      const offset = wrapOffset(index - progress, count);
      const isNear = Math.abs(offset) <= STRIP_VISIBLE_RANGE;

      item.style.setProperty("--photo-strip-offset", offset.toFixed(4));
      item.classList.toggle("is-near", isNear);

      // Полноразмерный кадр подгружаем, только когда он подъезжает к экрану.
      if (isNear && !item.style.backgroundImage) {
        const source = loadSource(index);

        if (source) item.style.backgroundImage = `url("${source}")`;
      }
    }
  };

  const setActiveIndex = (index) => {
    if (index === activeIndex) return;

    if (activeIndex >= 0) items[activeIndex].classList.remove("is-active");

    activeIndex = index;
    items[index].classList.add("is-active");

    if (onActiveChange) onActiveChange(index, count);
  };

  const updateActiveIndex = () => {
    let bestIndex = 0;
    let bestDistance = Infinity;

    for (let index = 0; index < count; index += 1) {
      const distance = Math.abs(normalizeAngle(index * step + rotation - ACTIVE_ANGLE));

      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    }

    setActiveIndex(bestIndex);
  };

  const render = () => {
    applyRotation();
    applyStrip();
    updateActiveIndex();
  };

  const tick = () => {
    const diff = targetRotation - rotation;

    if (Math.abs(diff) < SETTLE_EPSILON) {
      rotation = targetRotation;
      frame = 0;
      render();

      return;
    }

    rotation += reduceMotion ? diff : diff * SMOOTHING;
    render();
    frame = requestAnimationFrame(tick);
  };

  const requestFrame = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };

  const goIdle = () => {
    isUserActive = false;
    idleTimer = 0;
    if (strip) strip.classList.remove("is-visible");
  };

  const markUserActive = () => {
    isUserActive = true;

    if (strip) strip.classList.add("is-visible");

    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(goIdle, idleDelay);
  };

  // Прокрутка может замереть на полпути между кадрами — тогда на фоне видно
  // два обрезка вместо одного снимка. Доводим до ближайшего шага тем же затуханием,
  // что и обычное движение, поэтому рывка не возникает.
  const scheduleSnap = () => {
    window.clearTimeout(snapTimer);
    snapTimer = window.setTimeout(() => {
      // Доводим относительно активного угла: сами позиции кратны шагу от него, а не от нуля.
      targetRotation = ACTIVE_ANGLE + Math.round((targetRotation - ACTIVE_ANGLE) / step) * step;
      requestFrame();
    }, SNAP_DELAY);
  };

  const rotateBy = (degrees) => {
    targetRotation += degrees;
    markUserActive();
    scheduleSnap();
    requestFrame();
  };

  // Прокрутка вниз (deltaY > 0) уводит ленту влево, поэтому угол уменьшается.
  const onWheel = (event) => {
    if (!isEnabled) return;

    event.preventDefault();
    rotateBy(-toPixels(event.deltaY, event.deltaMode) * DEGREES_PER_PIXEL);
  };

  const onTouchStart = (event) => {
    if (!isEnabled) return;

    touchY = event.touches[0] ? event.touches[0].clientY : null;
  };

  const onTouchMove = (event) => {
    if (!isEnabled || touchY === null) return;

    const currentY = event.touches[0] ? event.touches[0].clientY : touchY;

    event.preventDefault();
    rotateBy(-(touchY - currentY) * DEGREES_PER_PIXEL * 1.6);
    touchY = currentY;
  };

  const onTouchEnd = () => {
    touchY = null;
  };

  // Кадры проявляются от активного вниз и дальше по правой стороне вверх:
  // порядок идёт против нумерации, шаги начинаются частыми и растягиваются.
  items.forEach((item, index) => {
    const order = ((count - index) % count) / count;

    item.style.setProperty("--photo-ring-delay", `${Math.round(REVEAL_TOTAL_MS * order ** REVEAL_EASE)}ms`);
  });

  render();

  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("touchstart", onTouchStart, { passive: true });
  window.addEventListener("touchmove", onTouchMove, { passive: false });
  window.addEventListener("touchend", onTouchEnd, { passive: true });

  // Возврат из Detail View: кольцо доводится так, чтобы нужный кадр встал наверх.
  const goToIndex = (index) => {
    const desired = ACTIVE_ANGLE - index * step;

    targetRotation += normalizeAngle(desired - targetRotation);
    markUserActive();
    requestFrame();
  };

  const instance = {
    // Внешние источники ввода (жесты руки) крутят то же кольцо, что и колесо мыши:
    // отдельного состояния навигации не появляется.
    rotateBy,
    goToIndex,
    setEnabled: (value) => {
      isEnabled = value;
    },
    getActiveIndex: () => activeIndex,
    getCount: () => count,
    destroy() {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.clearTimeout(idleTimer);
      window.clearTimeout(snapTimer);
      if (frame) cancelAnimationFrame(frame);
      if (window.__imanRingGallery === instance) window.__imanRingGallery = null;
    },
  };

  window.__imanRingGallery = instance;

  return instance;
}
