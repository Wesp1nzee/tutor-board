import type { PdfPageSize } from "@excalidraw/excalidraw/data/pdf";
import type {
  ExcalidrawElement,
  ExcalidrawImageElement,
  NonDeleted,
} from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

export type Editor = ExcalidrawImperativeAPI;
export type Area = { x: number; y: number; width: number; height: number };
export const defaults = {
  layout: "vertical",
  columns: 2,
  gap: 32,
  quality: 2,
  locked: true,
};
export type Settings = typeof defaults;
export type Metadata = {
  documentId: string;
  importId: string;
  pageId: string;
  name: string;
  originalId?: string;
  number: number;
  source: PdfPageSize;
  orientation: string;
  placement: Area;
  settings: Settings;
  pixels: number;
};
export type Page = NonDeleted<ExcalidrawImageElement> & {
  customData: { tutor: Metadata };
};
export const isPage = (el: ExcalidrawElement): el is Page => {
  const data = el.customData?.tutor as Metadata | undefined;
  return (
    !el.isDeleted &&
    el.type === "image" &&
    !!data &&
    typeof data.name === "string" &&
    typeof data.importId === "string" &&
    Number.isInteger(data.number) &&
    !!data.source
  );
};

export function parsePages(value: string, total: number) {
  const found = new Set<number>();
  if (!value.trim()) {
    throw new Error("Выберите хотя бы одну страницу.");
  }
  for (const part of value.split(",")) {
    const match = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(part);
    if (!match) {
      throw new Error(
        "Укажите номера через запятую или диапазон, например 1-3, 5.",
      );
    }
    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    if (start < 1 || end < start || end > total) {
      throw new Error(`Проверьте диапазон. Доступны страницы 1–${total}.`);
    }
    for (let i = start; i <= end; i++) {
      found.add(i);
    }
  }
  return [...found].sort((a, b) => a - b);
}
export function ranges(items: number[]) {
  const sorted = [...new Set(items)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    while (sorted[i + 1] === sorted[i] + 1) {
      i++;
    }
    parts.push(a === sorted[i] ? String(a) : `${a}-${sorted[i]}`);
  }
  return parts.join(", ");
}
export function pixels(size: PdfPageSize, quality: number) {
  const { width: w, height: h } = size;
  if (!Number.isFinite(w * h) || Math.min(w, h) < 1 || Math.max(w, h) > 20000) {
    throw new Error("Недопустимый размер страницы.");
  }
  const factor = Math.min(
    quality,
    5000 / Math.max(w, h),
    Math.sqrt(10000000 / (w * h)),
  );
  return { factor, count: Math.ceil(w * h * factor * factor) };
}
export function viewport(
  area: Area,
  width: number,
  height: number,
  mode: "fit" | "width" | "center",
  zoom: number,
) {
  const fitWidth = (width - 70) / area.width;
  const scale =
    mode === "center"
      ? zoom
      : Math.min(
          4,
          fitWidth,
          mode === "fit" ? (height - 135) / area.height : 4,
        );
  const value = Math.max(0.1, scale);
  return {
    value,
    scrollX: (width / value - area.width) / 2 - area.x,
    scrollY:
      mode === "width"
        ? 85 / value - area.y
        : (height / value - area.height) / 2 - area.y + 14 / value,
  };
}

// PDF.js maps PDF points to top-left scene coordinates. The output form
// uses bottom-left coordinates and one PDF point per 4/3 scene units.
export function formMatrix(
  source: PdfPageSize,
  area: Area,
): [number, number, number, number, number, number] {
  if (source.transform?.length !== 6) {
    throw new Error("Нет матрицы PDF");
  }
  const [a, b, c, d, e, f] = source.transform;
  const x = (0.75 * area.width) / source.width;
  const y = (0.75 * area.height) / source.height;
  return [a * x, -b * y, c * x, -d * y, e * x, (source.height - f) * y];
}
