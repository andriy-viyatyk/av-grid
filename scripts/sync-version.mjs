/**
 * Copy `package.json`'s version everywhere else it is quoted, for both packages.
 *
 * The version lives in six places:
 * - av-grid: `package.json`, `AVGrid.version`, and the `version` export of `src/index.ts`;
 * - the engine (`packages/render-grid`, published as `av-render-grid`): its `package.json`
 *   and the `version` export of its `src/index.ts`;
 * - av-grid's exact dependency on the engine, `dependencies["av-render-grid"]`.
 *
 * The two packages are versioned in **lockstep** (task 77): one `npm version` moves both, and
 * av-grid depends on the engine at exactly its own version, so it can never meet an engine it
 * was not tested with. The source constants are string literals rather than a read of
 * `package.json`, because the libraries ship to a browser and must not depend on a manifest
 * being resolvable at runtime. A test asserts they all agree, so a release that forgets this
 * step fails the build rather than shipping a bundle that lies about its own version.
 *
 * Last, the lockfile is refreshed (`npm install --package-lock-only`): it records the
 * workspace's version and av-grid's dependency range, and a stale one makes `npm ci` — the
 * release workflow's install — fail.
 *
 * Run automatically by `npm version` — see the `version` lifecycle script in `package.json`, which
 * runs after the manifest is bumped and before the commit is made, and `git add`s every file this
 * writes, so the sync lands in the same commit as the bump. Also safe to run by hand.
 */

import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ENGINE = "av-render-grid";
const ENGINE_DIR = "packages/render-grid";

const rootManifestPath = resolve(root, "package.json");
const rootManifest = JSON.parse(readFileSync(rootManifestPath, "utf8"));
const { version } = rootManifest;

if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
    console.error(`sync-version: "${version}" is not a valid semver version`);
    process.exit(1);
}

let changed = false;

/** Rewrite a JSON manifest through `edit`, keeping the repo's 4-space style. */
function syncManifest(file, edit) {
    const path = resolve(root, file);
    const source = readFileSync(path, "utf8");
    const manifest = JSON.parse(source);
    edit(manifest);
    const next = JSON.stringify(manifest, null, 4) + "\n";
    if (next !== source.replace(/\r\n/g, "\n")) {
        writeFileSync(path, next, "utf8");
        console.log(`sync-version: ${file} → ${version}`);
        changed = true;
    } else {
        console.log(`sync-version: ${file} already ${version}`);
    }
}

syncManifest("package.json", (m) => {
    if (!m.dependencies?.[ENGINE]) {
        console.error(`sync-version: package.json has no dependency on ${ENGINE}`);
        process.exit(1);
    }
    m.dependencies[ENGINE] = version;
});
syncManifest(`${ENGINE_DIR}/package.json`, (m) => {
    m.version = version;
});

/** Each site is matched by the assignment, so the string itself can be anything. */
const sites = [
    {
        file: "src/AVGrid.ts",
        pattern: /(static readonly version = ")[^"]*(")/,
    },
    {
        file: "src/index.ts",
        pattern: /(export const version = ")[^"]*(")/,
    },
    {
        file: `${ENGINE_DIR}/src/index.ts`,
        pattern: /(export const version = ")[^"]*(")/,
    },
];

for (const { file, pattern } of sites) {
    const path = resolve(root, file);
    const source = readFileSync(path, "utf8");

    if (!pattern.test(source)) {
        console.error(`sync-version: no version assignment found in ${file}`);
        process.exit(1);
    }

    const next = source.replace(pattern, `$1${version}$2`);
    if (next !== source) {
        writeFileSync(path, next, "utf8");
        console.log(`sync-version: ${file} → ${version}`);
    } else {
        console.log(`sync-version: ${file} already ${version}`);
    }
}

// The lockfile names the workspace's version and the dependency range; refresh it whenever a
// manifest moved. `npm version` has already rewritten the root's own entry by this point.
if (changed) {
    execSync("npm install --package-lock-only --ignore-scripts --no-audit --no-fund", {
        cwd: root,
        stdio: "inherit",
    });
    console.log("sync-version: package-lock.json refreshed");
}
