import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:http";
import { resolve, join } from "node:path";
import { once } from "node:events";
import assert from "node:assert/strict";
import { fresh, issues, launch, url } from "./helpers.mjs";

const root = resolve(process.argv[2] || "release/TutorBoard-Portable");
const win = process.platform === "win32";
function run(cmd) {
  const exe = win ? join(root, "runtime/node.exe") : process.execPath;
  return promisify(execFile)(exe, [join(root, "server/server.cjs"), cmd], {
    timeout: 15000,
  });
}
const probe = () =>
  fetch(url + "/__tutor/health", {
    headers: { "X-Tutor-Control": "probe" },
    signal: AbortSignal.timeout(2000),
  });
await assert.rejects(probe);
const foreign = createServer((req, res) => res.end("Another program"));
foreign.listen(3030, "127.0.0.1");
await once(foreign, "listening");
try {
  await assert.rejects(run("start"), /3030/);
  await assert.rejects(run("stop"), /3030/);
  assert.equal(await (await probe()).text(), "Another program");
} finally {
  foreign.close();
  foreign.closeAllConnections();
  await once(foreign, "close");
}
console.log("PASS occupied port");
await run("start");
try {
  const before = (await probe()).headers.get("X-Tutor-Nonce");
  assert(before);
  await run("start");
  assert.equal((await probe()).headers.get("X-Tutor-Nonce"), before);
  console.log("PASS same instance");
  assert.match(await (await fetch(url)).text(), /<title>Tutor Board/);
  for (const path of [
    "/server/server.cjs",
    "/runtime/node.exe",
    "/assets/",
    "/assets/%2e%2e%2fserver/server.cjs",
    "/assets/main.ts",
    "/.git/config",
  ]) {
    assert.equal((await fetch(url + path)).status, 404);
  }
  assert.equal(
    (await fetch(url + "/__tutor/stop", { method: "POST" })).status,
    405,
  );
  assert.equal(
    (await fetch(url + "/pdf/wasm/jbig2.wasm")).headers.get("content-type"),
    "application/wasm",
  );
  console.log("PASS static isolation and WASM");
  const browser = await launch();
  try {
    const p = await fresh(browser);
    await p.locator("canvas.interactive").waitFor();
    assert.deepEqual(issues, []);
  } finally {
    await browser.close();
  }
  console.log("PASS offline UI");
} finally {
  await run("stop");
}
await assert.rejects(probe);
console.log("PASS stopped");
