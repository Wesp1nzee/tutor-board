import { useState } from "react";
import { getCommonBounds } from "@excalidraw/element";

import { Dialog } from "./Dialog";
import { addPages, allPages, makePage } from "./pages";
import { defaults } from "./model";
import { binary, message } from "./files";

import type { Editor, Page } from "./model";

const patterns = [
  "",
  '<path d="M20 0H0V20" fill="none" stroke="#bfcee6" stroke-width="1.5"/>',
  '<path d="M0 19H20" stroke="#bfcee6"/>',
  '<circle cx="10" cy="10" r="1.35" fill="#afbfdb"/>',
];
export function Sheets({
  api,
  current,
  close,
}: {
  api: Editor;
  current?: Page;
  close: () => void;
}) {
  const [style, choose] = useState(1);
  const [position, place] = useState(current ? "right" : "center");
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try {
      const width = (210 * 96) / 25.4;
      const height = (297 * 96) / 25.4;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><pattern id="grid" patternUnits="userSpaceOnUse" width="20" height="20">${patterns[style]}</pattern></defs><rect width="100%" height="100%" fill="white"/><rect width="100%" height="100%" fill="url(#grid)" stroke="#ced4da" stroke-width="3"/></svg>`;
      const file = await binary(
        new File([svg], "A4.svg", { type: "image/svg+xml" }),
      );
      const pages = allPages(api);
      const s = api.getAppState();
      let x = (s.width / s.zoom.value - width) / 2 - s.scrollX;
      let y = (s.height / s.zoom.value - height) / 2 - s.scrollY;
      if (current && position !== "center") {
        const [l, t, r, b] = getCommonBounds(
          position === "end" ? pages : [current],
        );
        x = position === "right" ? r + 32 : l;
        y = position === "right" ? t : b + 32;
      }
      const number =
        Math.max(
          0,
          ...pages
            .filter((p) => !p.customData.tutor.originalId)
            .map((p) => p.customData.tutor.number),
        ) + 1;
      addPages(
        api,
        [
          makePage({ x, y, width, height }, file, {
            name: "Листы решений",
            importId: "sheets",
            documentId: "sheets",
            number,
            settings: defaults,
            pixels: width * height,
            source: { width, height },
          }),
        ],
        [file],
      );
      close();
    } catch (e) {
      setBusy(false);
      api.setToast({ message: message(e) });
    }
  };
  return (
    <Dialog title="Новый лист A4" close={close}>
      <div className="tb-fields">
        <div className="tb-row tb-patterns">
          {["Белый", "Клетка", "Линейка", "Точки"].map((item, i) => (
            <button
              key={i}
              aria-pressed={i === style}
              onClick={() => choose(i)}
            >
              <i className={`paper-${i}`} />
              {item}
            </button>
          ))}
        </div>
        <label>
          Расположение
          <select value={position} onChange={(e) => place(e.target.value)}>
            {current && (
              <>
                <option value="right">Справа от страницы</option>
                <option value="below">Под страницей</option>
                <option value="end">В конец документа</option>
              </>
            )}
            <option value="center">В центре экрана</option>
          </select>
        </label>
        <small>
          Фон будет закреплён. При размещении под страницей проверьте, свободно
          ли место.
        </small>
      </div>
      <div className="tb-bottom">
        <span />
        <button onClick={close}>Отмена</button>
        <button className="primary" disabled={busy} onClick={create}>
          Добавить лист
        </button>
      </div>
    </Dialog>
  );
}
