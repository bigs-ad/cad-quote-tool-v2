import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDxfContent } from "@/lib/cad/parseDxf";

const actualDxfPaths = [
  {
    fileName: "云之湾20260610-地下室柜(1).dwg",
    path: join(process.cwd(), "work/dwg-analysis/converted/云之湾20260610-地下室柜(1).dxf")
  },
  {
    fileName: "杭州锦尚C区28幢莎莎老师.dwg",
    path: join(process.cwd(), "work/dwg-analysis/converted/杭州锦尚C区28幢莎莎老师.dxf")
  }
];
const runIfActualDxfExists = actualDxfPaths.every((item) => existsSync(item.path)) ? it : it.skip;

describe("parseDxfContent actual drawing heuristic", () => {
  runIfActualDxfExists("从真实 DWG 转换后的 DXF 中提取柜体、板件、五金、材料明细和尺寸候选", () => {
    const results = actualDxfPaths.map((item) => ({
      fileName: item.fileName,
      result: parseDxfContent(readFileSync(item.path, "utf8"), {
        sourceFormat: "dwg",
        sourceFileName: item.fileName,
        convertedFrom: "dwg"
      })
    }));
    const yunZhiWan = results.find((item) => item.fileName.includes("云之湾"))?.result;

    for (const { result } of results) {
      expect(result.errors).toEqual([]);
      expect(result.warnings.some((issue) => issue.code === "DXF_ACTUAL_DRAWING_HEURISTIC")).toBe(true);
      expect(result.materialTakeoff.some((item) => item.lengthMm || item.widthMm || item.thicknessMm)).toBe(true);
      expect(result.materialTakeoff.some((item) => item.dimensionSourceText?.includes("尺寸标注候选"))).toBe(true);
      expect(result.materialTakeoff.every((item) => item.materialStatus)).toBe(true);
    }

    expect(yunZhiWan?.cabinets.some((cabinet) => cabinet.name.includes("地下室储物柜") || cabinet.name.includes("鞋柜"))).toBe(true);
    expect(yunZhiWan?.materialTakeoff.some((item) => item.kind === "panel" && item.name === "岩板背板")).toBe(true);
    expect(yunZhiWan?.materialTakeoff.some((item) => item.name === "LED灯带")).toBe(true);
    expect(yunZhiWan?.materialTakeoff.some((item) => item.materialHint === "岩板")).toBe(true);
    expect(yunZhiWan?.hardware.some((item) => item.name === "LED灯带" || item.name === "轨道插座")).toBe(true);
  });
});
