import { newImageElement } from "@excalidraw/element";
import { getDefaultAppState } from "@excalidraw/excalidraw/appState";

import type { FileId } from "@excalidraw/element/types";

import { isPage } from "./model";
import { ids, pairs } from "./storage";
import { message } from "./files";

const fileId = "sample" as FileId;
const el = newImageElement({
  type: "image",
  fileId,
  x: 0,
  y: 0,
  width: 500,
  height: 400,
  locked: true,
  customData: {
    tutor: {
      originalId: "pdf-id",
      name: "file",
      importId: "a",
      source: { width: 500, height: 400 },
      number: 8,
    },
  },
});
const scene = {
  version: 1 as const,
  elements: [el, { ...el, id: "copy" }],
  appState: getDefaultAppState(),
};
describe("portable scenes", () => {
  it("preserves metadata in JSON", () =>
    expect(isPage(JSON.parse(JSON.stringify(el)))).toBe(true));
  it("collects each asset once", () =>
    expect(ids(scene)).toEqual({ images: ["sample"], pdfs: ["pdf-id"] }));
  it("ignores deleted backgrounds", () =>
    expect(ids({ ...scene, elements: [{ ...el, isDeleted: true }] })).toEqual({
      images: [],
      pdfs: [],
    }));
  it("does not commit incomplete snapshots", () =>
    expect(() => pairs(scene, {})).toThrow());
  it("explains password errors", () =>
    expect(
      message(Object.assign(new Error(), { name: "PasswordException" })),
    ).toMatch(/паролем/));
  it("explains exhausted storage", () =>
    expect(message(new DOMException("", "QuotaExceededError"))).toMatch(
      /места/,
    ));
});
