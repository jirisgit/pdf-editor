import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/* Everything ships as static assets: no server routes, no API, no analytics.
   The built `dist/` folder opens from any static host or a local file server. */
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: { target: "es2022", chunkSizeWarningLimit: 1600 },
  worker: { format: "es" },
});
