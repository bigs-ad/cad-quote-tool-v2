import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDxfContent } from "@/lib/cad/parseDxf";
import { parsePriceListCsv } from "@/lib/price-list/parsePriceList";
import { calculateQuote } from "@/lib/pricing/calculateQuote";
import { loadPricingRules } from "@/lib/pricing/loadPricingRules";

describe("calculateQuote", () => {
  it("根据样例 CAD 和价目表生成可追溯报价", () => {
    const cad = parseDxfContent(readFileSync(join(process.cwd(), "samples/sample-cabinet.dxf"), "utf8"));
    const priceList = parsePriceListCsv(readFileSync(join(process.cwd(), "samples/sample-price-list.csv"), "utf8"));
    const quote = calculateQuote({
      projectInfo: {
        projectName: "测试项目",
        quoteDate: "2026-06-13"
      },
      cabinets: cad.cabinets,
      panels: cad.panels,
      hardware: cad.hardware,
      priceListItems: priceList.items,
      rules: loadPricingRules()
    });

    expect(quote.errors).toEqual([]);
    expect(quote.lines.some((line) => line.category === "board")).toBe(true);
    expect(quote.lines.some((line) => line.category === "edge")).toBe(true);
    expect(quote.lines.some((line) => line.category === "hardware")).toBe(true);
    expect(quote.lines.some((line) => line.category === "processing")).toBe(true);
    expect(quote.lines.some((line) => line.category === "installation")).toBe(true);
    expect(quote.lines.some((line) => line.category === "waste")).toBe(true);
    expect(quote.lines.every((line) => line.formula && line.evidence)).toBe(true);
    expect(quote.totals.total).toBe(931.31);
  });

  it("材料编码无法匹配时报错", () => {
    const cad = parseDxfContent(readFileSync(join(process.cwd(), "samples/sample-cabinet.dxf"), "utf8"));
    const priceList = parsePriceListCsv(readFileSync(join(process.cwd(), "samples/sample-price-list.csv"), "utf8"));
    const quote = calculateQuote({
      projectInfo: {
        projectName: "测试项目",
        quoteDate: "2026-06-13"
      },
      cabinets: cad.cabinets,
      panels: cad.panels.map((panel, index) => index === 0 ? { ...panel, materialCode: "MISSING" } : panel),
      hardware: cad.hardware,
      priceListItems: priceList.items,
      rules: loadPricingRules()
    });

    expect(quote.errors.some((issue) => issue.code === "QUOTE_MISSING_BOARD_PRICE")).toBe(true);
  });

  it("板件尺寸不完整时报错且不生成 0 元板材报价", () => {
    const priceList = parsePriceListCsv(readFileSync(join(process.cwd(), "samples/sample-price-list.csv"), "utf8"));
    const quote = calculateQuote({
      projectInfo: {
        projectName: "测试项目",
        quoteDate: "2026-06-13"
      },
      cabinets: [
        {
          cabinetId: "CAB-001",
          name: "测试柜",
          width: 0,
          height: 0,
          depth: 0,
          quantity: 1
        }
      ],
      panels: [
        {
          cabinetId: "CAB-001",
          panelId: "P-001",
          name: "活动层板",
          length: 0,
          width: 0,
          thickness: 0,
          quantity: 1,
          materialCode: "BOARD-18-WHITE"
        }
      ],
      hardware: [],
      priceListItems: priceList.items,
      rules: loadPricingRules()
    });

    expect(quote.errors.some((issue) => issue.code === "QUOTE_PANEL_DIMENSION_INCOMPLETE")).toBe(true);
    expect(quote.lines.some((line) => line.category === "board")).toBe(false);
  });
});
