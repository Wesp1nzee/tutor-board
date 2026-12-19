import { useRef, useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  FileUp,
  Images,
  PenLine,
  Plus,
  Download,
  PanelRight,
  Archive,
} from "lucide-react";
import { Excalidraw } from "@excalidraw/excalidraw";

import { Backup } from "./Backup";
import { autosave, readBoard } from "./storage";

import { message } from "./files";
import { Import } from "./Import";
import { Export } from "./Export";
import { Sheets } from "./Sheets";
import { Navigation, usePages } from "./Navigation";

import "./style.css";

import type { BoardData } from "./storage";

import type { Editor } from "./model";

const root = document.getElementById("root")!;
const doc = root.ownerDocument;
function Board({ initial }: { initial: BoardData }) {
  const [api, init] = useState<Editor>();
  const [status, notify] = useState("Открытие…");
  const saving = useRef<ReturnType<typeof autosave> | null>(null);
  useEffect(() => {
    if (!api) {
      return;
    }
    const session = autosave(api, initial, doc, notify);
    saving.current = session;
    return session.stop;
  }, [api, initial]);
  const nav = usePages(api);
  const [modal, open] = useState("");
  const sheet = (
    <button title="Новый лист" onClick={() => open("sheet")}>
      <Plus />
      <span>Новый лист</span>
    </button>
  );
  const [jobs, queue] = useState<{ file: File; x: number; y: number }[]>([]);
  useEffect(() => {
    if (api && !modal && !jobs.length) {
      root
        .querySelector<HTMLElement>(".excalidraw")
        ?.focus({ preventScroll: true });
    }
  }, [api, modal, jobs.length]);
  const [empty, setEmpty] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  const pick = () => input.current?.click();
  const enqueue = (files: File[], x: number, y: number) =>
    queue((list) => [...list, ...files.map((file) => ({ file, x, y }))]);
  return (
    <>
      <header className="tb tb-bar">
        <div className="tb-brand">
          <img src="/mark.svg" alt="" />
          Tutor Board
        </div>
        <button
          title={status}
          className={`tb-status ${
            status === "Сохранено"
              ? "ok"
              : status === "Сохранение…"
              ? ""
              : "bad"
          }`}
          onClick={() => saving.current?.flush()}
        >
          {status}
        </button>
        <div className="tb-actions">
          <button onClick={pick} title="Импорт PDF">
            <FileUp />
            <span>Импорт PDF</span>
          </button>
          {sheet}
          <button
            title="Страницы"
            aria-pressed={nav.active}
            onClick={() => api?.toggleSidebar({ name: "pages" })}
          >
            <PanelRight />
            <span>Страницы {nav.pages.length || ""}</span>
          </button>
          <button onClick={() => open("backup")} title="Резервная копия">
            <Archive />
            <span>Копия</span>
          </button>
          <button
            className="primary"
            title="Экспорт PDF"
            onClick={() => open("export")}
          >
            <Download />
            <span>Экспорт PDF</span>
          </button>
        </div>
        <input
          ref={input}
          hidden
          type="file"
          accept=".pdf,application/pdf"
          multiple
          onChange={(e) => {
            if (!api) {
              return;
            }
            const s = api.getAppState();
            enqueue(
              Array.from(e.target.files || []),
              s.width / (2 * s.zoom.value) - s.scrollX,
              s.height / (2 * s.zoom.value) - s.scrollY,
            );
            e.target.value = "";
          }}
        />
      </header>
      <main>
        <Excalidraw
          autoFocus
          aiEnabled={false}
          validateEmbeddable={false}
          handleKeyboardGlobally
          langCode="ru-RU"
          onInitialize={init}
          initialData={initial}
          onPdfImport={enqueue}
          onChange={(els, s) =>
            setEmpty(
              !els.some((el) => !el.isDeleted) &&
                !s.openSidebar &&
                s.activeTool.type === "selection",
            )
          }
        >
          {api && <Navigation api={api} {...nav} />}
        </Excalidraw>
        {empty && (
          <section className="tb tb-welcome">
            <div className="tb-sketch">
              <img src="/mark.svg" alt="" />
            </div>
            <h1>С чего начнём урок?</h1>
            <p>Перетащите PDF на доску или выберите файл</p>
            <div className="tb-row">
              <button className="primary" onClick={pick}>
                <FileUp />
                Импорт PDF
              </button>
              {sheet}
            </div>
            <div className="tb-hints">
              <span>
                <PenLine /> Ручка <kbd>P</kbd>
              </span>
              <span>
                <Images /> Скриншот <kbd>Ctrl V</kbd>
              </span>
            </div>
          </section>
        )}
      </main>
      {api && modal === "sheet" && (
        <Sheets api={api} current={nav.current} close={() => open("")} />
      )}
      {api && modal === "export" && (
        <Export
          api={api}
          doc={doc}
          current={nav.current}
          close={() => open("")}
        />
      )}
      {api && modal === "backup" && (
        <Backup
          doc={doc}
          api={api}
          replace={(entries) => saving.current!.replace(entries)}
          close={() => open("")}
        />
      )}
      {jobs.length > 0 && api && (
        <Import
          key={jobs.length}
          api={api}
          doc={doc}
          job={jobs[0]}
          close={() => queue((list) => list.slice(1))}
        />
      )}
    </>
  );
}
const app = createRoot(root);
const failure = (detail: string) =>
  app.render(
    <section className="tb tb-failure">
      <h2>Tutor Board</h2>
      <p>{detail}</p>
      <button className="primary" onClick={() => doc.location.reload()}>
        Повторить
      </button>
    </section>,
  );
navigator.locks
  .request("tutor-board", { ifAvailable: true }, async (lock) => {
    if (!lock) {
      failure(
        "Доска уже открыта. Завершите работу в другой вкладке и повторите попытку.",
      );
      return;
    }
    const initial = await readBoard();
    app.render(<Board initial={initial} />);
    // Keep the exclusive writer lock until this document is destroyed.
    await new Promise<void>(() => {});
  })
  .catch((e) => failure(message(e)));
