import { Check, FileText } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getCommonBounds } from "@excalidraw/element";
import {
  openPdf,
  layoutPdfPages,
  PDF_MAX_PAGES,
} from "@excalidraw/excalidraw/data/pdf";

import type { PdfDocument } from "@excalidraw/excalidraw/data/pdf";

import type { BinaryFileData } from "@excalidraw/excalidraw/types";

import { Dialog, Progress } from "./Dialog";
import { defaults, parsePages, pixels, ranges } from "./model";
import { binary, digest, storePdf, message } from "./files";
import { addPages, allPages, makePage } from "./pages";

import type { Editor, Page, Settings } from "./model";

function settings(): Settings {
  try {
    return {
      ...defaults,
      ...JSON.parse(localStorage.getItem("layout") || "{}"),
    };
  } catch {
    return defaults;
  }
}
type Job = { file: File; x: number; y: number };
export function Import({
  api,
  job,
  close,
  doc,
}: {
  api: Editor;
  job: Job;
  close: () => void;
  doc: Document;
}) {
  const { file } = job;
  const [pdf, setPdf] = useState<PdfDocument>();
  const [range, setRange] = useState("");
  const [opts, setOpts] = useState(settings);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("Открываем PDF…");
  const [abort] = useState(() => new AbortController());
  const anchor = useRef(1);
  const thumbnails = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<number>();
  const [zoom, setZoom] = useState("");
  const { signal } = abort;
  useEffect(() => {
    let handle: PdfDocument | undefined;
    (async () => {
      if (file.size > 150 * 1024 * 1024) {
        throw new Error("Слишком большой PDF. Предел — 150 МБ.");
      }
      if (!(await file.slice(0, 1024).text()).includes("%PDF-")) {
        throw new Error("Неверный формат или повреждённый PDF.");
      }
      const result = await openPdf(file, {
        resourcesUrl: `${doc.location.origin}/pdf`,
        signal,
      });
      if (signal.aborted) {
        await result.destroy();
        return;
      }
      handle = result;
      const count = Math.min(PDF_MAX_PAGES, result.pages.length);
      setRange(count === 1 ? "1" : `1-${count}`);
      setPdf(result);
    })()
      .catch((e) => setError(message(e)))
      .finally(() => setProgress(""));
    return () => {
      abort.abort();
      handle?.destroy().catch(() => undefined);
    };
  }, [file, doc, signal, abort]);

  // Serialize preview renders. Keep only the visible rows and a short prefetch margin.
  useEffect(() => {
    if (!pdf || progress) {
      return;
    }
    const controller = new AbortController();
    const urls = new Map<HTMLImageElement, string>();
    let queue = Promise.resolve();
    const show = (el: HTMLImageElement, n: number, size: number) => {
      queue = queue
        .then(async () => {
          if (!urls.has(el) || controller.signal.aborted) {
            return;
          }
          const blob = await pdf.renderPage(n - 1, {
            ownerDocument: doc,
            maxWidthOrHeight: size,
            signal: controller.signal,
          });
          if (!urls.has(el) || controller.signal.aborted || urls.get(el)) {
            return;
          }
          const src = URL.createObjectURL(blob);
          urls.set(el, src);
          if (preview) {
            setZoom(src);
          } else {
            el.src = src;
          }
        })
        .catch(() => {
          el.alt = "Нет эскиза";
        });
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const img = entry.target as HTMLImageElement;
          if (entry.isIntersecting) {
            if (!urls.has(img)) {
              urls.set(img, "");
              show(img, Number(img.dataset.n), 230);
            }
          } else {
            URL.revokeObjectURL(urls.get(img) || "");
            urls.delete(img);
            img.removeAttribute("src");
          }
        }
      },
      { root: thumbnails.current, rootMargin: "180px" },
    );
    if (preview) {
      const img = doc.createElement("img");
      urls.set(img, "");
      show(img, preview, 1200);
    } else {
      thumbnails.current
        ?.querySelectorAll("img")
        .forEach((i) => observer.observe(i));
    }
    return () => {
      controller.abort();
      observer.disconnect();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [pdf, progress, doc, preview]);
  const total = pdf?.pages.length || 0;
  let selected: number[] = [];
  let issue = "";
  if (pdf) {
    try {
      selected = parsePages(range, total);
    } catch (e) {
      issue = message(e);
    }
    if (selected.length > PDF_MAX_PAGES) {
      issue = "За один раз можно добавить до 50 страниц.";
    }
    if (
      opts.gap < 0 ||
      opts.gap > 5000 ||
      !Number.isInteger(opts.gap) ||
      !Number.isInteger(opts.columns) ||
      opts.columns < 1 ||
      opts.columns > 50
    ) {
      issue = "Проверьте отступ (0–5000) и число столбцов (1–50).";
    }
  }
  const toggle = (n: number, shift: boolean) => {
    if (shift) {
      const start = Math.min(anchor.current, n);
      setRange(
        ranges([
          ...selected,
          ...Array.from(
            { length: Math.abs(anchor.current - n) + 1 },
            (_, i) => start + i,
          ),
        ]),
      );
    } else {
      setRange(
        ranges(
          selected.includes(n)
            ? selected.filter((v) => v !== n)
            : [...selected, n],
        ),
      );
    }
    anchor.current = n;
  };
  const cancel = () => {
    abort.abort();
    close();
  };
  const run = async () => {
    if (!pdf || issue || progress) {
      return;
    }
    setProgress("Подготовка…");
    setError("");
    try {
      const sizes = selected.map((n) => pdf.pages[n - 1]);
      const budget = sizes.map((s) => pixels(s, opts.quality));
      const previous = allPages(api);
      if (
        budget.reduce((sum, p) => sum + p.count, 0) +
          previous.reduce(
            (sum, p) => sum + (p.customData.tutor.pixels || 0),
            0,
          ) >
        190e6
      ) {
        throw new RangeError();
      }
      const coords = layoutPdfPages([sizes], job, {
        pagesPerRow:
          opts.layout === "vertical"
            ? 1
            : opts.layout === "horizontal"
            ? 50
            : opts.columns,
        gap: opts.gap,
      });
      const shift = previous.length
        ? Math.max(0, getCommonBounds(previous)[2] + opts.gap - coords[0].x)
        : 0;
      const files: BinaryFileData[] = [];
      const pages: Page[] = [];
      const importId = crypto.randomUUID();
      const originalId = await digest(file);
      let bytes = 0;
      for (const [i, n] of selected.entries()) {
        signal.throwIfAborted();
        setProgress(`Импорт • ${i + 1} из ${selected.length}`);
        const image = await pdf.renderPage(n - 1, {
          ownerDocument: doc,
          maxWidthOrHeight: 5000,
          quality: budget[i].factor,
          signal,
        });
        bytes += image.size;
        if (bytes > 120e6) {
          throw new RangeError();
        }
        const data = await binary(image);
        files.push(data);
        const { width, height } = sizes[i];
        pages.push(
          makePage(
            { x: coords[i].x + shift, y: coords[i].y, width, height },
            data,
            {
              name: file.name,
              importId,
              documentId: originalId,
              originalId,
              source: sizes[i],
              number: n,
              settings: opts,
              pixels: budget[i].count,
            },
          ),
        );
      }
      signal.throwIfAborted();
      await storePdf(file, originalId, signal);
      signal.throwIfAborted();
      try {
        localStorage.setItem("layout", JSON.stringify(opts));
      } catch {
        /* Settings are optional. */
      }
      addPages(api, pages, files);
      close();
    } catch (e) {
      if (!signal.aborted) {
        setError(message(e));
        setProgress("");
      }
    }
  };
  return (
    <Dialog wide title="Импорт PDF" close={cancel}>
      <div className="tb-row tb-filename">
        <FileText />
        <b>{file.name}</b> {(file.size / 1048576).toFixed(2)} МБ{" "}
        {pdf && ` · Страниц: ${total}`}
      </div>
      {pdf && (
        <div className="tb-split" inert={!!progress}>
          <div className="tb-thumbs" ref={thumbnails}>
            {pdf.pages.map((_, i) => (
              <div key={i}>
                <button
                  title={`Страница ${i + 1}`}
                  aria-pressed={selected.includes(i + 1)}
                  onClick={(e) => toggle(i + 1, e.shiftKey)}
                >
                  <img alt="" data-n={i + 1} />
                  {selected.includes(i + 1) && <Check />}
                </button>
                <button
                  className="tb-link"
                  title="Увеличить"
                  onClick={() => {
                    setZoom("");
                    setPreview(i + 1);
                  }}
                >
                  Просмотр · {i + 1}
                </button>
              </div>
            ))}
          </div>
          <div className="tb-fields">
            <div className="tb-row">
              <b>Страницы</b>
              <button
                className="tb-link"
                onClick={() => setRange(`1-${total}`)}
              >
                Все
              </button>
              <button className="tb-link" onClick={() => setRange("")}>
                Сбросить
              </button>
            </div>
            <input
              aria-label="Страницы"
              placeholder="1-5, 8, 12-15"
              value={range}
              onChange={(e) => {
                setRange(e.target.value);
                const n = Number(e.target.value.match(/^\s*(\d+)/)?.[1]);
                if (n > 0 && n <= total) {
                  thumbnails.current
                    ?.querySelector(`img[data-n="${n}"]`)
                    ?.scrollIntoView({ block: "nearest" });
                }
              }}
            />
            <small>Клик — выбор, Shift — диапазон</small>
            <label>
              Расположение
              <select
                value={opts.layout}
                onChange={(e) => setOpts({ ...opts, layout: e.target.value })}
              >
                <option value="vertical">Вертикально</option>
                <option value="horizontal">Горизонтально</option>
                <option value="grid">Сетка</option>
              </select>
            </label>
            <div className="tb-row">
              <label>
                Отступ
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={opts.gap}
                  onChange={(e) => setOpts({ ...opts, gap: +e.target.value })}
                />
              </label>
              {opts.layout === "grid" && (
                <label>
                  Столбцы
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={opts.columns}
                    onChange={(e) =>
                      setOpts({ ...opts, columns: +e.target.value })
                    }
                  />
                </label>
              )}
            </div>
            <label>
              Качество
              <select
                value={opts.quality}
                onChange={(e) => setOpts({ ...opts, quality: +e.target.value })}
              >
                <option value="1">Экономичное · 1×</option>
                <option value="2">Стандартное · 2×</option>
                <option value="3">Высокое · 3×</option>
              </select>
            </label>
            <label className="tb-check">
              <input
                type="checkbox"
                checked={opts.locked}
                onChange={(e) => setOpts({ ...opts, locked: e.target.checked })}
              />{" "}
              Закрепить фон
            </label>
          </div>
        </div>
      )}
      {(error || issue) && <p role="alert">{error || issue}</p>}
      <div className="tb-row tb-bottom">
        {progress ? (
          <Progress text={progress} />
        ) : (
          <span>Выбрано: {selected.length}</span>
        )}
        <button onClick={cancel}>Отмена</button>
        <button
          className="primary"
          disabled={!pdf || !!issue || !!progress}
          onClick={run}
        >
          Импортировать
        </button>
      </div>
      {preview && (
        <Dialog
          title={`Страница ${preview}`}
          close={() => setPreview(undefined)}
        >
          {zoom && <img className="tb-zoom" src={zoom} alt="Просмотр" />}
        </Dialog>
      )}
    </Dialog>
  );
}
