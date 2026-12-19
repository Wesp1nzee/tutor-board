import { chromium } from "playwright";
import { PDFDocument, degrees, rgb } from "pdf-lib";
import { createCanvas } from "@napi-rs/canvas";
import { mkdirSync } from "node:fs";

export const url = process.env.TUTOR_URL || "http://127.0.0.1:3030";
export const launch = () =>
  chromium.launch({
    executablePath: process.env.CHROMIUM || undefined,
    args: ["--disable-dev-shm-usage"],
  });
export const issues = [];
export async function fresh(browser) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 940 },
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (err) => issues.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") issues.push(msg.text());
  });
  await page.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === url) return route.continue();
    issues.push("external: " + route.request().url());
    return route.abort();
  });
  await page.goto(url);
  await page.getByText("Сохранено", { exact: true }).waitFor();
  return page;
}
export function picture() {
  const canvas = createCanvas(850, 200),
    c = canvas.getContext("2d");
  c.fillStyle = "#f1f3fc";
  c.fillRect(0, 0, 850, 200);
  c.fillStyle = "#242858";
  c.font = "bold 32px sans-serif";
  c.fillText("ЕГЭ    /    Профильная математика", 36, 58);
  c.font = "27px sans-serif";
  c.fillText("Найдите корни уравнения", 36, 109);
  c.font = "italic 30px serif";
  c.fillText("x² − 5x + 6 = 0", 36, 158);
  return canvas.toBuffer("image/png");
}
export async function fixture(count, mixed = false) {
  const pdf = await PDFDocument.create();
  const scan = await pdf.embedPng(picture());
  for (let n = 1; n <= count; n++) {
    const p = pdf.addPage(
      mixed && n === 5
        ? [842, 595]
        : mixed && n === 6
        ? [842, 1191]
        : [595, 842],
    );
    const top = p.getHeight();
    p.drawText(
      "Tutor Board     /     Practice                                         " +
        n,
      { x: 40, y: top - 48, size: 15, color: rgb(0.27, 0.29, 0.51) },
    );
    p.drawImage(scan, { x: 40, y: top - 202, width: 510, height: 120 });
    p.drawLine({
      start: { x: 40, y: top - 62 },
      end: { x: 555, y: top - 62 },
      color: rgb(0.5, 0.53, 0.7),
    });
    p.drawText("02    Geometry:  AB = 5,  BC = 12.   AC = ?", {
      x: 40,
      y: top - 455,
      size: 17,
    });
    const points = [
      { x: 90, y: top - 635 },
      { x: 90, y: top - 490 },
      { x: 360, y: top - 635 },
    ];
    points.forEach((start, i) =>
      p.drawLine({
        start,
        end: points[(i + 1) % 3],
        thickness: 2,
        color: rgb(0.27, 0.29, 0.51),
      }),
    );
    if (mixed && n >= 2 && n <= 5) {
      p.setRotation(degrees((n - 2) * 90));
      p.setCropBox(10, 12, p.getWidth() - 28, p.getHeight() - 29);
    }
  }
  return {
    name: "Практика.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  };
}
export async function choose(p, file, range) {
  await p.locator('.tb-bar input[accept*="pdf"]').setInputFiles(file);
  const input = p.getByLabel("Страницы", { exact: true });
  await input.waitFor();
  if (range) await input.fill(range);
}
export async function apply(p) {
  await p.getByText("Импортировать", { exact: true }).click();
  await p.locator("dialog").waitFor({ state: "detached", timeout: 90000 });
  await saved(p);
}
export async function saved(p) {
  await p.waitForTimeout(380);
  await p.locator(".tb-status.ok").waitFor();
}
export async function scene(p) {
  return p.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const db = indexedDB.open("tutor-board");
        db.onsuccess = () => {
          const r = db.result
            .transaction("data")
            .objectStore("data")
            .get("current");
          r.onsuccess = () => {
            resolve(r.result);
            db.result.close();
          };
          r.onerror = () => reject(r.error);
        };
      }),
  );
}
export async function screenshot(p, name) {
  mkdirSync("test-results", { recursive: true });
  await p.screenshot({ path: "test-results/" + name + ".png" });
}
