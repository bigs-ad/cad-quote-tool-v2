import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { dirname } from "node:path";
import { promisify } from "node:util";
import { errorIssue } from "@/lib/domain/issues";
import type { AppIssue } from "@/lib/domain/types";

const execFileAsync = promisify(execFile);

export type DwgConversionResult =
  | { ok: true; outputPath: string; log: string }
  | { ok: false; issue: AppIssue; log?: string };

export function getDwgConverterPath(): string | undefined {
  const configuredPath = process.env.DWG_CONVERTER_PATH?.trim();
  if (configuredPath) return configuredPath;

  const qcadPath = `${process.cwd()}/work/tools/qcad-mount/QCAD.app/Contents/Resources/dwg2dwg`;
  return existsSync(qcadPath) ? qcadPath : undefined;
}

export async function convertDwgToDxf(inputPath: string, outputPath: string): Promise<DwgConversionResult> {
  const converterPath = getDwgConverterPath();
  if (!converterPath || !existsSync(converterPath)) {
    return {
      ok: false,
      issue: errorIssue(
        "DWG_CONVERTER_NOT_CONFIGURED",
        "服务器未配置可用 DWG 转 DXF 转换器。请配置 DWG_CONVERTER_PATH，或挂载/安装 QCAD 命令行转换工具。",
        "cad",
        "DWG_CONVERTER_PATH"
      )
    };
  }

  try {
    const { stdout, stderr } = await execFileAsync(
      converterPath,
      ["-f", "-r", "R27", "-o", outputPath, inputPath],
      {
        cwd: dirname(inputPath),
        timeout: 120_000,
        maxBuffer: 10 * 1024 * 1024
      }
    );
    const outputStat = await stat(outputPath).catch(() => undefined);
    if (!outputStat || outputStat.size === 0) {
      return {
        ok: false,
        issue: errorIssue("DWG_CONVERSION_OUTPUT_MISSING", "DWG 转换命令执行完成，但没有生成有效 DXF 文件。", "cad"),
        log: `${stdout}\n${stderr}`.trim()
      };
    }

    return {
      ok: true,
      outputPath,
      log: `${stdout}\n${stderr}`.trim()
    };
  } catch (error) {
    const log = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      issue: errorIssue("DWG_CONVERSION_FAILED", `DWG 转 DXF 失败：${log}`, "cad"),
      log
    };
  }
}
