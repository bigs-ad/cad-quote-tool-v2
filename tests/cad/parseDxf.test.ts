import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDxfContent } from "@/lib/cad/parseDxf";

describe("parseDxfContent", () => {
  it("解析样例 DXF 中的柜体、板件和五金", () => {
    const content = readFileSync(join(process.cwd(), "samples/sample-cabinet.dxf"), "utf8");
    const result = parseDxfContent(content);

    expect(result.errors).toEqual([]);
    expect(result.cabinets).toHaveLength(1);
    expect(result.panels).toHaveLength(2);
    expect(result.hardware).toHaveLength(1);
    expect(result.materialTakeoff).toHaveLength(3);
    expect(result.cabinets[0]).toMatchObject({
      cabinetId: "C001",
      width: 1800,
      height: 2400,
      depth: 600
    });
    expect(result.panels[0]).toMatchObject({
      cabinetId: "C001",
      panelId: "P001",
      materialCode: "BOARD-18-WHITE",
      edgeBanding: ["L1", "L2", "W1", "W2"]
    });
    expect(result.materialTakeoff[0]).toMatchObject({
      materialStatus: "matched",
      spec: "18mm",
      lengthMm: 2400,
      widthMm: 600,
      thicknessMm: 18
    });
  });

  it("无结构化数据时返回明确错误", () => {
    const result = parseDxfContent("0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n");

    expect(result.errors.some((issue) => issue.code === "DXF_NO_STRUCTURED_DATA")).toBe(true);
  });

  it("实际图纸启发式解析可从明确文字中提取材料长宽高和规格厚度", () => {
    const content = [
      "0", "SECTION",
      "2", "ENTITIES",
      "0", "MTEXT",
      "8", "文字",
      "10", "100",
      "20", "100",
      "1", "测试柜",
      "0", "MTEXT",
      "8", "文字",
      "10", "140",
      "20", "100",
      "1", "活动层板800x600x18mm",
      "0", "MTEXT",
      "8", "文字",
      "10", "140",
      "20", "80",
      "1", "玻璃挡板长800宽20高600",
      "0", "ENDSEC",
      "0", "EOF"
    ].join("\n");

    const result = parseDxfContent(content);

    expect(result.errors).toEqual([]);
    expect(result.materialTakeoff.some((item) => item.name === "活动层板" && item.lengthMm === 800 && item.widthMm === 600 && item.thicknessMm === 18)).toBe(true);
    expect(result.materialTakeoff.find((item) => item.name === "活动层板")).toMatchObject({
      spec: "18mm",
      materialStatus: "unconfirmed"
    });
    expect(result.materialTakeoff.find((item) => item.name === "玻璃挡板")).toMatchObject({
      lengthMm: 800,
      widthMm: 20,
      heightMm: 600
    });
  });

  it("实际图纸启发式解析可从邻近 DIMENSION 标注提取候选长宽厚并过滤非常见板厚", () => {
    const content = [
      "0", "SECTION",
      "2", "ENTITIES",
      "0", "MTEXT",
      "8", "文字",
      "10", "500",
      "20", "100",
      "1", "活动层板",
      "0", "DIMENSION",
      "8", "YQ_DIM",
      "10", "500",
      "20", "150",
      "13", "100",
      "23", "140",
      "14", "900",
      "24", "140",
      "42", "-1",
      "0", "DIMENSION",
      "8", "YQ_DIM",
      "10", "930",
      "20", "400",
      "13", "900",
      "23", "100",
      "14", "900",
      "24", "700",
      "42", "-1",
      "0", "DIMENSION",
      "8", "YQ_DIM",
      "10", "500",
      "20", "115",
      "13", "475",
      "23", "115",
      "14", "525",
      "24", "115",
      "42", "-1",
      "0", "DIMENSION",
      "8", "YQ_DIM",
      "10", "110",
      "20", "80",
      "13", "100",
      "23", "80",
      "14", "118",
      "24", "80",
      "42", "-1",
      "0", "ENDSEC",
      "0", "EOF"
    ].join("\n");

    const result = parseDxfContent(content);
    const panel = result.materialTakeoff.find((item) => item.name === "活动层板");

    expect(result.errors).toEqual([]);
    expect(panel).toMatchObject({
      lengthMm: 800,
      widthMm: 600,
      thicknessMm: 18,
      spec: "18mm"
    });
    expect(panel?.dimensionSourceText).toContain("尺寸标注候选");
  });
});
