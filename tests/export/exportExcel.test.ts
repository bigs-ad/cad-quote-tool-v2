import ExcelJS from "exceljs";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDxfContent } from "@/lib/cad/parseDxf";
import { buildMaterialWorkbookBuffer, buildQuoteWorkbookBuffer } from "@/lib/export/exportExcel";
import { parsePriceListCsv } from "@/lib/price-list/parsePriceList";
import { calculateQuote } from "@/lib/pricing/calculateQuote";
import { loadPricingRules } from "@/lib/pricing/loadPricingRules";

describe("buildQuoteWorkbookBuffer", () => {
  it("导出包含必要工作表的 Excel", async () => {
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

    const buffer = await buildQuoteWorkbookBuffer({
      quote,
      cabinets: cad.cabinets,
      panels: cad.panels,
      hardware: cad.hardware,
      materialTakeoff: cad.materialTakeoff
    });
    const workbook = new ExcelJS.Workbook();
    const tempDir = mkdtempSync(join(tmpdir(), "cad-quote-"));
    const outputPath = join(tempDir, "quote.xlsx");
    writeFileSync(outputPath, buffer);
    await workbook.xlsx.readFile(outputPath);
    rmSync(tempDir, { recursive: true, force: true });

    expect(workbook.getWorksheet("项目汇总")).toBeDefined();
    expect(workbook.getWorksheet("柜体清单")).toBeDefined();
    expect(workbook.getWorksheet("板件清单")).toBeDefined();
    expect(workbook.getWorksheet("材料提取清单")).toBeDefined();
    expect(workbook.getWorksheet("板材明细")).toBeDefined();
    expect(workbook.getWorksheet("封边明细")).toBeDefined();
    expect(workbook.getWorksheet("五金清单")).toBeDefined();
    expect(workbook.getWorksheet("五金明细")).toBeDefined();
    expect(workbook.getWorksheet("费用汇总")).toBeDefined();
    expect(workbook.getWorksheet("计算依据")).toBeDefined();
  });

  it("未生成报价时也可以导出材料清单 Excel", async () => {
    const cad = parseDxfContent(readFileSync(join(process.cwd(), "samples/sample-cabinet.dxf"), "utf8"));
    const buffer = await buildMaterialWorkbookBuffer({
      projectName: "材料清单测试",
      cabinets: cad.cabinets,
      panels: cad.panels,
      hardware: cad.hardware,
      materialTakeoff: cad.materialTakeoff
    });
    const workbook = new ExcelJS.Workbook();
    const tempDir = mkdtempSync(join(tmpdir(), "cad-materials-"));
    const outputPath = join(tempDir, "materials.xlsx");
    writeFileSync(outputPath, buffer);
    await workbook.xlsx.readFile(outputPath);
    rmSync(tempDir, { recursive: true, force: true });

    expect(workbook.getWorksheet("材料清单汇总")).toBeDefined();
    const materialSheet = workbook.getWorksheet("材料提取清单");
    expect(materialSheet).toBeDefined();
    expect(materialSheet?.getRow(1).values).toContain("长(mm)");
    expect(materialSheet?.getRow(1).values).toContain("宽(mm)");
    expect(materialSheet?.getRow(1).values).toContain("高(mm)");
  });
});
