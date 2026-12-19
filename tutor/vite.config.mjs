import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import svgr from "vite-plugin-svgr";
import { resolve } from "node:path";
import { cpSync } from "node:fs";

const packages = [
  "excalidraw",
  "common",
  "element",
  "math",
  "fractional-indexing",
  "laser-pointer",
  "utils",
];
const root = import.meta.dirname;
const resources = ["cmaps", "iccs", "standard_fonts", "wasm"];
export default defineConfig({
  define: { "import.meta.env.VITE_TUTOR_OFFLINE": "true" },
  optimizeDeps: {
    include: [
      "pdf-lib",
      "fflate",
      "pdfjs-dist/legacy/build/pdf.mjs",
      "pdfjs-dist/legacy/build/pdf.worker.mjs",
    ],
  },
  resolve: {
    alias: packages.map((name) => ({
      find: "@excalidraw/" + name,
      replacement: resolve(
        root,
        "../packages",
        name,
        name === "excalidraw" ? "." : "src",
      ),
    })),
  },
  plugins: [
    react(),
    svgr(),
    {
      name: "pdf-assets",
      buildStart() {
        for (const dir of resources) {
          cpSync(
            resolve(root, "../node_modules/pdfjs-dist", dir),
            resolve(root, "public/pdf", dir),
            { recursive: true },
          );
        }
      },
    },
  ],
  build: {
    target: "es2022",
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("commonjsHelpers")) return "common";
          if (id.includes("pdfjs-dist") && !id.includes("pdf.worker"))
            return "pdfjs";
        },
      },
    },
  },
});
