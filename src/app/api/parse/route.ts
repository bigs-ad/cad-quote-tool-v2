import { NextResponse } from "next/server";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { convertDwgToDxf } from "@/lib/cad/convertDwg";
import { parseDxfContent } from "@/lib/cad/parseDxf";
import { parsePriceListCsv } from "@/lib/price-list/parsePriceList";
import { errorIssue, warningIssue } from "@/lib/domain/issues";
import type { AppIssue, CadParseResult, PriceListParseResult } from "@/lib/domain/types";

export const runtime = "nodejs";

const MAX_FILE_BYTES = 50 * 1024 * 1024;

export async function POST(request: Request) {
  const formData = await request.formData();
  const cadFile = formData.get("cadFile");
  const priceListFile = formData.get("priceListFile");
  const fileErrors: AppIssue[] = [];

  if (!(cadFile instanceof File)) {
    fileErrors.push(errorIssue("UPLOAD_MISSING_CAD", "请上传 DWG 或 DXF 图纸文件。", "upload", "cadFile"));
  } else {
    validateFile(cadFile, [".dxf", ".dwg"], "CAD_FORMAT_NOT_SUPPORTED", "当前支持 DWG 和 DXF 图纸文件。").forEach((issue) => fileErrors.push(issue));
  }

  if (priceListFile instanceof File) {
    validateFile(priceListFile, [".csv"], "PRICE_LIST_FORMAT_NOT_SUPPORTED", "当前 MVP 只支持 CSV 价目表。").forEach((issue) => fileErrors.push(issue));
  }

  if (fileErrors.length > 0) {
    return NextResponse.json({ errors: fileErrors }, { status: 400 });
  }

  const cadResult = await parseCadFile(cadFile as File);
  if (!cadResult.ok) {
    return NextResponse.json({ errors: [cadResult.issue], warnings: cadResult.warnings ?? [] }, { status: 400 });
  }

  const cad = cadResult.cad;
  const priceList = priceListFile instanceof File
    ? parsePriceListCsv(await priceListFile.text())
    : emptyPriceList();

  return NextResponse.json({
    cad,
    priceList,
    errors: [...cad.errors, ...priceList.errors],
    warnings: [...cad.warnings, ...priceList.warnings]
  });
}

async function parseCadFile(file: File): Promise<
  | { ok: true; cad: CadParseResult }
  | { ok: false; issue: AppIssue; warnings?: AppIssue[] }
> {
  const extension = extname(file.name).toLowerCase();

  if (extension === ".dxf") {
    return {
      ok: true,
      cad: parseDxfContent(await file.text(), {
        sourceFormat: "dxf",
        sourceFileName: file.name
      })
    };
  }

  const tempDir = await mkdtemp(join(tmpdir(), "cad-quote-"));
  const inputPath = join(tempDir, "input.dwg");
  const outputPath = join(tempDir, "output.dxf");

  try {
    await writeFile(inputPath, Buffer.from(await file.arrayBuffer()));
    const conversion = await convertDwgToDxf(inputPath, outputPath);
    if (!conversion.ok) {
      return { ok: false, issue: conversion.issue };
    }

    const dxfContent = await readFile(conversion.outputPath, "utf8");
    const cad = parseDxfContent(dxfContent, {
      sourceFormat: "dwg",
      sourceFileName: file.name,
      convertedFrom: "dwg"
    });
    cad.warnings.unshift(
      warningIssue(
        "DWG_CONVERTED_TO_DXF",
        "DWG 已通过服务器转换器转为 DXF 后解析；转换结果仍需结合图纸规范人工复核。",
        "cad"
      )
    );
    return { ok: true, cad };
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

function emptyPriceList(): PriceListParseResult {
  return {
    items: [],
    errors: [],
    warnings: [
      warningIssue(
        "PRICE_LIST_NOT_PROVIDED",
        "未上传价目表，仅输出柜体、板件、五金和材料明细；不会生成金额报价。",
        "upload",
        "priceListFile"
      )
    ]
  };
}

function validateFile(file: File, extensions: string[], code: string, message: string): AppIssue[] {
  const issues: AppIssue[] = [];
  if (!extensions.some((extension) => file.name.toLowerCase().endsWith(extension))) {
    issues.push(errorIssue(code, message, "upload", file.name));
  }
  if (file.size > MAX_FILE_BYTES) {
    issues.push(errorIssue("UPLOAD_FILE_TOO_LARGE", `文件超过 50MB：${file.name}`, "upload", file.name));
  }
  return issues;
}
