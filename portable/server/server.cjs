"use strict";
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { createHash, randomUUID } = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");

const host = "127.0.0.1",
  port = 3030,
  authority = host + ":" + port,
  origin = "http://" + authority;
const root = path.resolve(__dirname, "../app");
const identity =
  "TutorBoard/1-" + createHash("sha256").update(root).digest("hex");
const busy =
  "Порт 3030 занят другой программой или другой копией Tutor Board. Остановите её и повторите запуск.";
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".wasm": "application/wasm",
  ".ttf": "font/ttf",
  ".bcmap": "application/octet-stream",
  ".icc": "application/octet-stream",
  ".pfb": "application/octet-stream",
};
function serve() {
  const nonce = randomUUID();
  const server = http.createServer((req, res) => {
    function finish(code, body = "") {
      res.writeHead(code);
      res.end(body);
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'self' blob: data:; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; frame-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
    );
    if (req.headers.host !== authority) return finish(403);
    const url = req.url.split("?")[0];
    if (url === "/__tutor/health" && req.method === "GET") {
      res.setHeader("X-Tutor-Instance", identity);
      if (!req.headers.origin && req.headers["x-tutor-control"] === "probe")
        res.setHeader("X-Tutor-Nonce", nonce);
      return finish(200, "Tutor Board");
    }
    if (
      url === "/__tutor/stop" &&
      req.method === "POST" &&
      !req.headers.origin &&
      req.headers["x-tutor-control"] === nonce
    ) {
      finish(200, "Stopped");
      server.close();
      server.closeAllConnections();
      return;
    }
    if (!["GET", "HEAD"].includes(req.method)) return finish(405);
    let name;
    try {
      name = decodeURIComponent(url);
    } catch {
      return finish(400);
    }
    if (name === "/") name = "/index.html";
    const type = types[path.extname(name)];
    if (
      !type ||
      !/^\/(?:index\.html|mark\.svg|local\.js|(?:assets|pdf)\/[a-zA-Z0-9._/-]+)$/.test(
        name,
      ) ||
      name.split("/").some((part) => part.startsWith("."))
    )
      return finish(404);
    const target = path.join(root, name);
    fs.realpath(target, (err, real) => {
      if (err || !real.startsWith(root + path.sep)) return finish(404);
      fs.stat(real, (err, stat) => {
        if (err || !stat.isFile()) return finish(404);
        res.writeHead(200, {
          "Content-Type": type,
          "Content-Length": stat.size,
        });
        if (req.method === "HEAD") return res.end();
        fs.createReadStream(real)
          .on("error", () => res.destroy())
          .pipe(res);
      });
    });
  });
  server.on("error", (err) => {
    console.error(err.code === "EADDRINUSE" ? busy : err.message);
    process.exitCode = 1;
  });
  server.listen(port, host);
}
async function probe() {
  try {
    const res = await fetch(origin + "/__tutor/health", {
      headers: { "X-Tutor-Control": "probe" },
      redirect: "error",
      signal: AbortSignal.timeout(1500),
    });
    const token = res.headers.get("X-Tutor-Nonce");
    if (!res.ok || res.headers.get("X-Tutor-Instance") !== identity || !token)
      throw Error(busy);
    return token;
  } catch (e) {
    if (e.cause?.code === "ECONNREFUSED") return null;
    throw Error(busy);
  }
}
async function main() {
  const action = process.argv[2];
  if (action === "serve") return serve();
  let token = await probe();
  if (action === "stop") {
    if (!token) return;
    const res = await fetch(origin + "/__tutor/stop", {
      method: "POST",
      headers: { "X-Tutor-Control": token },
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) throw Error("Не удалось остановить сервер.");
    await res.text();
    return;
  }
  if (action !== "start") throw Error("Используйте start или stop");
  for (const file of [
    "index.html",
    "local.js",
    "assets",
    "pdf/wasm/openjpeg.wasm",
  ]) {
    if (!fs.existsSync(path.join(root, file)))
      throw Error("Распакуйте архив полностью. Не найден " + file);
  }
  if (!token) {
    const child = spawn(process.execPath, [__filename, "serve"], {
      detached: true,
      windowsHide: true,
      stdio: "ignore",
    });
    child.unref();
    for (let i = 0; i < 60 && !token; i++) {
      await wait(125);
      token = await probe();
    }
  }
  if (!token) throw Error("Сервер не запущен. Проверьте доступ к порту 3030.");
  const page = await fetch(origin, {
    redirect: "error",
    signal: AbortSignal.timeout(3000),
  });
  if (!page.ok || !(await page.text()).includes("<title>Tutor Board</title>"))
    throw Error("Не найдена сборка Tutor Board.");
  console.log(origin);
  if (process.argv.includes("--open") && process.platform === "win32") {
    const child = spawn(
      path.join(process.env.SystemRoot, "System32", "rundll32.exe"),
      ["url.dll,FileProtocolHandler", origin],
      { windowsHide: true, stdio: "ignore", detached: true },
    );
    child.unref();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
