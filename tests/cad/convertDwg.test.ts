import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { convertDwgToDxf, getDwgConverterPath } from "@/lib/cad/convertDwg";

const sampleDwgPath = "/Users/jiangminjie/Documents/巨奥/CAD图/杭州锦尚C区28幢莎莎老师.dwg";
const canRunConversion = Boolean(getDwgConverterPath()) && existsSync(sampleDwgPath);
const runIfConverterExists = canRunConversion ? it : it.skip;

describe("convertDwgToDxf", () => {
  runIfConverterExists("使用本机转换器将 DWG 转为 DXF", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "cad-quote-dwg-test-"));
    const outputPath = join(tempDir, "converted.dxf");

    try {
      const result = await convertDwgToDxf(sampleDwgPath, outputPath);

      expect(result.ok).toBe(true);
      expect(existsSync(outputPath)).toBe(true);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }, 140_000);
});
