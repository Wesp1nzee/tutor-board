import { get, getMany, setMany } from "idb-keyval";
import { hashElementsVersion } from "@excalidraw/element";
import { clearAppStateForLocalStorage } from "@excalidraw/excalidraw/appState";

import type {
  AppState,
  BinaryFileData,
  BinaryFiles,
} from "@excalidraw/excalidraw/types";

import type { ExcalidrawElement } from "@excalidraw/element/types";

import { db, message } from "./files";
import { isPage } from "./model";

import type { Editor } from "./model";

export type RecordV1 = {
  version: 1;
  elements: readonly ExcalidrawElement[];
  appState: Partial<AppState>;
};
export type BoardData = RecordV1 & { files: BinaryFiles };
export function ids(scene: RecordV1) {
  const images = new Set<string>();
  const pdfs = new Set<string>();
  for (const el of scene.elements) {
    if (el.isDeleted) {
      continue;
    }
    if (el.type === "image" && el.fileId) {
      images.add(el.fileId);
    }
    if (isPage(el) && el.customData.tutor.originalId) {
      pdfs.add(el.customData.tutor.originalId);
    }
  }
  return { images: [...images], pdfs: [...pdfs] };
}
export async function readBoard(key = "current"): Promise<BoardData> {
  const scene = await get<RecordV1>(key, db);
  if (!scene) {
    return {
      version: 1,
      elements: [],
      files: {},
      appState: { viewBackgroundColor: "#f8f9fc" },
    };
  }
  if (scene.version !== 1 || !Array.isArray(scene.elements)) {
    throw new Error("Неизвестная версия доски. Данные не перезаписаны.");
  }
  const files: BinaryFiles = {};
  const images = await getMany<BinaryFileData>(
    ids(scene).images.map((id) => `image:${id}`),
    db,
  );
  for (const file of images) {
    if (!file) {
      throw new Error(
        "В хранилище не найдено изображение. Запись остановлена.",
      );
    }
    files[file.id] = file;
  }
  return { ...scene, files };
}
export function snapshot(api: Editor): RecordV1 {
  return {
    version: 1,
    elements: api.getSceneElements(),
    appState: clearAppStateForLocalStorage(api.getAppState()),
  };
}
export const pairs = (
  scene: RecordV1,
  files: BinaryFiles,
  stored = new WeakSet<BinaryFileData>(),
) => {
  const entries: [string, unknown][] = [];
  for (const id of ids(scene).images) {
    const file = files[id];
    if (!file) {
      throw new Error("Ожидание изображения. Доска пока не сохранена.");
    }
    if (!stored.has(file)) {
      entries.push([`image:${id}`, file]);
    }
  }
  entries.push(["current", scene]);
  return entries;
};

export function autosave(
  api: Editor,
  initial: BoardData,
  doc: Document,
  status: (v: string) => void,
) {
  const win = doc.defaultView!;
  const stored = new WeakSet(Object.values(initial.files));
  let dirty = false;
  let writing = false;
  let paused = false;
  let replacing = false;
  let timer = 0;
  let last = "";
  let since = 0;
  const flush = async () => {
    if (writing || !dirty || paused) {
      return;
    }
    writing = true;
    dirty = false;
    try {
      const scene = snapshot(api);
      const files = api.getFiles();
      const entries = pairs(scene, files, stored);
      // One transaction keeps each scene and its referenced files consistent.
      await setMany(entries, db);
      for (const id of ids(scene).images) {
        stored.add(files[id]);
      }
      writing = false;
      if (dirty) {
        void flush();
      } else {
        status("Сохранено");
      }
    } catch (e) {
      writing = false;
      dirty = true;
      status(message(e));
    }
  };
  const track = () => {
    if (paused) {
      return;
    }
    const s = api.getAppState();
    // A stroke in progress changes on each sample. Hash it on completion.
    if (s.cursorButton === "down" && s.newElement?.type === "freedraw") {
      return;
    }
    const key = [
      hashElementsVersion(api.getSceneElements()),
      s.scrollX,
      s.scrollY,
      s.zoom.value,
      s.viewBackgroundColor,
      s.openSidebar?.name,
      s.theme,
      s.currentItemStrokeColor,
      s.currentItemStrokeWidthKey,
      s.gridModeEnabled,
      s.penMode,
    ].join("|");
    if (last === key) {
      return;
    }
    last = key;
    if (!dirty) {
      since = Date.now();
      status("Сохранение…");
    }
    dirty = true;
    win.clearTimeout(timer);
    timer = win.setTimeout(
      flush,
      Math.min(280, Math.max(0, 2000 - Date.now() + since)),
    );
  };
  const unload = (e: BeforeUnloadEvent) => {
    if (replacing || (!paused && (dirty || writing))) {
      void flush();
      e.preventDefault();
      e.returnValue = true;
    }
  };
  const hide = () => {
    if (doc.hidden) {
      void flush();
    }
  };
  const off = api.onChange(track);
  doc.addEventListener("visibilitychange", hide);
  win.addEventListener("beforeunload", unload);
  win.addEventListener("pagehide", flush);
  track();
  return {
    flush,
    // Block debounced and pagehide writes during a restore. IndexedDB serializes
    // this transaction after any already-started write on the same store.
    replace: async (entries: [string, unknown][]) => {
      paused = true;
      replacing = true;
      win.clearTimeout(timer);
      try {
        await setMany(entries, db);
      } catch (error) {
        paused = false;
        if (dirty) {
          void flush();
        }
        throw error;
      } finally {
        replacing = false;
      }
    },
    stop: () => {
      paused = true;
      off();
      win.clearTimeout(timer);
      doc.removeEventListener("visibilitychange", hide);
      win.removeEventListener("beforeunload", unload);
      win.removeEventListener("pagehide", flush);
    },
  };
}
