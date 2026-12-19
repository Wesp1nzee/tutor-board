import { useRef, useState } from "react";
import { Download, FolderOpen, History } from "lucide-react";
import { get } from "idb-keyval";
import {
  restoreElements,
  restoreAppState,
} from "@excalidraw/excalidraw/data/restore";

import { db, digest, download, message, original } from "./files";
import { Dialog, Progress } from "./Dialog";
import { ids, pairs, readBoard, snapshot } from "./storage";

import type { RecordV1 } from "./storage";
import type { Editor } from "./model";

const limit = 384 * 1024 * 1024;
type Archive = Record<string, Uint8Array>;
async function archive(api: Editor) {
  const { zipSync, strToU8 } = await import("fflate");
  const scene = snapshot(api);
  const files = api.getFiles();
  const data: Archive = { "scene.json": strToU8(JSON.stringify(scene)) };
  const { pdfs, images } = ids(scene);
  let size = data["scene.json"].length;
  const check = (length: number) => {
    size += length;
    if (size > limit) {
      throw new Error("Копия превышает 384 МБ. Сохраните сцену отдельно.");
    }
  };
  check(0);
  for (const id of images) {
    if (!files[id]) {
      throw new Error("Не все изображения доступны.");
    }
    check(files[id].dataURL.length);
    data[`images/${id}`] = strToU8(JSON.stringify(files[id]));
  }
  for (const id of pdfs) {
    const pdf = await original(id);
    if (!pdf) {
      throw new Error(
        "Нет исходного PDF. Сохраните сцену в формате .excalidraw.",
      );
    }
    check(pdf.size);
    data[`pdf/${id}`] = new Uint8Array(await pdf.arrayBuffer());
  }
  const hashes: Record<string, string> = {};

  for (const [key, value] of Object.entries(data)) {
    hashes[key] = await digest(new Blob([new Uint8Array(value)]));
  }
  data["manifest.json"] = strToU8(JSON.stringify({ version: 1, hashes }));
  return new Blob([new Uint8Array(zipSync(data, { level: 0 }))], {
    type: "application/zip",
  });
}
async function unpack(input: File, doc: Document) {
  const { unzipSync, strFromU8 } = await import("fflate");
  const invalid = new Error(
    "Повреждённая или несовместимая копия. Текущая доска не изменена.",
  );
  if (input.size > limit + 5e6) {
    throw invalid;
  }
  let bytes = 0;
  const data = unzipSync(new Uint8Array(await input.arrayBuffer()), {
    filter: (f) => {
      bytes += f.originalSize;
      if (
        f.compression !== 0 ||
        f.size !== f.originalSize ||
        bytes > limit + 5e6
      ) {
        throw invalid;
      }
      return true;
    },
  });
  const manifest = JSON.parse(strFromU8(data["manifest.json"]));
  if (
    manifest.version !== 1 ||
    !manifest.hashes ||
    Object.keys(manifest.hashes).some((k) => !Object.hasOwn(data, k))
  ) {
    throw invalid;
  }
  for (const [key, value] of Object.entries(data)) {
    if (
      key !== "manifest.json" &&
      manifest.hashes[key] !== (await digest(new Blob([new Uint8Array(value)])))
    ) {
      throw invalid;
    }
  }
  const scene: RecordV1 = JSON.parse(strFromU8(data["scene.json"]));
  if (
    scene.version !== 1 ||
    !Array.isArray(scene.elements) ||
    !scene.appState ||
    scene.elements.some(
      (el) =>
        !el ||
        typeof el.id !== "string" ||
        !el.id ||
        (el.type === "image" &&
          (!el.fileId || typeof el.fileId !== "string")) ||
        ![el.x, el.y, el.width, el.height].every(Number.isFinite),
    )
  ) {
    throw invalid;
  }
  const restored = restoreElements(scene.elements, null, {
    repairBindings: true,
  });
  if (restored.length !== scene.elements.length) {
    throw invalid;
  }
  restoreAppState(scene.appState, null);
  const { images, pdfs } = ids(scene);
  const entries: [string, unknown][] = [];
  for (const id of images) {
    const file = JSON.parse(strFromU8(data[`images/${id}`]));
    if (
      file.id !== id ||
      !/^data:image\/(png|jpeg|webp|gif|svg\+xml|avif|bmp|x-icon|jfif)[;,]/.test(
        file.dataURL,
      )
    ) {
      throw invalid;
    }
    const img = doc.createElement("img");
    img.src = file.dataURL;
    await img.decode();
    entries.push([`image:${id}`, file]);
  }
  for (const id of pdfs) {
    const pdf = new Blob([new Uint8Array(data[`pdf/${id}`])], {
      type: "application/pdf",
    });
    if (
      (await digest(pdf)) !== id ||
      !(await pdf.slice(0, 1024).text()).includes("%PDF-")
    ) {
      throw invalid;
    }
    entries.push([`pdf:${id}`, pdf]);
  }
  return { scene, entries };
}

export function Backup({
  api,
  doc,
  close,
  replace,
}: {
  api: Editor;
  doc: Document;
  close: () => void;
  replace: (entries: [string, unknown][]) => Promise<void>;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, working] = useState(false);
  const [error, warn] = useState("");
  const run = async (action: "write" | "load" | "previous", input?: File) => {
    working(true);
    warn("");
    try {
      if (action === "write") {
        download(
          doc,
          await archive(api),
          `Урок-${new Date().toISOString().replace(/[:.]/g, "-")}.tutorboard`,
        );
        close();
        return;
      }
      if (action === "previous" && !(await get("previous", db))) {
        throw new Error("Предыдущей доски пока нет.");
      }
      const candidate = input
        ? await unpack(input, doc)
        : { scene: await readBoard("previous"), entries: [] };
      if (
        !doc.defaultView!.confirm(
          `Восстановить доску (${candidate.scene.elements.length} элементов)? Текущая будет заменена. Предыдущую версию можно вернуть из меню копий.`,
        )
      ) {
        return;
      }
      const before = snapshot(api);
      const writes = pairs(before, api.getFiles()).slice(0, -1);
      const { version, elements, appState } = candidate.scene;
      await replace([
        ...writes,
        ...candidate.entries,
        ["previous", before],
        ["current", { version, elements, appState }],
      ]);
      doc.location.reload();
    } catch (e) {
      warn(message(e));
    } finally {
      working(false);
    }
  };
  return (
    <Dialog
      title="Резервная копия"
      close={() => {
        if (!busy) {
          close();
        }
      }}
    >
      <div className="tb-fields">
        <small>
          Доска хранится в этом браузере. Для переноса сохраните файл
          .tutorboard с записями, изображениями и исходными PDF.
        </small>
        {busy ? (
          <Progress text="Обработка копии…" />
        ) : (
          <>
            <button className="primary" onClick={() => run("write")}>
              <Download />
              Сохранить копию
            </button>
            <button onClick={() => ref.current?.click()}>
              <FolderOpen />
              Открыть копию
            </button>
            <button onClick={() => run("previous")}>
              <History />
              Вернуть доску до восстановления
            </button>
            <input
              ref={ref}
              type="file"
              accept=".tutorboard"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void run("load", file);
                }
              }}
            />
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}
