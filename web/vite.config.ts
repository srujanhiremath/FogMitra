import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// One version for the Android app, its download page and its update banner.
const app = JSON.parse(readFileSync(new URL("./app-version.json", import.meta.url), "utf8")) as { version: string; build: number };

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(app.version), __APP_BUILD__: JSON.stringify(app.build) },
  build: { target: "es2022", sourcemap: true },
});
