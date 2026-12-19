import {
  apply,
  choose,
  fixture,
  fresh,
  issues,
  launch,
  saved,
  scene,
} from "./helpers.mjs";
import { PDFDocument } from "pdf-lib";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const browser = await launch();
try {
  const p = await fresh(browser);
  const file = await fixture(6);
  const text = (t) => p.getByText(t, { exact: true }).first().click();
  const click = (t) =>
    p
      .locator('[title="' + t + '"]')
      .first()
      .click();
  const download = async (mode, range = "", extra = 0) => {
    await click("Экспорт PDF");
    await p.locator("dialog select").first().selectOption(mode);
    if (range) await p.getByLabel("Исходные номера").fill(range);
    if (extra) await p.getByLabel("Доп. ширина справа").fill(String(extra));
    const [file] = await Promise.all([
      p.waitForEvent("download"),
      text("Скачать PDF"),
    ]);
    return PDFDocument.load(readFileSync(await file.path()));
  };
  await choose(p, file);
  await text("Сбросить");
  await click("Страница 2");
  await p.locator('[title="Страница 4"]').click({ modifiers: ["Shift"] });
  assert.equal(
    await p.getByLabel("Страницы", { exact: true }).inputValue(),
    "2-4",
  );
  await p.getByLabel("Расположение").selectOption("grid");
  await p.getByLabel("Качество").selectOption("1");
  await apply(p);
  const [a, b, c] = (await scene(p)).elements;
  assert.equal(a.x, c.x);
  assert.equal(a.y, b.y);
  assert(Math.abs(a.x + a.width + 32 - b.x) < 0.01);
  console.log("PASS shift and grid");
  await choose(p, file, "5,6");
  await p.getByLabel("Расположение").selectOption("horizontal");
  await p.getByLabel("Качество").selectOption("3");
  await apply(p);
  const [, , , d, e] = (await scene(p)).elements;
  assert.equal(d.y, e.y);
  assert.equal(d.width, a.width);
  assert.equal(d.height, a.height);
  console.log("PASS horizontal and quality-independent scale");
  await click("Страницы");
  await click("Первая");
  await saved(p);
  const range = await download("range", "2, 4");
  assert.equal(range.getPageCount(), 2);
  const current = await download("current", "", 250);
  assert(
    Math.abs(current.getPage(0).getWidth() - a.width * 0.75 - 187.5) < 0.1,
  );
  console.log("PASS range and current + margin");
  await click("Новый лист");
  await text("Точки");
  await p.getByLabel("Расположение").selectOption("end");
  await text("Добавить лист");
  await saved(p);
  const all = await download("board");
  assert.equal(all.getPageCount(), 6);
  console.log("PASS full board with solution sheet");
  await click("Страницы");
  const cdp = await p.context().newCDPSession(p);
  await p.locator('[data-testid="toolbar-freedraw"]').click();
  for (let i = 0; i < 30; i++) {
    await cdp.send("Input.dispatchMouseEvent", {
      type: !i ? "mousePressed" : i === 29 ? "mouseReleased" : "mouseMoved",
      pointerType: "pen",
      button: "left",
      buttons: i === 29 ? 0 : 1,
      clickCount: 1,
      x: 640 + i * 5,
      y: 440 + 20 * Math.sin(i / 4),
      force: i === 29 ? 0 : 0.1 + i * 0.025,
    });
  }
  await saved(p);
  const ink = (await scene(p)).elements.at(-1);
  assert.equal(ink.type, "freedraw");
  assert(new Set(ink.pressures).size > 2);
  console.log("PASS simulated pen pressure", ink.pressures.length);
  await p.locator('[data-testid="toolbar-selection"]').click();
  await p.mouse.click(640, 440);
  await saved(p);
  assert.equal((await download("selection")).getPageCount(), 1);
  console.log("PASS selection");
  assert.deepEqual(issues, []);
} finally {
  await browser.close();
}
