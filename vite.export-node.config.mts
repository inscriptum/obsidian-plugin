import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { jsxToTtPlugin } from "./vite/vite-plugin-jsx-to-tt.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));

/**
 * The Node renderer bundle (issue export-node-renderer): the shared export
 * core plus the Node adapter, runnable without Obsidian. jsdom and dompurify
 * stay external — they are pinned Node dependencies of the kit
 * (package.json), not bundled code, so their versions are auditable.
 */
export default defineConfig({
  plugins: [jsxToTtPlugin()],
  define: { "process.env.EDITOR_VERSION": JSON.stringify("export-node"), "process.env.EDITOR_BUILD_TAG": JSON.stringify("") },
  resolve: { alias: { obsidian: path.join(root, "src/export/adapters/nodePlatform.ts") } },
  build: {
    target: "node22",
    outDir: "dist/export-node",
    emptyOutDir: true,
    lib: {
      entry: {
        renderer: "src/export/adapters/nodeRenderer.ts",
        "schema-artifact": "src/export/adapters/schemaArtifactEntry.ts",
        "page-migrations": "src/export/adapters/nodePageMigrations.ts",
      },
      formats: ["es"],
      fileName: (_format, entryName) => `${entryName}.mjs`,
    },
    // Node builtins and the pinned kit dependencies stay external. Mermaid
    // is external too and must NEVER be bundled into the kit: rendering
    // happens in the reader's browser from the pinned CDN (mermaidRuntime),
    // and the lazy mermaid chunks would otherwise ship as dead weight. The
    // dynamic import that reaches the library is unreachable in Node — the
    // renderer never passes renderDiagram.
    rollupOptions: { external: [/^node:/, "jsdom", "dompurify", "mermaid"] },
  },
});
