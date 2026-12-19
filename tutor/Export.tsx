import { useState } from "react";
import { getCommonBounds, newFrameElement } from "@excalidraw/element";
import { exportToCanvas } from "@excalidraw/excalidraw/scene/export";
import { canvasToBlob } from "@excalidraw/excalidraw/data/blob";

import { Dialog, Progress } from "./Dialog";
import { original, download, message } from "./files";
import { formMatrix, parsePages, isPage, ranges } from "./model";
import { allPages } from "./pages";
import { grouped } from "./Navigation";

import type { Area, Editor, Page } from "./model";
import type { PDFDocument } from "pdf-lib";

type Target = { area: Area; page?: Page };
function targets(
  api: Editor,
  mode: string,
  group: Page[],
  current: Page | undefined,
  range: string,
  extra: number,
): Target[] {
  if (mode === "selection") {
    const selected = api
      .getSceneElements()
      .filter((el) => api.getAppState().selectedElementIds[el.id]);
    if (!selected.length) {
      throw new Error("Сначала выделите объекты на доске.");
    }
    const [x, y, r, b] = getCommonBounds(selected);
    return [
      { area: { x: x - 10, y: y - 10, width: r - x + 20, height: b - y + 20 } },
    ];
  }
  if (!Number.isFinite(extra) || extra < 0 || extra > 5000) {
    throw new Error("Допустимая ширина справа — от 0 до 5000.");
  }
  let pages = group;
  if (mode === "current") {
    pages = current ? [current] : [];
  }
  if (mode === "range") {
    const numbers = group.map((p) => p.customData.tutor.number);
    const requested = parsePages(range, Math.max(...numbers));
    if (requested.some((n) => !numbers.includes(n))) {
      throw new Error("Одна из указанных страниц не импортирована.");
    }
    pages = group.filter((p) => requested.includes(p.customData.tutor.number));
  }
  if (!pages.length) {
    throw new Error("Выберите документ или область на доске.");
  }
  return pages.map((page) => {
    const [x, y, r, b] = getCommonBounds([page]);
    return { page, area: { x, y, width: r - x + extra, height: b - y } };
  });
}

async function vectorPage(
  source: PDFDocument,
  page: Page,
  output: PDFDocument,
  size: [number, number],
) {
  const { PDFDocument: PDF } = await import("pdf-lib");
  const { source: meta, number } = page.customData.tutor;
  const src = source.getPage(number - 1);
  if (!meta.view || src.node.Annots()?.size() || !src.node.Contents()) {
    throw new Error("Необходим растр");
  }
  const [left, bottom, right, top] = meta.view;
  // Isolate unsupported streams: a failed lazy embed must not poison output.save().
  const temp = await PDF.create();
  const form = await temp.embedPage(
    src,
    { left, bottom, right, top },
    formMatrix(meta, page),
  );
  await form.embed();
  temp.addPage(size).drawPage(form);
  const [copy] = await output.copyPages(temp, [0]);
  return output.addPage(copy);
}
async function render(
  api: Editor,
  doc: Document,
  list: Target[],
  quality: number,
  signal: AbortSignal,
  status: (value: string) => void,
) {
  const { PDFDocument: PDF } = await import("pdf-lib");
  const output = await PDF.create();
  const elements = api.getSceneElements();
  const state = { ...api.getAppState(), exportWithDarkMode: false };
  const files = api.getFiles();
  let source: PDFDocument | undefined;
  let previous = "";
  let fallback = 0;
  for (const [i, { page, area }] of list.entries()) {
    signal.throwIfAborted();
    status(`Экспорт • ${i + 1} из ${list.length}`);
    const size: [number, number] = [area.width * 0.75, area.height * 0.75];
    if (
      Math.max(...size) > 14400 ||
      Math.min(...size) < 1 ||
      !size.every(Number.isFinite)
    ) {
      throw new Error("Недопустимый размер области экспорта.");
    }
    const id = page?.customData.tutor.originalId;
    let dest;
    if (
      page &&
      id &&
      !page.angle &&
      !page.crop &&
      page.opacity === 100 &&
      page.scale.every((v) => v === 1)
    ) {
      try {
        if (previous !== id) {
          previous = id;
          source = undefined;
          const blob = await original(id);
          if (blob) {
            source = await PDF.load(await blob.arrayBuffer());
          }
        }
        if (source) {
          dest = await vectorPage(source, page, output, size);
        }
      } catch {
        /* Unsupported source or stream. Render the visible background instead. */
      }
    }
    const vector = !!dest;
    if (!vector && id) {
      fallback++;
    }
    dest ??= output.addPage(size);
    const overlay = elements
      .filter((el) => !page || el.id !== page.id || !vector)
      .filter(
        (el) =>
          !page ||
          !isPage(el) ||
          el.id === page.id ||
          area.width > page.width + 1,
      )
      .map((el) => (el.frameId ? { ...el, frameId: null } : el));
    signal.throwIfAborted();
    const canvas = await exportToCanvas(
      overlay,
      state,
      files,
      {
        exportBackground: false,
        viewBackgroundColor: "#fff",
        exportingFrame: newFrameElement(area),
      },
      (w, h) => {
        const scale = Math.min(
          quality,
          8192 / Math.max(w, h),
          Math.sqrt(16e6 / (w * h)),
        );
        const canvas = doc.createElement("canvas");
        canvas.width = Math.ceil(w * scale);
        canvas.height = Math.ceil(h * scale);
        return { canvas, scale };
      },
    );
    try {
      const blob = await canvasToBlob(canvas);
      signal.throwIfAborted();
      const image = await output.embedPng(await blob.arrayBuffer());
      dest.drawImage(image, { width: size[0], height: size[1] });
      await image.embed();
    } finally {
      canvas.width = canvas.height = 0;
    }
  }
  status("Подготовка файла…");
  const bytes = await output.save();
  signal.throwIfAborted();
  return {
    blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
    fallback,
  };
}

export function Export({
  api,
  current,
  doc,
  close,
}: {
  api: Editor;
  current?: Page;
  doc: Document;
  close: () => void;
}) {
  const pages = allPages(api);
  const groups = grouped(pages);
  const [id, select] = useState(current?.customData.tutor.importId || "");
  const [mode, setMode] = useState(pages.length ? "all" : "selection");
  const [range, setRange] = useState("");
  const [quality, setQuality] = useState(2);
  const [extra, setExtra] = useState(0);
  const [name, setName] = useState("Решение");
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [abort] = useState(() => new AbortController());
  const group = groups.get(id) || [];
  const run = async () => {
    try {
      setError("");
      setProgress("Подготовка…");
      const list = targets(
        api,
        mode,
        mode === "board" ? pages : group,
        current,
        range,
        mode === "selection" ? 0 : extra,
      );
      const { blob, fallback } = await render(
        api,
        doc,
        list,
        quality,
        abort.signal,
        setProgress,
      );
      if (
        fallback &&
        !doc.defaultView!.confirm(
          `Страниц в растровом виде: ${fallback}. Оригинал отсутствует, изменён или несовместим. Сохранить PDF?`,
        )
      ) {
        setProgress("");
        return;
      }
      download(
        doc,
        blob,
        `${(name.trim() || "Решение").replace(/\.pdf$/i, "")}.pdf`,
      );
      close();
    } catch (e) {
      setError(message(e));
      setProgress("");
    }
  };
  const cancel = () => {
    abort.abort();
    close();
  };
  return (
    <Dialog title="Экспорт PDF" close={cancel}>
      <div className="tb-fields">
        <label>
          Имя файла
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Область
          <select value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="all">Весь документ</option>
            <option value="range">Отдельные страницы</option>
            <option value="current">Текущая страница</option>
            <option value="board">Все документы и листы</option>
            <option value="selection">Границы выделения</option>
          </select>
        </label>
        {["all", "range"].includes(mode) && (
          <label>
            Документ
            <select value={id} onChange={(e) => select(e.target.value)}>
              {[...groups].map(([key, list], i) => (
                <option key={key} value={key}>
                  {i + 1}. {list[0].customData.tutor.name} · {list.length}
                </option>
              ))}
            </select>
          </label>
        )}
        {mode === "range" && (
          <label>
            Исходные номера
            <input
              value={range}
              onChange={(e) => setRange(e.target.value)}
              placeholder={ranges(group.map((p) => p.customData.tutor.number))}
            />
          </label>
        )}
        <div className="tb-row">
          <label>
            Качество
            <select
              value={quality}
              onChange={(e) => setQuality(+e.target.value)}
            >
              {[1, 2, 3].map((q) => (
                <option key={q} value={q}>
                  {q}×
                </option>
              ))}
            </select>
          </label>
          {mode !== "selection" && (
            <label>
              Доп. ширина справа
              <input
                type="number"
                min={0}
                max={5000}
                value={extra}
                onChange={(e) => setExtra(+e.target.value)}
              />
            </label>
          )}
        </div>
        <small>
          Записи за границами области будут обрезаны. Для решений справа
          увеличьте ширину в единицах холста. Выделение экспортируется как
          видимый фрагмент доски.
        </small>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="tb-bottom">
        {progress ? <Progress text={progress} /> : <span />}
        <button onClick={cancel}>Отмена</button>
        <button className="primary" disabled={!!progress} onClick={run}>
          Скачать PDF
        </button>
      </div>
    </Dialog>
  );
}
