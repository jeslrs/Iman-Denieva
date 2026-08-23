/**
 * Detail View — крупный просмотр кадра с бесконечной вертикальной лентой.
 *
 * Лента циклическая и виртуальная: в DOM живут всего три слота (предыдущий,
 * текущий, следующий), их индексы переназначаются по мере движения. Поэтому
 * у ленты нет ни начала, ни конца, а в памяти никогда не висит вся коллекция.
 *
 * Позиция — дробный индекс: 4.3 значит «кадр 4, уехавший на треть вверх».
 * Колесо, тач и жесты руки двигают target, а position подтягивается к нему
 * долями на каждом кадре — та же физика, что у кольца на главном экране,
 * поэтому переключение между режимами ощущается одинаково.
 *
 * Модуль без зависимостей и без React: его используют и сборка, и index.html.
 */

const SMOOTHING = 0.14;
const SETTLE_EPSILON = 0.0008;
// Сколько пикселей прокрутки приходится на один кадр.
const PIXELS_PER_PHOTO = 440;
const LINE_HEIGHT_PX = 16;
const PAGE_HEIGHT_PX = 400;
// Через сколько после последнего движения доводить кадр до центра.
const SNAP_DELAY = 220;
const TOUCH_MULTIPLIER = 2.2;
// Насколько доводка «подыгрывает» направлению движения: сдвинув кадр на четверть
// в сторону следующего, пользователь получает следующий, а не откат назад.
const SNAP_BIAS = 0.26;
// Быстрый свайп докидывает кадр, даже если палец прошёл небольшое расстояние.
const FLICK_VELOCITY = 0.45;
const FLICK_UNITS = 0.5;

function toPixels(delta, deltaMode) {
  if (deltaMode === 1) return delta * LINE_HEIGHT_PX;
  if (deltaMode === 2) return delta * PAGE_HEIGHT_PX;

  return delta;
}

function wrapIndex(index, count) {
  return ((index % count) + count) % count;
}

export function createDetailView(options) {
  const { root, slots = [], getSource, getCount, onIndexChange, onOpenChange } = options;

  if (!root || slots.length < 3) {
    return {
      open() {},
      close() {},
      scrollByUnits() {},
      isOpen: () => false,
      getIndex: () => 0,
      destroy() {},
    };
  }

  let position = 0;
  let target = 0;
  let reportedIndex = -1;
  let frame = 0;
  let snapTimer = 0;
  let isOpen = false;
  let touchY = null;
  let touchTime = 0;
  let touchVelocity = 0;
  let direction = 0;

  // Кэш прогретых картинок: без него на быстрой прокрутке кадр моргает чёрным.
  const preloaded = new Map();

  const preload = (index) => {
    const source = getSource(wrapIndex(index, getCount()));

    if (!source || preloaded.has(source)) return;

    const image = new Image();

    image.decoding = "async";
    image.src = source;
    preloaded.set(source, image);
  };

  const layout = () => {
    const count = getCount();
    const base = Math.round(position);

    slots.forEach((slot, slotIndex) => {
      const offset = slotIndex - 1;
      const index = wrapIndex(base + offset, count);
      const shift = (base + offset - position) * 100;
      const image = slot.querySelector("img");
      const source = getSource(index);

      slot.style.transform = `translate3d(0, ${shift.toFixed(3)}%, 0)`;
      slot.dataset.index = String(index);

      if (image && source && slot.dataset.source !== source) {
        slot.dataset.source = source;
        image.src = source;
      }
    });

    const current = wrapIndex(base, count);

    if (current !== reportedIndex) {
      reportedIndex = current;
      preload(base - 2);
      preload(base + 2);
      if (onIndexChange) onIndexChange(current);
    }
  };

  const tick = () => {
    const diff = target - position;

    if (Math.abs(diff) < SETTLE_EPSILON) {
      position = target;
      frame = 0;
      layout();

      return;
    }

    position += diff * SMOOTHING;
    layout();
    frame = requestAnimationFrame(tick);
  };

  const requestFrame = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };

  // Остановились между кадрами — мягко доводим текущий в центр экрана.
  const scheduleSnap = () => {
    window.clearTimeout(snapTimer);
    snapTimer = window.setTimeout(() => {
      target = Math.round(target + direction * SNAP_BIAS);
      direction = 0;
      requestFrame();
    }, SNAP_DELAY);
  };

  const scrollByUnits = (units) => {
    if (!isOpen || !units) return;

    direction = Math.sign(units);
    target += units;
    scheduleSnap();
    requestFrame();
  };

  const onWheel = (event) => {
    if (!isOpen) return;

    event.preventDefault();
    scrollByUnits(toPixels(event.deltaY, event.deltaMode) / PIXELS_PER_PHOTO);
  };

  const onTouchStart = (event) => {
    if (!isOpen) return;

    touchY = event.touches[0] ? event.touches[0].clientY : null;
    touchTime = performance.now();
    touchVelocity = 0;
  };

  const onTouchMove = (event) => {
    if (!isOpen || touchY === null) return;

    const currentY = event.touches[0] ? event.touches[0].clientY : touchY;
    const now = performance.now();
    const elapsed = Math.max(1, now - touchTime);

    event.preventDefault();
    touchVelocity = (touchY - currentY) / elapsed;
    touchTime = now;
    scrollByUnits(((touchY - currentY) * TOUCH_MULTIPLIER) / PIXELS_PER_PHOTO);
    touchY = currentY;
  };

  const onTouchEnd = () => {
    // Резкий свайп засчитываем целиком, даже если палец прошёл немного.
    if (Math.abs(touchVelocity) > FLICK_VELOCITY) {
      scrollByUnits(Math.sign(touchVelocity) * FLICK_UNITS);
    }

    touchY = null;
    touchVelocity = 0;
  };

  const open = (index = 0) => {
    position = index;
    target = index;
    reportedIndex = -1;
    isOpen = true;
    preload(index - 1);
    preload(index + 1);
    layout();
    root.classList.add("is-open");
    if (onOpenChange) onOpenChange(true);
  };

  const close = () => {
    if (!isOpen) return;

    isOpen = false;
    window.clearTimeout(snapTimer);
    root.classList.remove("is-open");
    if (onOpenChange) onOpenChange(false);
  };

  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("touchstart", onTouchStart, { passive: true });
  window.addEventListener("touchmove", onTouchMove, { passive: false });
  window.addEventListener("touchend", onTouchEnd, { passive: true });

  return {
    open,
    close,
    scrollByUnits,
    isOpen: () => isOpen,
    getIndex: () => wrapIndex(Math.round(position), getCount()),
    destroy() {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.clearTimeout(snapTimer);
      if (frame) cancelAnimationFrame(frame);
    },
  };
}
