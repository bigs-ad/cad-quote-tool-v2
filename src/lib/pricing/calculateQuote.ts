import { quoteCategoryLabels } from "@/lib/domain/labels";
import { errorIssue, warningIssue } from "@/lib/domain/issues";
import type {
  AppIssue,
  Panel,
  PriceListItem,
  QuoteCategory,
  QuoteCategorySummary,
  QuoteInput,
  QuoteLine,
  QuoteResult
} from "@/lib/domain/types";

export function calculateQuote(input: QuoteInput): QuoteResult {
  const errors: AppIssue[] = [];
  const warnings: AppIssue[] = [];
  const lines: QuoteLine[] = [];
  const priceMap = new Map(input.priceListItems.map((item) => [item.itemCode, item]));
  const lineDecimals = input.rules.rounding.lineAmountDecimals;

  input.panels.forEach((panel) => {
    if (panel.length <= 0 || panel.width <= 0 || panel.thickness <= 0 || panel.quantity <= 0) {
      errors.push(
        errorIssue(
          "QUOTE_PANEL_DIMENSION_INCOMPLETE",
          `板件 ${panel.panelId} 缺少可报价尺寸或数量，请补全长、宽、厚和数量后再生成报价。`,
          "pricing",
          panel.panelId
        )
      );
      return;
    }

    if (!panel.materialCode) {
      errors.push(
        errorIssue(
          "QUOTE_PANEL_MATERIAL_INCOMPLETE",
          `板件 ${panel.panelId} 缺少材料编码，请补全后再生成报价。`,
          "pricing",
          panel.panelId
        )
      );
      return;
    }

    const priceItem = priceMap.get(panel.materialCode);
    if (!priceItem || priceItem.category !== "board") {
      errors.push(errorIssue("QUOTE_MISSING_BOARD_PRICE", `板件 ${panel.panelId} 找不到板材价格：${panel.materialCode}`, "pricing"));
      return;
    }

    const area = panel.length * panel.width / 1_000_000 * panel.quantity;
    const boardAmount = round(area * priceItem.unitPrice, lineDecimals);
    const wasteAmount = round(boardAmount * input.rules.board.wasteRate, lineDecimals);

    lines.push({
      id: `board-${panel.panelId}`,
      category: "board",
      sourceId: panel.panelId,
      itemCode: priceItem.itemCode,
      itemName: `${panel.name} / ${priceItem.itemName}`,
      quantity: round(area, 4),
      unit: "m2",
      unitPrice: priceItem.unitPrice,
      amount: boardAmount,
      formula: `${panel.length} * ${panel.width} / 1000000 * ${panel.quantity} * ${priceItem.unitPrice}`,
      evidence: `板件 ${panel.panelId}，材料 ${priceItem.itemCode}，面积 ${round(area, 4)} m2`
    });

    if (wasteAmount > 0) {
      lines.push({
        id: `waste-${panel.panelId}`,
        category: "waste",
        sourceId: panel.panelId,
        itemCode: priceItem.itemCode,
        itemName: `${panel.name} 板材损耗`,
        quantity: boardAmount,
        unit: "amount",
        unitPrice: input.rules.board.wasteRate,
        amount: wasteAmount,
        formula: `${boardAmount} * ${input.rules.board.wasteRate}`,
        evidence: `板件 ${panel.panelId}，损耗率 ${formatPercent(input.rules.board.wasteRate)}`
      });
    }
  });

  input.panels.forEach((panel) => {
    if (!panel.edgeBanding || panel.edgeBanding.length === 0) return;
    if (panel.length <= 0 || panel.width <= 0 || panel.quantity <= 0) return;
    const edgeMaterialCode = panel.edgeMaterialCode || input.rules.edgeBanding.defaultEdgeMaterialCode;
    if (!panel.edgeMaterialCode) {
      warnings.push(
        warningIssue(
          "QUOTE_DEFAULT_EDGE_MATERIAL",
          `板件 ${panel.panelId} 未指定封边材料，使用默认封边材料 ${edgeMaterialCode}。`,
          "pricing"
        )
      );
    }

    const priceItem = priceMap.get(edgeMaterialCode);
    if (!priceItem || priceItem.category !== "edge") {
      errors.push(errorIssue("QUOTE_MISSING_EDGE_PRICE", `板件 ${panel.panelId} 找不到封边价格：${edgeMaterialCode}`, "pricing"));
      return;
    }

    const edgeLengthM = calculateEdgeLengthM(panel);
    const amount = round(edgeLengthM * priceItem.unitPrice, lineDecimals);
    lines.push({
      id: `edge-${panel.panelId}`,
      category: "edge",
      sourceId: panel.panelId,
      itemCode: priceItem.itemCode,
      itemName: `${panel.name} / ${priceItem.itemName}`,
      quantity: round(edgeLengthM, 4),
      unit: "m",
      unitPrice: priceItem.unitPrice,
      amount,
      formula: `${edgeLengthFormula(panel)} / 1000 * ${panel.quantity} * ${priceItem.unitPrice}`,
      evidence: `板件 ${panel.panelId}，封边 ${panel.edgeBanding.join(",")}`
    });
  });

  input.hardware.forEach((hardwareItem, index) => {
    if (hardwareItem.quantity <= 0) {
      errors.push(
        errorIssue(
          "QUOTE_HARDWARE_QUANTITY_INCOMPLETE",
          `五金 ${hardwareItem.hardwareCode} 缺少有效数量，请补全后再生成报价。`,
          "pricing",
          hardwareItem.hardwareCode
        )
      );
      return;
    }

    const priceItem = priceMap.get(hardwareItem.hardwareCode);
    if (!priceItem || priceItem.category !== "hardware") {
      errors.push(errorIssue("QUOTE_MISSING_HARDWARE_PRICE", `五金找不到价格：${hardwareItem.hardwareCode}`, "pricing"));
      return;
    }

    const amount = round(hardwareItem.quantity * priceItem.unitPrice, lineDecimals);
    lines.push({
      id: `hardware-${hardwareItem.hardwareCode}-${index + 1}`,
      category: "hardware",
      sourceId: hardwareItem.hardwareCode,
      itemCode: priceItem.itemCode,
      itemName: `${hardwareItem.name} / ${priceItem.itemName}`,
      quantity: hardwareItem.quantity,
      unit: priceItem.unit,
      unitPrice: priceItem.unitPrice,
      amount,
      formula: `${hardwareItem.quantity} * ${priceItem.unitPrice}`,
      evidence: `柜体 ${hardwareItem.cabinetId}，五金 ${hardwareItem.hardwareCode}`
    });
  });

  const panelCount = input.panels.reduce((sum, panel) => sum + panel.quantity, 0);
  if (panelCount > 0) {
    const processingAmount = round(panelCount * input.rules.processing.perPanelAmount, lineDecimals);
    lines.push({
      id: "processing-per-panel",
      category: "processing",
      itemName: "板件基础加工费",
      quantity: panelCount,
      unit: "pcs",
      unitPrice: input.rules.processing.perPanelAmount,
      amount: processingAmount,
      formula: `${panelCount} * ${input.rules.processing.perPanelAmount}`,
      evidence: `板件数量合计 ${panelCount}`
    });
  }

  const materialAndProcessing = sumLines(lines, ["board", "edge", "hardware", "processing", "waste"]);
  if (materialAndProcessing > 0 && input.rules.installation.rate > 0) {
    const installationAmount = round(materialAndProcessing * input.rules.installation.rate, lineDecimals);
    lines.push({
      id: "installation-percentage",
      category: "installation",
      itemName: "安装费",
      quantity: materialAndProcessing,
      unit: "amount",
      unitPrice: input.rules.installation.rate,
      amount: installationAmount,
      formula: `${materialAndProcessing} * ${input.rules.installation.rate}`,
      evidence: `按材料、损耗、五金和加工费小计 ${materialAndProcessing} 的 ${formatPercent(input.rules.installation.rate)} 计算`
    });
  }

  const subtotalBeforeFees = sumLines(lines, ["board", "edge", "hardware", "processing", "waste", "installation"]);

  let managementFee = 0;
  if (input.rules.managementFee.enabled && input.rules.managementFee.rate > 0) {
    managementFee = round(subtotalBeforeFees * input.rules.managementFee.rate, lineDecimals);
    lines.push({
      id: "management-fee",
      category: "management",
      itemName: "管理费",
      quantity: subtotalBeforeFees,
      unit: "amount",
      unitPrice: input.rules.managementFee.rate,
      amount: managementFee,
      formula: `${subtotalBeforeFees} * ${input.rules.managementFee.rate}`,
      evidence: `按小计 ${subtotalBeforeFees} 的 ${formatPercent(input.rules.managementFee.rate)} 计算`
    });
  }

  let tax = 0;
  const taxableSubtotal = subtotalBeforeFees + managementFee;
  if (input.rules.tax.enabled && input.rules.tax.rate > 0) {
    tax = round(taxableSubtotal * input.rules.tax.rate, lineDecimals);
    lines.push({
      id: "tax",
      category: "tax",
      itemName: "税费",
      quantity: taxableSubtotal,
      unit: "amount",
      unitPrice: input.rules.tax.rate,
      amount: tax,
      formula: `${taxableSubtotal} * ${input.rules.tax.rate}`,
      evidence: `按计税小计 ${taxableSubtotal} 的 ${formatPercent(input.rules.tax.rate)} 计算`
    });
  }

  const summaries = buildSummaries(lines, input.rules.rounding.totalAmountDecimals);
  const subtotal = round(subtotalBeforeFees, input.rules.rounding.totalAmountDecimals);
  const total = round(subtotalBeforeFees + managementFee + tax, input.rules.rounding.totalAmountDecimals);

  return {
    projectInfo: input.projectInfo,
    lines,
    summaries,
    totals: {
      subtotal,
      managementFee,
      tax,
      total
    },
    generatedAt: new Date().toISOString(),
    warnings,
    errors
  };
}

function calculateEdgeLengthM(panel: Panel): number {
  let edgeLengthMm = 0;
  const edges = new Set(panel.edgeBanding ?? []);
  if (edges.has("L1")) edgeLengthMm += panel.length;
  if (edges.has("L2")) edgeLengthMm += panel.length;
  if (edges.has("W1")) edgeLengthMm += panel.width;
  if (edges.has("W2")) edgeLengthMm += panel.width;
  return edgeLengthMm / 1000 * panel.quantity;
}

function edgeLengthFormula(panel: Panel): string {
  const parts = [];
  const edges = new Set(panel.edgeBanding ?? []);
  if (edges.has("L1")) parts.push(String(panel.length));
  if (edges.has("L2")) parts.push(String(panel.length));
  if (edges.has("W1")) parts.push(String(panel.width));
  if (edges.has("W2")) parts.push(String(panel.width));
  return parts.length > 0 ? `(${parts.join(" + ")})` : "0";
}

function sumLines(lines: QuoteLine[], categories: QuoteCategory[]): number {
  const categorySet = new Set(categories);
  return round(
    lines.filter((line) => categorySet.has(line.category)).reduce((sum, line) => sum + line.amount, 0),
    2
  );
}

function buildSummaries(lines: QuoteLine[], decimals: number): QuoteCategorySummary[] {
  const order: QuoteCategory[] = ["board", "waste", "edge", "hardware", "processing", "installation", "management", "tax"];
  return order
    .map((category) => ({
      category,
      label: quoteCategoryLabels[category],
      amount: round(
        lines.filter((line) => line.category === category).reduce((sum, line) => sum + line.amount, 0),
        decimals
      )
    }))
    .filter((summary) => summary.amount > 0 || summary.category === "management" || summary.category === "tax");
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function formatPercent(rate: number): string {
  return `${round(rate * 100, 2)}%`;
}
