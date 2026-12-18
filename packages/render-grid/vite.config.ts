/*
 * The `av-render-grid` bundles: `dist/render-grid.js` (ESM) and `dist/render-grid.umd.cjs`
 * (UMD, global `AVRenderGrid` — not `RenderGrid`, which would make the namespace and the class
 * share a name; the class is `AVRenderGrid.RenderGrid`).
 *
 * Paths are absolute because this config also runs from the repository root:
 * `build:board:render` builds the engine straight into `test-boards/RenderGridTest/lib/`.
 */

import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
    build: {
        outDir: resolve(import.meta.dirname, "dist"),
        lib: {
            entry: resolve(import.meta.dirname, "src/index.ts"),
            name: "AVRenderGrid",
            fileName: (format) =>
                format === "es" ? "render-grid.js" : "render-grid.umd.cjs",
            formats: ["es", "umd"],
        },
        // No runtime dependencies — nothing is external, everything is bundled.
        rollupOptions: {},
        sourcemap: true,
        target: "es2022",
    },
});
