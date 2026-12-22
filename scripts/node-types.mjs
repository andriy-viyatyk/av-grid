/**
 * Make the emitted declarations work for every way a package is resolved:
 * `node scripts/node-types.mjs <dist folder>`.
 *
 * `tsc` writes `from "./types"`, which only a bundler resolves. Under `moduleResolution: node16`
 * and `nodenext` a relative import needs its extension, and without it every type of the package is
 * silently `any` or missing. So the extension is added, and each file gets a `.d.cts` twin, because
 * TypeScript reads a `.d.ts` of a package with `"type": "module"` as ESM and refuses to `require` it.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const dist = resolve(process.argv[2] ?? "dist");
const files = readdirSync(dist, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".d.ts"))
    .map((file) => join(dist, file));

/** `from "./x"`, `import("./x")` and `import "./x"`, with or without an extension of an earlier run. */
const relativeImport = /(\bfrom\s+|\bimport\s*\(?\s*)"(\.\.?\/[^"]+?)(?:\.js)?"/g;

for (const file of files) {
    const source = readFileSync(file, "utf8");
    const withExtension = (extension) =>
        source.replace(relativeImport, (_, before, path) => {
            if (!existsSync(join(dirname(file), `${path}.d.ts`))) {
                console.error(`node-types: ${file} imports "${path}", which has no declarations`);
                process.exit(1);
            }
            return `${before}"${path}${extension}"`;
        });
    writeFileSync(file, withExtension(".js"), "utf8");
    // The React entry is ESM only.
    if (!file.includes(join(dist, "react"))) {
        writeFileSync(file.replace(/\.d\.ts$/, ".d.cts"), withExtension(".cjs"), "utf8");
    }
}

if (!files.length) {
    console.error(`node-types: no declarations in ${dist}`);
    process.exit(1);
}
console.log(`node-types: ${files.length} declarations in ${dist}`);
