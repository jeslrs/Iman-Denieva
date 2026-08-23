/**
 * Подписи к кадрам: индекс массива = позиция в кольце (кадр 1 — это индекс 0).
 * Показываются слева по центру и меняются вместе с активным кадром;
 * номер кадра не дублируем — он и так стоит справа как «N / 28».
 */
export const PHOTO_TITLES = [
  "2022 Untitled / Editorial",
  "2024 Untitled / Editorial",
  "2023 Gerem / Campaign",
  "2022 Boomzi / Campaign",
  "2023 Gerem / Campaign",
  "2023 Untitled / Editorial",
  "2023 Untitled / Editorial",
  "2022 Boomzi / Campaign",
  "2021 Untitled / Editorial",
  "2023 Untitled / Editorial",
  "2023 Gerem / Campaign",
  "2023 Untitled / Editorial",
  "2024 Untitled / Editorial",
  "2023 Untitled / Editorial",
  "2023 Gerem / Campaign",
  "2026 Gerem / Campaign",
  "2026 Untitled / Editorial",
  "2026 Untitled / Editorial",
  "2024 Mayralla / Campaign",
  "2023 Mayralla / Campaign",
  "2023 Mayralla / Campaign",
  "2022 Untitled / Editorial",
  "2022 Mayralla / Campaign",
  "2021 Untitled / Editorial",
  "2024 Mayralla / Campaign",
  "2024 Gerem / Campaign",
  "2022 Mayralla / Campaign",
  "2022 Mayralla / Campaign",
];

export function getPhotoTitle(index) {
  return PHOTO_TITLES[index] ?? "";
}

// На телефоне подпись разводится по строке: год слева, название по центру.
export function getPhotoYear(index) {
  return getPhotoTitle(index).split(" ")[0] ?? "";
}

export function getPhotoName(index) {
  return getPhotoTitle(index).split(" ").slice(1).join(" ");
}
