import { memo, useEffect, useRef, useState } from "react";
import {
  ChevronsLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  Maximize,
  MoveHorizontal,
  LocateFixed,
  Lock,
  Unlock,
  Trash2,
  Copy,
} from "lucide-react";
import { CaptureUpdateAction, newElementWith } from "@excalidraw/element";
import { Sidebar } from "@excalidraw/excalidraw";

import type { ExcalidrawElement } from "@excalidraw/element/types";

import { allPages, focusPage } from "./pages";
import { isPage } from "./model";

import type { Editor, Page } from "./model";

export function usePages(api?: Editor) {
  const [view, setView] = useState<{
    pages: Page[];
    current?: Page;
    active: boolean;
  }>({ pages: [], active: false });
  useEffect(() => {
    if (!api) {
      return;
    }
    let previous = "";
    let timer = 0;
    const refresh = () => {
      timer = 0;
      const s = api.getAppState();
      if (s.cursorButton === "down" && s.newElement?.type === "freedraw") {
        return;
      }
      const pages = allPages(api);
      const active = s.openSidebar?.name === "pages";
      const x = (s.width - (active ? 310 : 0)) / (2 * s.zoom.value) - s.scrollX;
      const y = s.height / (2 * s.zoom.value) - s.scrollY;
      let current: Page | undefined;
      let best = Infinity;
      for (const p of pages) {
        const dx = Math.abs(x - p.x - p.width / 2);
        const dy = Math.abs(y - p.y - p.height / 2);
        const dist =
          Math.hypot(
            Math.max(0, dx - p.width / 2),
            Math.max(0, dy - p.height / 2),
          ) +
          0.0001 * (dx + dy);
        if (dist < best) {
          best = dist;
          current = p;
        }
      }
      const key = `${active}:${current?.id}:${pages
        .map((p) => p.id + p.versionNonce)
        .join(",")}`;
      if (key !== previous) {
        previous = key;
        setView({ pages, current, active });
      }
    };
    refresh();
    const off = api.onChange(() => {
      if (!timer) {
        timer = window.setTimeout(refresh, 100);
      }
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [api]);
  return view;
}

function edit(
  api: Editor,
  target: Page,
  action: "toggle" | "all" | "remove" | "copy",
) {
  if (
    action === "remove" &&
    !confirm("Удалить фон страницы? Записи останутся на доске.")
  ) {
    return;
  }
  const elements: ExcalidrawElement[] = api
    .getSceneElementsIncludingDeleted()
    .map((el) => {
      if (!isPage(el)) {
        return el;
      }
      if (action === "all") {
        return newElementWith(el, { locked: true });
      }
      if (el.id !== target.id) {
        return el;
      }
      if (action === "remove") {
        return newElementWith<ExcalidrawElement>(el, { isDeleted: true });
      }
      if (action === "toggle") {
        return newElementWith(el, { locked: !el.locked });
      }
      return el;
    });
  let copy: Page | undefined;
  if (action === "copy") {
    const id = crypto.randomUUID();
    const x = Math.max(...allPages(api).map((p) => p.x + p.width)) + 32;
    const meta = target.customData.tutor;
    copy = {
      ...target,
      id,
      index: null,
      x,
      groupIds: [],
      frameId: null,
      boundElements: null,
      customData: {
        tutor: { ...meta, pageId: id, placement: { ...meta.placement, x } },
      },
    };
    elements.push(copy);
  }
  api.updateScene({
    elements,
    appState: { selectedElementIds: {} },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  if (copy) {
    focusPage(api, copy);
  }
}
const Thumb = memo(
  ({ api, page, selected }: { api: Editor; page: Page; selected: boolean }) => {
    const ref = useRef<HTMLButtonElement>(null);
    const [visible, show] = useState(false);
    useEffect(() => {
      const observer = new IntersectionObserver(
        ([entry]) => show(entry.isIntersecting),
        { rootMargin: "180px" },
      );
      observer.observe(ref.current!);
      return () => observer.disconnect();
    }, []);
    useEffect(() => {
      if (selected) {
        ref.current?.scrollIntoView({ block: "nearest" });
      }
    }, [selected]);
    return (
      <button
        ref={ref}
        aria-pressed={selected}
        onClick={() => focusPage(api, page)}
      >
        <div>
          {visible && page.fileId && (
            <img alt="" src={api.getFiles()[page.fileId]?.dataURL} />
          )}
        </div>
        <span>
          {page.locked && <Lock />}
          {page.customData.tutor.number}
        </span>
      </button>
    );
  },
);
export function grouped(pages: Page[]) {
  const groups = new Map<string, Page[]>();
  for (const page of pages) {
    const key = page.customData.tutor.importId;
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key)!.push(page);
  }
  return groups;
}
export function Navigation({
  api,
  pages,
  current,
}: {
  api: Editor;
  pages: Page[];
  current?: Page;
}) {
  const i = current ? pages.indexOf(current) : -1;
  return (
    <Sidebar name="pages" docked>
      <Sidebar.Header>
        <strong>Страницы · {pages.length}</strong>
      </Sidebar.Header>
      <div className="tb tb-nav">
        {current ? (
          <>
            <div className="tb-row">
              {(
                [
                  [0, "Первая", ChevronsLeft],
                  [i - 1, "Предыдущая", ChevronLeft],
                  [i + 1, "Следующая", ChevronRight],
                  [pages.length - 1, "Последняя", ChevronsRight],
                ] as const
              ).map(([index, title, Icon], j) => {
                const n = Number(index);
                return (
                  <button
                    key={j}
                    title={String(title)}
                    disabled={n === i || !pages[n]}
                    onClick={() => focusPage(api, pages[n])}
                  >
                    <Icon />
                  </button>
                );
              })}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const p =
                    pages[Number(new FormData(e.currentTarget).get("n")) - 1];
                  if (p) {
                    focusPage(api, p);
                  }
                }}
              >
                <input
                  aria-label="Номер на доске"
                  key={i}
                  name="n"
                  type="number"
                  defaultValue={i + 1}
                  min={1}
                  max={pages.length}
                />{" "}
                / {pages.length}
              </form>
            </div>
            <div className="tb-row">
              <button title="Целиком" onClick={() => focusPage(api, current)}>
                <Maximize />
              </button>
              <button
                title="По ширине"
                onClick={() => focusPage(api, current, "width")}
              >
                <MoveHorizontal />
              </button>
              <button
                title="Центрировать"
                onClick={() => focusPage(api, current, "center")}
              >
                <LocateFixed />
              </button>
              <button
                title={current.locked ? "Разблокировать" : "Закрепить"}
                onClick={() => edit(api, current, "toggle")}
              >
                {current.locked ? <Lock /> : <Unlock />}
              </button>
              <button
                title="Дублировать фон"
                onClick={() => edit(api, current, "copy")}
              >
                <Copy />
              </button>
              <button
                title="Удалить фон"
                onClick={() => edit(api, current, "remove")}
              >
                <Trash2 />
              </button>
            </div>
          </>
        ) : (
          <p>Импортируйте PDF или добавьте лист для решения.</p>
        )}
        <div className="tb-scroll">
          {[...grouped(pages)].map(([key, group]) => (
            <section key={key}>
              <b>
                {group[0].customData.tutor.name} · {group.length}
              </b>
              <div className="tb-grid">
                {group.map((page) => (
                  <Thumb
                    key={page.id}
                    api={api}
                    page={page}
                    selected={page.id === current?.id}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
        {current && (
          <button onClick={() => edit(api, current, "all")}>
            <Lock />
            Закрепить все страницы
          </button>
        )}
      </div>
    </Sidebar>
  );
}
