import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isLanguage, translator } from "@/lib/i18n";

const source = readFileSync("src/lib/i18n.ts", "utf8");
const names = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

describe("languages", () => {
  it("translates, fills in values, and leaves unknown texts alone", () => {
    const { t, any, locale } = translator("hi");
    expect(t("Table {table}", { table: "4" })).toBe("टेबल 4");
    expect(any("Something new")).toBe("Something new");
    expect(any("constructor")).toBe("constructor");
    expect(locale).toBe("hi-IN");
    expect(translator("en").t("Table {table}", { table: "{x}" })).toBe("Table {x}");
    expect([isLanguage("hi"), isLanguage("toString"), isLanguage(undefined)]).toEqual([true, false, false]);
  });

  it("uses the same values in every translation", () => {
    const pairs = [...source.matchAll(/^ {2}(?:"([^"]+)"|(\w+)):\s*"([^"]+)",$/gm)].map((m) => [m[1] ?? m[2], m[3]]);
    expect(pairs.length).toBeGreaterThan(100);
    for (const [english, hindi] of pairs) {
      expect(names(hindi), english).toEqual(names(english));
      expect(/[\u0900-\u097F]/.test(hindi) || /^PDF|^\{/.test(hindi), english).toBe(true);
    }
  });

  it("has no text on the guest pages that was forgotten", () => {
    const folder = "src/app/[tenantSlug]/(customer)";
    const files = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx"));
    for (const file of files) {
      const text = readFileSync(join(folder, file), "utf8").replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "");
      expect(text.match(/\s(?:title|label|description|placeholder|submit|confirm)="[A-Z][^"]*"/g), file).toBeNull();
      expect(text.match(/>\s*[A-Z][a-z]+ [a-z][^<>{}=;()]*</g), file).toBeNull();
    }
  });
});
