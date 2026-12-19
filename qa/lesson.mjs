import {
  apply,
  choose,
  fixture,
  fresh,
  issues,
  launch,
  picture,
  saved,
  scene,
  screenshot,
  url,
} from "./helpers.mjs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createCanvas } from "@napi-rs/canvas";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const browser = await launch();
let p;
const click = (label) =>
  p
    .locator('[title="' + label + '"]')
    .first()
    .click();
const text = (label) => p.getByText(label, { exact: true }).first().click();
const tool = (name) =>
  p.locator('[data-testid="toolbar-' + name + '"]').click();
const board = async () => {
  await saved(p);
  return (await scene(p)).elements;
};
const keys = async (key) => {
  await p.keyboard.press(key);
  return board();
};
const check = (name) => console.log("PASS", name);
async function download(label, path) {
  const [file] = await Promise.all([
    p.waitForEvent("download", { timeout: 60000 }),
    text(label),
  ]);
  await file.saveAs("test-results/" + path);
  return readFileSync("test-results/" + path);
}
async function drag(points) {
  const [x, y] = points[0];
  await p.mouse.move(x, y);
  await p.mouse.down();
  for (const [a, b] of points.slice(1)) await p.mouse.move(a, b, { steps: 5 });
  await p.mouse.up();
}
async function stroke(index, hand = false) {
  const { elements, appState: s } = await scene(p);
  const page = elements[index],
    k = s.zoom.value;
  const x = (page.x + s.scrollX) * k,
    y = 60 + (page.y + s.scrollY) * k;
  const w = page.width * k,
    h = page.height * k;
  const point = (u, v) => [x + w * u, y + h * v];
  await tool("freedraw");
  await drag([point(0.34, 0.444), point(0.58, 0.444)]);
  if (hand) {
    for (const path of [
      [
        [0, 0],
        [11, 12],
        [25, 32],
      ],
      [
        [24, 0],
        [4, 28],
        [0, 30],
      ],
      [
        [46, 12],
        [69, 12],
      ],
      [
        [46, 22],
        [69, 22],
      ],
      [
        [90, 8],
        [98, 1],
        [110, 2],
        [114, 9],
        [110, 16],
        [91, 32],
        [114, 31],
      ],
      [
        [129, 10],
        [130, 11],
      ],
      [
        [127, 33],
        [125, 39],
      ],
      [
        [152, 0],
        [166, 0],
        [172, 5],
        [169, 12],
        [160, 16],
        [171, 19],
        [172, 26],
        [164, 33],
        [150, 31],
      ],
    ])
      await drag(path.map(([a, b]) => point(0.355 + a / 820, 0.374 + b / 820)));
  }
  const els = await board();
  assert(els.some((e) => e.type === "freedraw"));
  assert.equal(els[index].x, page.x);
  assert.equal(els[index].y, page.y);
  await tool("selection");
}
const load = (buffer) =>
  getDocument({
    data: new Uint8Array(buffer),
    standardFontDataUrl:
      resolve("node_modules/pdfjs-dist/standard_fonts") + "/",
    isEvalSupported: false,
  }).promise;
async function raster(pdf, n) {
  const page = await pdf.getPage(n);
  const viewport = page.getViewport({ scale: 1.5 });
  const canvas = createCanvas(
    Math.ceil(viewport.width),
    Math.ceil(viewport.height),
  );
  const context = canvas.getContext("2d");
  await page.render({ canvasContext: context, viewport }).promise;
  return { canvas, context, page, viewport };
}
async function verify(source, output, all) {
  const a = await load(source),
    b = await load(output);
  assert.equal(b.numPages, 4);
  for (let i = 1; i <= 4; i++) {
    const before = await raster(a, i + 1),
      after = await raster(b, i);
    const { width: w, height: h } = after.viewport;
    assert(
      Math.abs(w - before.viewport.width) < 0.1 &&
        Math.abs(h - before.viewport.height) < 0.1,
    );
    assert(
      (await after.page.getTextContent()).items.some((t) =>
        t.str?.includes("Tutor Board"),
      ),
    );
    const data = after.context.getImageData(
      0,
      0,
      Math.floor(w),
      Math.floor(h),
    ).data;
    const ref = before.context.getImageData(
      0,
      0,
      Math.floor(w),
      Math.floor(h),
    ).data;
    let diff = 0,
      pixel = 0;
    for (let k = 0; k < data.length; k += 4) {
      if (Math.abs(data[k] - ref[k]) > 70) diff++;
      if (ref[k] < 180) pixel++;
    }
    assert(diff < 0.12 * pixel + 7000, "background changed: " + diff);
    if (all || i === 1) {
      const lines = [];
      for (
        let y = Math.round(h * 0.444) - 5;
        y <= Math.round(h * 0.444) + 5;
        y++
      ) {
        let ink = 0;
        for (let x = Math.round(w * 0.35); x < w * 0.57; x++) {
          const k = 4 * (y * Math.floor(w) + x);
          if (data[k] + 30 < ref[k]) ink++;
        }
        if (ink > 0.14 * w) lines.push(y);
      }
      assert(
        lines.length && Math.abs((lines[0] + lines.at(-1)) / 2 - h * 0.444) < 3,
        "wrong annotation " + i + " " + lines,
      );
    }
    if (!all && i === 1)
      writeFileSync(
        "test-results/08-result.png",
        after.canvas.toBuffer("image/png"),
      );
  }
  await a.destroy();
  await b.destroy();
}
async function transfer(file, method) {
  await p.evaluate(
    ({ name, mimeType, data, method }) => {
      const dt = new DataTransfer();
      dt.items.add(
        new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, {
          type: mimeType,
        }),
      );
      const canvas = document.querySelector("canvas.interactive");
      if (method === "paste")
        canvas.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData: dt,
            bubbles: true,
            cancelable: true,
          }),
        );
      else
        for (const type of ["dragenter", "dragover", "drop"])
          canvas.dispatchEvent(
            new DragEvent(type, {
              bubbles: true,
              cancelable: true,
              dataTransfer: dt,
              clientX: 550,
              clientY: 360,
            }),
          );
    },
    { ...file, buffer: null, data: file.buffer.toString("base64"), method },
  );
}
try {
  p = await fresh(browser);
  await screenshot(p, "01-start");
  const file = await fixture(6);
  await choose(p, file);
  await p.waitForTimeout(700);
  await screenshot(p, "02-import");
  await p.getByLabel("Страницы", { exact: true }).fill("2-5");
  await screenshot(p, "03-select");
  await apply(p);
  let els = await board();
  assert.deepEqual(
    els.map((e) => e.customData.tutor.number),
    [2, 3, 4, 5],
  );
  assert(
    els.every(
      (e, i) =>
        e.locked &&
        e.x === els[0].x &&
        (!i || Math.abs(e.y - els[i - 1].y - e.height - 32) < 0.01),
    ),
  );
  check("range, geometry and lock");
  await screenshot(p, "04-board");
  assert.equal((await keys("Control+z")).length, 0);
  assert.equal((await keys("Control+Shift+z")).length, 4);
  check("atomic undo and redo");
  await stroke(0, true);
  await screenshot(p, "05-ink");
  await click("Страницы");
  await p.locator(".tb-grid img").first().waitFor();
  await p.waitForTimeout(300);
  await screenshot(p, "06-sidebar");
  await click("Следующая");
  await saved(p);
  assert.equal(await p.locator(".tb-nav input").inputValue(), "2");
  await click("Первая");
  await saved(p);
  await click("Страницы");
  await saved(p);
  check("navigation and handwriting");
  await p.reload();
  await saved(p);
  els = await board();
  assert(els.length > 4 && els[0].customData.tutor.number === 2);
  const second = await p.context().newPage();
  await second.goto(url);
  await second.getByText(/уже открыта/).waitFor();
  await second.close();
  check("reload and tab lock");
  await click("Экспорт PDF");
  await screenshot(p, "07-export");
  const pdf = await download("Скачать PDF", "solutions.pdf");
  await verify(file.buffer, pdf, false);
  check("original text and positioned overlay");
  await click("Резервная копия");
  const copy = await download("Сохранить копию", "lesson.tutorboard");
  await p.context().close();
  p = await fresh(browser);
  await click("Резервная копия");
  await p
    .locator("input[accept='.tutorboard']")
    .setInputFiles({
      name: "broken.tutorboard",
      mimeType: "application/zip",
      buffer: copy.subarray(0, 80),
    });
  await p.locator("dialog [role=alert]").waitFor();
  assert.equal((await scene(p)).elements.length, 0);
  p.once("dialog", (d) => d.accept());
  await p
    .locator("input[accept='.tutorboard']")
    .setInputFiles("test-results/lesson.tutorboard");
  await p.locator(".tb-bar").getByText("Страницы 4").waitFor();
  assert.equal((await board()).length, els.length);
  await click("Экспорт PDF");
  await verify(
    file.buffer,
    await download("Скачать PDF", "restored.pdf"),
    false,
  );
  check("corrupt backup rejection and clean profile restore");
  await click("Новый лист");
  await text("Добавить лист");
  assert.equal((await board()).at(-1).customData.tutor.importId, "sheets");
  await click("Страницы");
  await click("Разблокировать");
  await saved(p);
  assert.equal((await board()).at(-1).locked, false);
  await text("Закрепить все страницы");
  await saved(p);
  assert.equal((await board()).at(-1).locked, true);
  await click("Дублировать фон");
  await saved(p);
  assert.equal((await board()).length, els.length + 2);
  p.once("dialog", (d) => d.accept());
  await click("Удалить фон");
  assert.equal((await board()).length, els.length + 1);
  await click("Страницы");
  check("solution sheet, lock, duplicate and delete");
  await choose(p, file, "1");
  await apply(p);
  const after = await board();
  assert.notEqual(
    after.at(-1).customData.tutor.importId,
    after[0].customData.tutor.importId,
  );
  assert.equal(
    after.at(-1).customData.tutor.originalId,
    after[0].customData.tutor.originalId,
  );
  check("second import and deduplication");
  await p.context().close();
  p = await fresh(browser);
  const mixed = await fixture(6, true);
  await choose(p, mixed, "2-5");
  await apply(p);
  await click("Страницы");
  for (let i = 0; i < 4; i++) {
    if (i) await click("Следующая");
    else await click("Целиком");
    await saved(p);
    await stroke(i);
  }
  await click("Экспорт PDF");
  await verify(mixed.buffer, await download("Скачать PDF", "mixed.pdf"), true);
  check("PDF.js re-render, four rotations and nonzero CropBox");
  await p.context().close();
  p = await fresh(browser);
  await p.mouse.click(410, 340);
  await p.mouse.move(430, 360);
  await transfer(
    { name: "screenshot.png", mimeType: "image/png", buffer: picture() },
    "paste",
  );
  await p.waitForTimeout(800);
  assert.equal((await board())[0]?.type, "image");
  await tool("rectangle");
  await drag([
    [450, 300],
    [600, 400],
  ]);
  await tool("text");
  await p.mouse.click(830, 490);
  await p.locator("textarea").last().waitFor();
  await p.keyboard.insertText("Ответ: четыре");
  await p.keyboard.press("Escape");
  assert((await board()).some((e) => e.text === "Ответ: четыре"));
  await keys("Control+z");
  assert((await keys("Control+Shift+z")).some((e) => e.type === "rectangle"));
  check("clipboard PNG, Russian text, rectangle and history");
  await transfer(file, "drop");
  await p.locator(".tb-thumbs").waitFor();
  await text("Импортировать");
  await text("Отмена");
  assert(!(await board()).some((e) => e.customData?.tutor));
  check("drop and cancellation");
  await p
    .locator('.tb-bar input[accept*="pdf"]')
    .setInputFiles({ ...file, buffer: Buffer.from("broken") });
  await p.locator("dialog [role=alert]").waitFor();
  check("invalid PDF");
  assert.deepEqual(issues, []);
  check("offline, no external requests or console exceptions");
} catch (e) {
  console.log(
    issues,
    p && !p.isClosed() ? await p.locator("body").innerText() : "closed",
  );
  if (p && !p.isClosed()) await screenshot(p, "failure");
  throw e;
} finally {
  await browser.close();
}
