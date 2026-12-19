import {
  CaptureUpdateAction,
  getCommonBounds,
  newImageElement,
} from "@excalidraw/element";
import { getNormalizedZoom } from "@excalidraw/excalidraw/scene/normalize";

import type { BinaryFileData } from "@excalidraw/excalidraw/types";

import { isPage, viewport } from "./model";

import type { Area, Editor, Metadata, Page } from "./model";

export function focusPage(
  api: Editor,
  page: Page,
  mode: "fit" | "width" | "center" = "fit",
) {
  const s = api.getAppState();
  const [x, y, r, b] = getCommonBounds([page]);
  const width = s.width - (s.openSidebar?.name === "pages" ? 310 : 0);
  const { value, scrollX, scrollY } = viewport(
    { x, y, width: r - x, height: b - y },
    Math.max(250, width),
    s.height,
    mode,
    s.zoom.value,
  );
  api.updateScene({
    appState: { zoom: { value: getNormalizedZoom(value) }, scrollX, scrollY },
  });
}

export function makePage(
  placement: Area,
  file: BinaryFileData,
  data: Omit<Metadata, "placement" | "orientation" | "pageId">,
) {
  const el = newImageElement({
    ...placement,
    type: "image",
    fileId: file.id,
    status: "saved",
    locked: data.settings.locked,
  });
  return {
    ...el,
    customData: {
      tutor: {
        ...data,
        pageId: el.id,
        placement,
        orientation:
          placement.width > placement.height ? "landscape" : "portrait",
      },
    },
  };
}
export function addPages(api: Editor, pages: Page[], files: BinaryFileData[]) {
  api.addFiles(files);
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...pages],
    appState: { selectedElementIds: {} },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  focusPage(api, pages[0]);
}
export const allPages = (api: Editor) =>
  api.getSceneElements().filter(isPage) as Page[];
