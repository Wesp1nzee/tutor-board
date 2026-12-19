import { createStore, get, set } from "idb-keyval";
import {
  getDataURL,
  generateIdFromFile,
} from "@excalidraw/excalidraw/data/blob";

import type { BinaryFileData } from "@excalidraw/excalidraw/types";

export const db = createStore("tutor-board", "data");
export const original = (id: string) => get<Blob>(`pdf:${id}`, db);
export async function digest(file: Blob) {
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(hash), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
export async function storePdf(file: File, id: string, signal: AbortSignal) {
  if (!(await original(id))) {
    const { usage = 0, quota = Infinity } = await navigator.storage.estimate();
    if (quota - usage < file.size) {
      throw new DOMException("Мало места", "QuotaExceededError");
    }
    signal.throwIfAborted();
    await set(`pdf:${id}`, new Blob([file], { type: "application/pdf" }), db);
  }
}
export async function binary(file: File): Promise<BinaryFileData> {
  return {
    created: Date.now(),
    id: await generateIdFromFile(file),
    dataURL: await getDataURL(file),
    mimeType: file.type as BinaryFileData["mimeType"],
  };
}
export function message(e: unknown) {
  if (e instanceof Error || e instanceof DOMException) {
    if (e.name === "PasswordException") {
      return "PDF защищён паролем. Откройте копию без пароля.";
    }
    if (e.name === "InvalidPDFException") {
      return "PDF повреждён или имеет неверный формат.";
    }
    if (e.name === "QuotaExceededError") {
      return "Недостаточно места в браузере. Сохраните резервную копию.";
    }
    if (e instanceof RangeError) {
      return "Не хватает памяти. Выберите меньше страниц или снизьте качество.";
    }
    return e.message;
  }
  return "Не удалось обработать файл.";
}
export function download(doc: Document, blob: Blob, name: string) {
  const a = doc.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]/g, "_");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
