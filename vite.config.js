import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  define: { "process.env.IS_PREACT": JSON.stringify("false") },
  server: { proxy: { "/api": "http://localhost:8787", "/ws": { target: "ws://localhost:8787", ws: true } } },
  build: { rollupOptions: { maxParallelFileOps: 1, cache: false }, chunkSizeWarningLimit: 4000, reportCompressedSize: false, minify: process.env.MINIFY === "0" ? false : "esbuild" },
});
