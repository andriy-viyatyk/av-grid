/*
 * `dist/av-grid.module.js` — the grid's ESM build for bundlers, with the engine **external**.
 *
 * It is the file the `"."` export's `import` condition (and `module`) names, so an app that
 * imports both `av-grid` and `av-render-grid` gets one copy of the engine and one `Model`
 * class, not two. The self-contained `dist/av-grid.js` (vite.config.ts) stays the single file
 * boards, examples and CDN users download.
 *
 * Rollup checks `external` against the bare specifier before any resolution, and this config
 * has no `av-render-grid` alias, so the import is left exactly as written.
 */

import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
    build: {
        lib: {
            entry: resolve(import.meta.dirname, "src/index.ts"),
            fileName: () => "av-grid.module.js",
            formats: ["es"],
        },
        // Never wipe the core artifacts this build runs after.
        emptyOutDir: false,
        rollupOptions: {
            external: ["av-render-grid"],
        },
        sourcemap: true,
        target: "es2022",
    },
});
