import { createHash } from "node:crypto";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  cpSync,
  readdirSync,
  statSync,
  rmSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { zipSync, unzipSync } from "fflate";
import assert from "node:assert/strict";

process.chdir(resolve(import.meta.dirname, ".."));
const name = "TutorBoard-Portable",
  root = "release/" + name;
const version = "22.24.0";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const exeHash =
  "f691be7921d1e32d13307f3ed4ef16958d2ea36b69586c5a51043cbd220ca825";
async function resource(file, url, sha) {
  const target = ".runtime/" + file;
  if (!existsSync(target)) {
    const response = await fetch(url);
    if (!response.ok) throw Error(url + " HTTP " + response.status);
    const data = Buffer.from(await response.arrayBuffer());
    assert.equal(hash(data), sha);
    writeFileSync(target, data);
  }
  assert.equal(hash(readFileSync(target)), sha, file + " checksum mismatch");
  return target;
}
mkdirSync(".runtime", { recursive: true });
const exe = await resource(
  "node.exe",
  "https://nodejs.org/dist/v" + version + "/win-x64/node.exe",
  exeHash,
);
const license = await resource(
  "LICENSE",
  "https://raw.githubusercontent.com/nodejs/node/v" + version + "/LICENSE",
  "c738ae413cf561f174e34f6961f8ca458aae2369a73640dda6234c629b98bcc4",
);
assert(existsSync("tutor/dist/index.html"));
rmSync(root, { recursive: true, force: true });
cpSync("portable", root, { recursive: true });
cpSync("tutor/dist", root + "/app", { recursive: true });
cpSync(exe, root + "/runtime/node.exe");
cpSync(license, root + "/licenses/node.txt");
cpSync("LICENSE", root + "/licenses/excalidraw.txt");
cpSync("README-RU.md", root + "/README-RU.md");
let notices = "";
function addLicense(dir) {
  const meta = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  notices +=
    "\n" +
    meta.name +
    " " +
    meta.version +
    " " +
    JSON.stringify(meta.license || "") +
    "\n";
  for (const file of readdirSync(dir).filter((n) =>
    /^(licen[cs]e|notice|copyright)([-.].*)?$/i.test(n),
  )) {
    if (statSync(join(dir, file)).isFile())
      notices += readFileSync(join(dir, file), "utf8") + "\n";
  }
}
for (const dep of JSON.parse(
  readFileSync("tutor/dist/dependencies.json", "utf8"),
)) {
  addLicense(dep);
}
writeFileSync(root + "/licenses/dependencies.txt", notices);
rmSync(root + "/app/dependencies.json");
for (const file of ["Start.bat", "Stop.bat", "README-RU.txt", "VERSION.txt"]) {
  const target = root + "/" + file;
  writeFileSync(target, readFileSync(target, "utf8").replace(/\r?\n/g, "\r\n"));
}
const entries = {};
function pack(dir) {
  for (const f of readdirSync("release/" + dir, { withFileTypes: true })) {
    const key = dir + "/" + f.name;
    if (f.isDirectory()) pack(key);
    else entries[key] = readFileSync("release/" + key);
  }
}
pack(name);
const zip = zipSync(entries, { level: 6 });
const out = "release/" + name + "-Windows-x64.zip";
writeFileSync(out, zip);
const unpacked = unzipSync(readFileSync(out));
for (const [key, data] of Object.entries(entries))
  assert.equal(hash(data), hash(unpacked[key]), key);
for (const key of [
  "Start.bat",
  "Stop.bat",
  "server/server.cjs",
  "app/index.html",
  "runtime/node.exe",
  "licenses/node.txt",
  "app/pdf/wasm/jbig2.wasm",
])
  assert(unpacked[name + "/" + key]);
console.log(
  out,
  Object.keys(entries).length,
  "files",
  zip.length,
  "bytes",
  hash(zip),
);
