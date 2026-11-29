import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { jsxToTtPlugin } from "./vite/vite-plugin-jsx-to-tt.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [jsxToTtPlugin()],
  define: { "process.env.EDITOR_VERSION": JSON.stringify("export"), "process.env.EDITOR_BUILD_TAG": JSON.stringify("") },
  resolve: { alias: { obsidian: path.join(root, "src/export/adapters/nodePlatform.ts") } },
  build: {
    outDir: "dist/export-core",
    emptyOutDir: true,
    lib: { entry: "src/export/core.ts", formats: ["es"], fileName: "core" },
  },
});
