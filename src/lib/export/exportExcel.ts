import ExcelJS from "exceljs";
import { quoteCategoryLabels } from "@/lib/domain/labels";
import type { Cabinet, HardwareItem, MaterialTakeoffItem, Panel, QuoteLine, QuoteResult } from "@/lib/domain/types";

export interface ExportWorkbookInput {
  quote: QuoteResult;
  cabinets: Cabinet[];
  panels: Panel[];
  hardware: HardwareItem[];
  materialTakeoff?: MaterialTakeoffItem[];
}

export interface ExportMaterialWorkbookInput {
  projectName?: string;
  cabinets: Cabinet[];
  panels: Panel[];
  hardware: HardwareItem[];
  materialTakeoff: MaterialTakeoffItem[];
}

export async function buildQuoteWorkbookBuffer(input: ExportWorkbookInput): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "CAD 图 to 报价单 v2";
  workbook.created = new Date();

  addProjectSummarySheet(workbook, input.quote);
  addCabinetSheet(workbook, input.cabinets);
  addPanelSheet(workbook, input.panels);
  addHardwareSheet(workbook, input.hardware);
  if (input.materialTakeoff && input.materialTakeoff.length > 0) {
    addMaterialTakeoffSheet(workbook, input.materialTakeoff);
  }
  addQuoteLineSheet(workbook, "板材明细", input.quote.lines.filter((line) => line.category === "board"));
  addQuoteLineSheet(workbook, "封边明细", input.quote.lines.filter((line) => line.category === "edge"));
  addQuoteLineSheet(workbook, "五金明细", input.quote.lines.filter((line) => line.category === "hardware"));
  addQuoteLineSheet(workbook, "费用汇总", input.quote.lines.filter((line) => line.category !== "board" && line.category !== "edge" && line.category !== "hardware"));
  addEvidenceSheet(workbook, input.quote.lines);

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer as unknown as Uint8Array);
}

export async function buildMaterialWorkbookBuffer(input: ExportMaterialWorkbookInput): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "CAD 图 to 报价单 v2";
  workbook.created = new Date();

  addMaterialSummarySheet(workbook, input);
  addCabinetSheet(workbook, input.cabinets);
  addPanelSheet(workbook, input.panels);
  addHardwareSheet(workbook, input.hardware);
  addMaterialTakeoffSheet(workbook, input.materialTakeoff);

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer as unknown as Uint8Array);
}

function addMaterialSummarySheet(workbook: ExcelJS.Workbook, input: ExportMaterialWorkbookInput): void {
  const sheet = workbook.addWorksheet("材料清单汇总");
  sheet.columns = [
    { header: "项目", key: "key", width: 20 },
    { header: "内容", key: "value", width: 40 }
  ];
  sheet.addRows([
    { key: "项目名称", value: input.projectName ?? "" },
    { key: "生成时间", value: new Date().toISOString() },
    { key: "柜体数量", value: input.cabinets.length },
    { key: "板件/材料项", value: input.materialTakeoff.filter((item) => item.kind === "panel").length },
    { key: "五金项", value: input.materialTakeoff.filter((item) => item.kind === "hardware").length },
    { key: "配件项", value: input.materialTakeoff.filter((item) => item.kind === "accessory").length },
    { key: "已识别尺寸项", value: input.materialTakeoff.filter((item) => item.lengthMm || item.widthMm || item.heightMm || item.thicknessMm).length },
    { key: "待确认材料项", value: input.materialTakeoff.filter((item) => item.materialStatus === "unconfirmed").length }
  ]);
  styleWorksheet(sheet);
}

function addMaterialTakeoffSheet(workbook: ExcelJS.Workbook, items: MaterialTakeoffItem[]): void {
  const sheet = workbook.addWorksheet("材料提取清单");
  sheet.columns = [
    { header: "类型", key: "kind", width: 12 },
    { header: "名称", key: "name", width: 20 },
    { header: "材料线索", key: "materialHint", width: 18 },
    { header: "材料编码", key: "materialCode", width: 22 },
    { header: "材料状态", key: "materialStatus", width: 14 },
    { header: "规格", key: "spec", width: 12 },
    { header: "长(mm)", key: "lengthMm", width: 12 },
    { header: "宽(mm)", key: "widthMm", width: 12 },
    { header: "高(mm)", key: "heightMm", width: 12 },
    { header: "厚度(mm)", key: "thicknessMm", width: 12 },
    { header: "所属柜体", key: "cabinetId", width: 14 },
    { header: "数量", key: "quantity", width: 10 },
    { header: "单位", key: "unit", width: 10 },
    { header: "来源图层", key: "sourceLayer", width: 18 },
    { header: "来源文本", key: "sourceText", width: 28 },
    { header: "尺寸来源", key: "dimensionSourceText", width: 28 },
    { header: "规格来源", key: "specSourceText", width: 28 },
    { header: "置信度", key: "confidence", width: 10 },
    { header: "备注", key: "note", width: 36 }
  ];
  sheet.addRows(items.map(formatMaterialTakeoffItem));
  styleWorksheet(sheet);
}

function addProjectSummarySheet(workbook: ExcelJS.Workbook, quote: QuoteResult): void {
  const sheet = workbook.addWorksheet("项目汇总");
  sheet.columns = [
    { header: "项目", key: "key", width: 20 },
    { header: "内容", key: "value", width: 40 }
  ];

  sheet.addRows([
    { key: "项目名称", value: quote.projectInfo.projectName },
    { key: "客户名称", value: quote.projectInfo.customerName ?? "" },
    { key: "报价日期", value: quote.projectInfo.quoteDate },
    { key: "地址", value: quote.projectInfo.address ?? "" },
    { key: "备注", value: quote.projectInfo.remark ?? "" },
    { key: "生成时间", value: quote.generatedAt },
    { key: "小计", value: quote.totals.subtotal },
    { key: "管理费", value: quote.totals.managementFee },
    { key: "税费", value: quote.totals.tax },
    { key: "总价", value: quote.totals.total }
  ]);

  sheet.addRow([]);
  sheet.addRow(["分类", "金额"]);
  for (const summary of quote.summaries) {
    sheet.addRow([summary.label, summary.amount]);
  }
  styleWorksheet(sheet);
}

function addCabinetSheet(workbook: ExcelJS.Workbook, cabinets: Cabinet[]): void {
  const sheet = workbook.addWorksheet("柜体清单");
  sheet.columns = [
    { header: "柜体编号", key: "cabinetId", width: 14 },
    { header: "名称", key: "name", width: 18 },
    { header: "空间", key: "room", width: 14 },
    { header: "宽(mm)", key: "width", width: 12 },
    { header: "高(mm)", key: "height", width: 12 },
    { header: "深(mm)", key: "depth", width: 12 },
    { header: "数量", key: "quantity", width: 10 },
    { header: "材料编码", key: "materialCode", width: 18 },
    { header: "备注", key: "note", width: 24 }
  ];
  sheet.addRows(cabinets);
  styleWorksheet(sheet);
}

function addPanelSheet(workbook: ExcelJS.Workbook, panels: Panel[]): void {
  const sheet = workbook.addWorksheet("板件清单");
  sheet.columns = [
    { header: "所属柜体", key: "cabinetId", width: 14 },
    { header: "板件编号", key: "panelId", width: 14 },
    { header: "名称", key: "name", width: 18 },
    { header: "长(mm)", key: "length", width: 12 },
    { header: "宽(mm)", key: "width", width: 12 },
    { header: "厚(mm)", key: "thickness", width: 12 },
    { header: "数量", key: "quantity", width: 10 },
    { header: "材料编码", key: "materialCode", width: 18 },
    { header: "封边", key: "edgeBanding", width: 18 },
    { header: "封边材料", key: "edgeMaterialCode", width: 18 }
  ];
  sheet.addRows(
    panels.map((panel) => ({
      ...panel,
      edgeBanding: panel.edgeBanding?.join(",") ?? ""
    }))
  );
  styleWorksheet(sheet);
}

function addHardwareSheet(workbook: ExcelJS.Workbook, hardware: HardwareItem[]): void {
  const sheet = workbook.addWorksheet("五金清单");
  sheet.columns = [
    { header: "所属柜体", key: "cabinetId", width: 14 },
    { header: "五金编码", key: "hardwareCode", width: 18 },
    { header: "名称", key: "name", width: 18 },
    { header: "数量", key: "quantity", width: 10 }
  ];
  sheet.addRows(hardware);
  styleWorksheet(sheet);
}

function addQuoteLineSheet(workbook: ExcelJS.Workbook, name: string, lines: QuoteLine[]): void {
  const sheet = workbook.addWorksheet(name);
  sheet.columns = quoteLineColumns();
  sheet.addRows(lines.map(formatQuoteLine));
  styleWorksheet(sheet);
}

function addEvidenceSheet(workbook: ExcelJS.Workbook, lines: QuoteLine[]): void {
  const sheet = workbook.addWorksheet("计算依据");
  sheet.columns = [
    { header: "分类", key: "category", width: 14 },
    { header: "项目", key: "itemName", width: 28 },
    { header: "公式", key: "formula", width: 50 },
    { header: "依据", key: "evidence", width: 60 }
  ];
  sheet.addRows(lines.map((line) => ({
    category: quoteCategoryLabels[line.category],
    itemName: line.itemName,
    formula: line.formula,
    evidence: line.evidence
  })));
  styleWorksheet(sheet);
}

function quoteLineColumns(): Partial<ExcelJS.Column>[] {
  return [
    { header: "分类", key: "category", width: 14 },
    { header: "来源", key: "sourceId", width: 16 },
    { header: "物料编码", key: "itemCode", width: 18 },
    { header: "项目", key: "itemName", width: 28 },
    { header: "数量", key: "quantity", width: 12 },
    { header: "单位", key: "unit", width: 10 },
    { header: "单价", key: "unitPrice", width: 12 },
    { header: "金额", key: "amount", width: 12 },
    { header: "公式", key: "formula", width: 42 },
    { header: "依据", key: "evidence", width: 50 }
  ];
}

function formatQuoteLine(line: QuoteLine) {
  return {
    ...line,
    category: quoteCategoryLabels[line.category]
  };
}

function formatMaterialTakeoffItem(item: MaterialTakeoffItem) {
  return {
    ...item,
    kind: materialKindLabel(item.kind),
    materialStatus: materialStatusLabel(item.materialStatus),
    spec: item.spec ?? (item.kind === "panel" ? "规格待确认" : ""),
    materialHint: item.materialHint ?? "",
    lengthMm: item.lengthMm ?? "",
    widthMm: item.widthMm ?? "",
    heightMm: item.heightMm ?? "",
    thicknessMm: item.thicknessMm ?? "",
    materialCode: item.materialCode ?? "",
    cabinetId: item.cabinetId ?? "",
    sourceLayer: item.sourceLayer ?? "",
    sourceText: item.sourceText ?? "",
    dimensionSourceText: item.dimensionSourceText ?? "",
    specSourceText: item.specSourceText ?? "",
    note: item.note ?? ""
  };
}

function materialKindLabel(kind: MaterialTakeoffItem["kind"]): string {
  const labels: Record<MaterialTakeoffItem["kind"], string> = {
    panel: "板件/材料",
    hardware: "五金",
    accessory: "配件",
    note: "备注"
  };
  return labels[kind];
}

function materialStatusLabel(status: MaterialTakeoffItem["materialStatus"]): string {
  const labels: Record<MaterialTakeoffItem["materialStatus"], string> = {
    matched: "已匹配",
    unconfirmed: "材料待确认",
    not_required: "无需材料"
  };
  return labels[status];
}

function styleWorksheet(sheet: ExcelJS.Worksheet): void {
  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFE9EEF5" }
  };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.eachRow((row) => {
    row.alignment = { vertical: "middle", wrapText: true };
  });
}
