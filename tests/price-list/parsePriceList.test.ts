import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parsePriceListCsv } from "@/lib/price-list/parsePriceList";

describe("parsePriceListCsv", () => {
  it("解析样例 CSV 价目表", () => {
    const content = readFileSync(join(process.cwd(), "samples/sample-price-list.csv"), "utf8");
    const result = parsePriceListCsv(content);

    expect(result.errors).toEqual([]);
    expect(result.items).toHaveLength(4);
    expect(result.items[0]).toMatchObject({
      itemCode: "BOARD-18-WHITE",
      category: "board",
      unit: "m2",
      unitPrice: 120
    });
  });

  it("缺少必要字段时报错", () => {
    const content = readFileSync(join(process.cwd(), "samples/invalid-price-list-missing-column.csv"), "utf8");
    const result = parsePriceListCsv(content);

    expect(result.errors.some((issue) => issue.code === "PRICE_LIST_MISSING_COLUMN")).toBe(true);
    expect(result.items).toHaveLength(0);
  });
});

