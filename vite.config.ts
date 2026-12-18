import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
    // `src/react/` imports the core by the package's own name, the specifier its published
    // declarations carry, and the grid imports the engine as `av-render-grid`
    // (packages/render-grid). Tests, boards and dev builds resolve both back to source, so no
    // build step stands between an edit and a test. The react bundle (vite.config.react.ts)
    // leaves `av-grid` external instead, and vite.config.module.ts leaves the engine external.
    //
    // This build — dist/av-grid.js and dist/av-grid.umd.cjs — **bundles the engine in**: those
    // are the single files boards and CDN users download, so they must stay self-contained.
    resolve: {
        alias: {
            "av-grid": resolve(import.meta.dirname, "src/index.ts"),
            "av-render-grid": resolve(import.meta.dirname, "packages/render-grid/src/index.ts"),
        },
    },
    build: {
        lib: {
            entry: resolve(import.meta.dirname, "src/index.ts"),
            name: "AVGrid",
            fileName: (format) =>
                format === "es" ? "av-grid.js" : "av-grid.umd.cjs",
            formats: ["es", "umd"],
        },
        // Nothing is external: the engine and everything else are bundled.
        rollupOptions: {},
        sourcemap: true,
        target: "es2022",
    },
});
