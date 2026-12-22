import { describe, expect, it } from "vitest";
import {
    cellText,
    columnDisplayValue,
    compareValues,
    copyText,
    defaultCompare,
    defaultValidate,
    exactText,
    formatDisplayValue,
    gridBoolean,
    packValue,
    parseValue,
    sameValue,
    unpackValue,
    valueKey,
    valueLabel,
    valueTest,
} from "./cellValue";
import type { Column } from "./types";

/** Through JSON, as storage and the clipboard take it. */
const carried = (value: unknown) => unpackValue(JSON.parse(JSON.stringify(packValue(value))));

/**
 * The table of cases. One row per kind of value a cell can hold, one column per question the grid
 * asks about it — a new kind of value is a new row here, and every question has to be answered.
 *
 * `n/a` texts that depend on the locale are built with the same `Date` methods the grid uses.
 */
const day = new Date(2026, 0, 2, 3, 4, 5);
const never = new Date(NaN);

const CASES: Array<{
    what: string;
    value: unknown;
    /** In a cell, and as clipboard text unless `copied` says otherwise. */
    shown: string;
    copied?: string;
    /** In a filter's list, when it is not what the cell shows. */
    label?: string;
    date: string;
    phone?: string;
    /** Into a `"number"` column, a `"boolean"` column, and one without a type. */
    number: unknown;
    boolean: boolean;
    untyped?: unknown;
}> = [
    { what: "zero", value: 0, shown: "0", date: "0", number: 0, boolean: false },
    { what: "a number", value: 12.5, shown: "12.5", date: "12.5", number: 12.5, boolean: true },
    { what: "NaN", value: NaN, shown: "NaN", date: "NaN", number: 0, boolean: false },
    { what: "a number as text", value: "12", shown: "12", date: "", number: 12, boolean: true },
    { what: "zero as text", value: "0", shown: "0", date: "", number: 0, boolean: false },
    { what: "text", value: "n/a", shown: "n/a", date: "n/a", number: 0, boolean: true },
    { what: "empty text", value: "", shown: "", date: "", number: 0, boolean: false },
    {
        what: "null",
        value: null,
        shown: "",
        label: "(null)",
        date: "",
        number: null,
        boolean: false,
    },
    {
        what: "undefined, as the Delete key gives it",
        value: undefined,
        shown: "",
        label: "(undefined)",
        date: "",
        number: null,
        boolean: false,
    },
    { what: "true", value: true, shown: "true", date: "true", number: 1, boolean: true },
    { what: "false", value: false, shown: "false", date: "false", number: 0, boolean: false },
    {
        what: "a date",
        value: day,
        shown: day.toLocaleString(),
        date: day.toLocaleDateString(),
        number: day.getTime(),
        boolean: true,
    },
    {
        what: "an invalid date",
        value: never,
        shown: "Invalid Date",
        date: "Invalid Date",
        number: 0,
        boolean: true,
    },
    {
        what: "a date as text",
        value: day.toISOString(),
        shown: day.toISOString(),
        date: day.toLocaleDateString(),
        number: 0,
        boolean: true,
    },
    {
        what: "a day as text",
        value: "2026-01-02",
        shown: "2026-01-02",
        date: day.toLocaleDateString(),
        number: 0,
        boolean: true,
    },
    {
        what: "an object",
        value: { a: 1 },
        shown: "[object Object]",
        copied: '{"a":1}',
        date: "[object Object]",
        number: 0,
        boolean: true,
    },
    {
        what: "ten digits",
        value: "5551234567",
        shown: "5551234567",
        date: "",
        phone: "(555) 123-4567",
        number: 5551234567,
        boolean: true,
    },
    {
        what: "ten digits as a number",
        value: 5551234567,
        shown: "5551234567",
        date: "5551234567",
        phone: "(555) 123-4567",
        number: 5551234567,
        boolean: true,
    },
];

describe("what a value is", () => {
    const column = (extra: Partial<Column> = {}): Column => ({ key: "v", ...extra });

    describe.each(CASES)("$what", ({ value, shown, copied, label, date, phone, ...typed }) => {
        const row = { v: value };

        it("is shown", () => {
            expect(formatDisplayValue(value)).toBe(shown);
            expect(cellText(column(), row, value)).toBe(shown);
            expect(formatDisplayValue(value, "phone")).toBe(phone ?? shown);
        });

        it("is shown as a date where it is one, and as itself where it is not", () => {
            // A bare number in text is a year to `Date`; what it makes of one is not ours to pin.
            if (typeof value === "string" && /^\d+$/.test(value)) return;
            expect(formatDisplayValue(value, "date")).toBe(date);
        });

        it("is copied, and named in a filter's list", () => {
            expect(copyText(value)).toBe(copied ?? shown);
            expect(valueLabel(value)).toBe(label ?? shown);
        });

        it("is typed into a column", () => {
            expect(parseValue(column({ dataType: "number" }), value)).toBe(typed.number);
            expect(parseValue(column({ dataType: "boolean" }), value)).toBe(typed.boolean);
            expect(parseValue(column(), value)).toBe(value);
        });

        it("equals itself, read again, and nothing else in this table", () => {
            const again = carried(value);
            expect(sameValue(value, again)).toBe(true);
            expect(valueTest([value])(again)).toBe(true);
            for (const other of CASES) {
                if (Object.is(other.value, value)) continue;
                expect(sameValue(value, other.value)).toBe(false);
                expect(valueTest([other.value])(value)).toBe(false);
            }
        });
    });
});

describe("parseValue", () => {
    const column = (extra: Partial<Column> = {}): Column => ({ key: "v", ...extra });

    it("keeps a number column a number for text that is not one", () => {
        for (const text of ["12a", "1,234", "N/A", "", "  "]) {
            expect(defaultValidate(column({ dataType: "number" }), {}, text)).toBe(0);
        }
    });

    it("keeps an untyped cell that held a number a number, when the text is one", () => {
        expect(parseValue(column(), "12", 5)).toBe(12);
        expect(parseValue(column(), "n/a", 5)).toBe("n/a");
        expect(parseValue(column(), "", 5)).toBe("");
        expect(parseValue(column(), "12", "5")).toBe("12");
        expect(parseValue(column({ dataType: "string" }), "12", 5)).toBe("12");
    });

    describe("with options", () => {
        it.each([
            ["one of them", ["open", "closed"], undefined, "open", "open"],
            ["not one of them", ["open", "closed"], undefined, "shut", undefined],
            ["empty text, which clears the cell", ["open"], undefined, "", ""],
            ["the text of a number", [1, 2, 3], undefined, "2", 2],
            ["a number written another way", [1, 2, 3], undefined, " 2.0 ", 2],
            ["the text of another number", [1, 2, 3], undefined, "99", undefined],
            ["the same in a number column", [1, 2, 3], "number", "99", undefined],
            ["text that is no number", [0, 1], "number", "abc", undefined],
            ["zero, which is an option", [0, 1], "number", "0", 0],
            ["zero, which is none", [1, 2], undefined, 0, undefined],
            ["empty text where zero is an option", [0, 1], "number", "", 0],
            ["empty text where it is none", [1, 2], "number", "", null],
            ["a date read again", [day], undefined, new Date(day), day],
            ["the text of a date", [day], undefined, day.toLocaleString(), day],
        ])("takes %s", (_what, options, dataType, value, expected) => {
            const col = column({ options, dataType: dataType as Column["dataType"] });
            // The previous value has no say in it: it is a number, and so is `99`.
            expect(parseValue(col, value, 1)).toBe(expected);
        });

        it("refuses nothing when they are only suggested, or not known yet", () => {
            expect(parseValue(column({ options: ["a"], freeText: true }), "b")).toBe("b");
            expect(parseValue(column({ options: () => ["a"] }), "b")).toBe("b");
        });
    });
});

describe("gridBoolean", () => {
    it.each(["false", "No", "0", "", 0, null, undefined, false])("reads %j as false", (value) => {
        expect(gridBoolean(value)).toBe(false);
    });
    it.each(["true", "yes", "1", 1, true])("reads %j as true", (value) => {
        expect(gridBoolean(value)).toBe(true);
    });
});

describe("cellText", () => {
    it("hides a zero only where the column asks for it and shows the value itself", () => {
        const row = { v: 0 };
        expect(cellText({ key: "v", hideZero: true }, row, 0)).toBe("");
        expect(cellText({ key: "v", hideZero: true, displayFormat: "text" }, row, 0)).toBe("0");
        expect(cellText({ key: "v", hideZero: true }, { v: "0" }, "0")).toBe("0");
    });

    it("reads a formatValue that returns no text as a value", () => {
        const column = { key: "v", formatValue: () => null as any };
        expect(cellText(column, {}, 5)).toBe("");
        expect(columnDisplayValue(column, {})).toBeNull();
    });
});

describe("compareValues", () => {
    const sorted: unknown[] = [
        null,
        -Infinity,
        -1,
        0,
        2,
        3n,
        10,
        Infinity,
        NaN,
        new Date(1),
        new Date(2),
        never,
        "10",
        "9",
        "a",
        "B",
        false,
        true,
        { a: 1 },
    ];

    it("is an order: every pair, both ways round", () => {
        for (let i = 0; i < sorted.length; i++) {
            for (let j = 0; j < sorted.length; j++) {
                expect(Math.sign(compareValues(sorted[i], sorted[j])) || 0).toBe(Math.sign(i - j));
            }
        }
    });

    it("calls equal what does not differ", () => {
        expect(compareValues(null, undefined)).toBe(0);
        expect(compareValues(1n, 1)).toBe(0);
        expect(compareValues(NaN, NaN)).toBe(0);
        expect(compareValues(never, new Date("x"))).toBe(0);
    });

    it("sorts a column of numbers and text", () => {
        const rows = [3, "n/a", 1, "x", NaN, 2, null].map((v) => ({ v }));
        expect([...rows].sort(defaultCompare("v")).map((r) => r.v)).toEqual([
            null, 1, 2, 3, NaN, "n/a", "x",
        ]);
    });

    it("keeps one comparator per key, which is how a changed sort is noticed", () => {
        expect(defaultCompare("v")).toBe(defaultCompare("v"));
        expect(defaultCompare()).toBe(defaultCompare());
    });
});

describe("equality by content", () => {
    it("reads objects by what is in them", () => {
        expect(sameValue({ a: [1, day] }, { a: [1, new Date(day)] })).toBe(true);
        expect(sameValue({ a: 1, b: undefined }, { a: 1 })).toBe(true);
        expect(sameValue({ a: 1 }, { a: "1" })).toBe(false);
        expect(sameValue([Infinity], [null])).toBe(false);
        expect(sameValue(/a/, /b/)).toBe(false);
    });

    it("leaves what cannot be written down to its identity", () => {
        class Money {
            constructor(readonly cents: number) {}
        }
        const price = new Money(5);
        const cycle: any = {};
        cycle.self = cycle;
        for (const value of [price, cycle, new Map([[1, 2]]), { f: () => 1 }]) {
            expect(exactText(value)).toBeUndefined();
            expect(valueKey(value)).toBe(value);
            expect(sameValue(value, value)).toBe(true);
        }
        expect(sameValue(price, new Money(5))).toBe(false);
    });
});

describe("packValue and unpackValue", () => {
    it.each([
        ["nested values", { a: [1, null, undefined, { b: day }], c: "x" }],
        ["numbers JSON has no word for", [NaN, Infinity, -Infinity, 12n]],
        ["an array that looks like a written value", ["date", 5]],
        ["a key that means something else to an object", JSON.parse('{"__proto__": 1}')],
        ["a pattern", [/a+/gi]],
    ])("bring back %s", (_what, value) => {
        expect(carried(value)).toEqual(value);
    });

    it("bring back a new object each time", () => {
        const packed = packValue({ a: 1 });
        expect(unpackValue(packed)).not.toBe(unpackValue(packed));
    });
});
