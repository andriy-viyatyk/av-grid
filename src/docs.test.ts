/**
 * The documents against the code: a link that leads nowhere, and a public name that no page mentions,
 * fail here instead of waiting for a reader.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as engine from "av-render-grid";
import * as library from "./index";

const root = resolve(import.meta.dirname, "..");
const read = (file: string) => readFileSync(resolve(root, file), "utf8").replace(/\r\n/g, "\n");

const ENGINE_API = "packages/render-grid/docs/api.md";
/** What is in each package. A link from one of these files to anything else has to be a URL. */
const PACKAGES = [
    { folder: "", files: ["README.md", "CHANGELOG.md", "docs/api.md", "docs/react-api.md"] },
    { folder: "packages/render-grid", files: ["README.md", "docs/api.md"] },
];
const SHIPPED = PACKAGES.flatMap(({ folder, files }) =>
    files.map((file) => (folder ? `${folder}/${file}` : file)),
);
const OTHERS = [
    "CLAUDE.md",
    "docs/architecture.md",
    "docs/boards.md",
    "docs/capabilities.md",
    "docs/decisions.md",
    "docs/history.md",
    "docs/invariants.md",
    "docs/releasing.md",
    "examples/README.md",
    "examples/persephone-board/README.md",
];

const withoutCode = (text: string) => text.replace(/^```[\s\S]*?^```/gm, "");

/** The anchors of a page, the way GitHub makes them. */
function anchorsOf(file: string): Set<string> {
    const seen = new Map<string, number>();
    const anchors = new Set<string>();
    for (const [, title] of withoutCode(read(file)).matchAll(/^#+ +(.+)$/gm)) {
        const slug = title
            .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\s_-]/gu, "")
            .trim()
            .replace(/ /g, "-");
        const count = seen.get(slug) ?? 0;
        seen.set(slug, count + 1);
        anchors.add(count ? `${slug}-${count}` : slug);
    }
    return anchors;
}

/** Links to files of this repository, a URL of it included. */
function linksOf(file: string) {
    const links = [...withoutCode(read(file)).matchAll(/\]\(([^)\s]+)\)/g)].map(([, target]) => target);
    return links.flatMap((target) => {
        const own = /^https:\/\/github\.com\/andriy-viyatyk\/av-grid\/(?:blob|tree)\/main\/(.*)$/.exec(target);
        if (!own && /^[a-z]+:/.test(target)) return [];
        const [path, anchor] = (own?.[1] ?? target).split("#");
        const to = own ? path : path ? relative(root, resolve(root, dirname(file), path)).replace(/\\/g, "/") : file;
        return [{ target, to, anchor, isUrl: Boolean(own) }];
    });
}

describe("links", () => {
    it.each([...SHIPPED, ...OTHERS])("of %s lead somewhere", (file) => {
        const broken = linksOf(file).filter(
            ({ to, anchor }) =>
                !existsSync(resolve(root, to)) ||
                (anchor && to.endsWith(".md") && !anchorsOf(to).has(anchor)),
        );
        expect(broken.map(({ target }) => target)).toEqual([]);
    });

    it.each(SHIPPED)("of %s work in the package, where the rest of the repository is not", (file) => {
        const own = [...PACKAGES].reverse().find(({ folder }) => file.startsWith(folder))!;
        const shipped = own.files.map((name) => (own.folder ? `${own.folder}/${name}` : name));
        const outside = linksOf(file).filter(({ to, isUrl }) => !isUrl && !shipped.includes(to));
        expect(outside.map(({ target }) => target)).toEqual([]);
    });
});

describe("the reference names everything that is public", () => {
    const missing = (names: Iterable<string>, page: string) => {
        const text = read(page);
        return [...names].filter((name) => !new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(text));
    };
    /** The members an interface declares, and the public ones of a class. */
    const membersOf = (file: string, start: string) => {
        const source = read(file);
        const from = source.indexOf(start);
        expect(from).toBeGreaterThanOrEqual(0);
        const body = source.slice(from, source.indexOf("\n}\n", from));
        return [...body.matchAll(/^ {4}(?:static |get |readonly )*([a-zA-Z]\w*)[?(<:]/gm)]
            .map(([, name]) => name)
            .filter((name) => name !== "constructor");
    };

    it("the exports of av-grid", () => {
        const engineOnly = new Set(Object.keys(engine));
        const own = Object.keys(library).filter((name) => !engineOnly.has(name));
        expect(missing(own, "docs/api.md")).toEqual([]);
    });

    it("the options, the columns and the methods", () => {
        const names = [
            ...membersOf("src/options.ts", "export interface AVGridOptions"),
            ...membersOf("src/types.ts", "export interface Column<"),
            ...membersOf("src/types.ts", "export interface TreeColumnOptions<"),
            ...membersOf("src/AVGrid.ts", "export class AVGrid<"),
        ];
        expect(names.length).toBeGreaterThan(150);
        expect(missing(names, "docs/api.md")).toEqual([]);
    });

    it("the CSS tokens", () => {
        const tokens = read("src/styles/av-grid.css.ts").match(/--avg-[a-z-]+(?=:)/g)!;
        expect(missing(new Set(tokens), "docs/api.md")).toEqual([]);
    });

    it("the exports, the options and the members of av-render-grid", () => {
        const names = [
            ...Object.keys(engine),
            ...membersOf("packages/render-grid/src/render/RenderGridModel.ts", "export interface RenderGridOptions"),
            ...membersOf("packages/render-grid/src/render/RenderGrid.ts", "export interface RenderGridShellOptions"),
            ...membersOf("packages/render-grid/src/measured/MeasuredRowGrid.ts", "export class MeasuredRowGrid"),
            ...membersOf("packages/render-grid/src/measured/MeasuredRowHeights.ts", "export interface MeasuredRowHeightOptions"),
        ];
        expect(missing(names, ENGINE_API)).toEqual([]);
    });

    it("the callback props of the React page are the callback options", () => {
        expect(missing(library.CALLBACK_OPTION_KEYS, "docs/react-api.md")).toEqual([]);
    });
});
