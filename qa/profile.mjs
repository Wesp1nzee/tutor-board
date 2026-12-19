import {
  apply,
  choose,
  fixture,
  fresh,
  issues,
  launch,
  scene,
} from "./helpers.mjs";
import assert from "node:assert/strict";
const browser = await launch();
try {
  for (const count of [1, 10, 30, 50, 200, 500]) {
    const p = await fresh(browser);
    const cdp = await p.context().newCDPSession(p);
    const file = await fixture(count);
    let worker = false;
    p.on("worker", (w) => {
      if (w.url().includes("pdf-worker")) worker = true;
    });
    const start = Date.now();
    await choose(
      p,
      file,
      count === 200 ? "101-103" : count === 500 ? "350-365" : null,
    );
    const dialog = Date.now() - start;
    await apply(p);
    const duration = Date.now() - start;
    const { elements } = await scene(p);
    assert.equal(
      elements.length,
      count === 200 ? 3 : count === 500 ? 16 : count,
    );
    assert.equal(
      elements[0].customData.tutor.number,
      count === 200 ? 101 : count === 500 ? 350 : 1,
    );
    assert(worker);
    const heap = await cdp.send("Runtime.getHeapUsage");
    await p.locator('[data-testid="toolbar-freedraw"]').click();
    await p.evaluate(() => {
      window.delays = [];
      document.addEventListener("pointermove", (e) => {
        requestAnimationFrame(() =>
          window.delays.push(performance.now() - e.timeStamp),
        );
      });
    });
    await p.mouse.move(600, 380);
    await p.mouse.down();
    await p.mouse.move(850, 425, { steps: 30 });
    await p.mouse.up();
    const delay = await p.evaluate(
      () =>
        window.delays.sort((a, b) => a - b)[
          Math.floor(window.delays.length * 0.95)
        ],
    );
    console.log(
      count,
      elements.length,
      dialog,
      duration,
      Math.round(heap.usedSize / 1048576),
      Math.round(delay),
    );
    await p.context().close();
  }
  assert.deepEqual(issues, []);
} finally {
  await browser.close();
}
