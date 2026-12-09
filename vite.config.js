import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// Sharpen freedraw (pen) rendering toward Miro-like crisp corners. Excalidraw 0.18
// hardcodes perfect-freehand { smoothing: .5, streamline: .5 } for freedraw, which melts
// small sharp turns (Arabic letter teeth). The live one-euro input filter (src/pen.js)
// already smooths pointer input, so render-time smoothing can be low. Running inside the
// vite pipeline keeps content-hashed asset filenames correct (cache-safe). Fails the build
// loudly if an Excalidraw upgrade changes the literal. Tripwire test: server/test/freedraw-patch.test.mjs
const FREEDRAW_PATCH_FROM = "thinning:.6,smoothing:.5,streamline:.5";
const FREEDRAW_PATCH_TO = "thinning:.6,smoothing:.15,streamline:.2";
function freedrawRenderPatch() {
  let patchedModules = 0;
  return {
    name: "freedraw-render-patch",
    enforce: "post",
    transform(code, id) {
      if (!id.includes("@excalidraw")) return null;
      const count = code.split(FREEDRAW_PATCH_FROM).length - 1;
      if (count === 0) return null;
      if (count !== 1) throw new Error(`freedraw-render-patch: expected 1 occurrence in ${id}, found ${count}`);
      patchedModules += 1;
      return code.split(FREEDRAW_PATCH_FROM).join(FREEDRAW_PATCH_TO);
    },
    buildEnd() {
      if (patchedModules !== 1) throw new Error(`freedraw-render-patch: patched ${patchedModules} modules, expected 1`);
    },
  };
}

export default defineConfig({
  plugins: [react(), freedrawRenderPatch()],
  define: { "process.env.IS_PREACT": JSON.stringify("false") },
  server: { proxy: { "/api": "http://localhost:8787", "/ws": { target: "ws://localhost:8787", ws: true } } },
  build: { rollupOptions: { maxParallelFileOps: 1, cache: false }, chunkSizeWarningLimit: 4000, reportCompressedSize: false, minify: process.env.MINIFY === "0" ? false : "esbuild" },
});
