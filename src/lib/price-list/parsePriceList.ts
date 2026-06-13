import Papa from "papaparse";
import { errorIssue, warningIssue } from "@/lib/domain/issues";
import type {
  AppIssue,
  PriceCategory,
  PriceListItem,
  PriceListParseResult,
  PriceUnit,
  PricingMethod
} from "@/lib/domain/types";

const REQUIRED_FIELDS = [
  "itemCode",
  "itemName",
  "category",
  "spec",
  "unit",
  "unitPrice",
  "pricingMethod"
];

const CATEGORIES = new Set<PriceCategory>([
  "board",
  "edge",
  "hardware",
  "processing",
  "installation",
  "service"
]);

const UNITS = new Set<PriceUnit>(["m2", "m", "pcs", "set", "item", "%"]);
const PRICING_METHODS = new Set<PricingMethod>(["area", "length", "quantity", "fixed", "percentage"]);

export function parsePriceListCsv(content: string): PriceListParseResult {
  const parsed = Papa.parse<Record<string, string>>(content, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (header) => header.trim(),
    transform: (value) => value.trim()
  });

  const errors = parsed.errors.map((issue) =>
    errorIssue("PRICE_LIST_CSV_PARSE_ERROR", `CSV 解析失败：${issue.message}`, "price-list")
  );
  const warnings: AppIssue[] = [];
  const fields = parsed.meta.fields ?? [];

  for (const field of REQUIRED_FIELDS) {
    if (!fields.includes(field)) {
      errors.push(errorIssue("PRICE_LIST_MISSING_COLUMN", `价目表缺少必要字段：${field}`, "price-list", field));
    }
  }

  if (errors.length > 0) {
    return {
      items: [],
      warnings,
      errors
    };
  }

  const seenCodes = new Set<string>();
  const items: PriceListItem[] = [];

  parsed.data.forEach((row, index) => {
    const rowNumber = index + 2;
    const rowErrors = validateRow(row, rowNumber, seenCodes);
    errors.push(...rowErrors);
    if (rowErrors.length > 0) return;

    const enabled = parseEnabled(row.enabled);
    if (!enabled) {
      warnings.push(
        warningIssue("PRICE_LIST_DISABLED_ITEM", `价目表第 ${rowNumber} 行已禁用：${row.itemCode}`, "price-list")
      );
      return;
    }

    const unitPrice = Number(row.unitPrice);
    items.push({
      itemCode: row.itemCode,
      itemName: row.itemName,
      category: row.category as PriceCategory,
      spec: row.spec,
      unit: row.unit as PriceUnit,
      unitPrice,
      pricingMethod: row.pricingMethod as PricingMethod,
      enabled,
      note: row.note || undefined
    });
    seenCodes.add(row.itemCode);
  });

  return {
    items,
    warnings,
    errors
  };
}

function validateRow(row: Record<string, string>, rowNumber: number, seenCodes: Set<string>) {
  const errors: AppIssue[] = [];

  for (const field of REQUIRED_FIELDS) {
    if (!row[field]) {
      errors.push(
        errorIssue("PRICE_LIST_MISSING_VALUE", `价目表第 ${rowNumber} 行缺少字段值：${field}`, "price-list", field)
      );
    }
  }

  if (row.itemCode && seenCodes.has(row.itemCode)) {
    errors.push(errorIssue("PRICE_LIST_DUPLICATE_CODE", `价目表物料编码重复：${row.itemCode}`, "price-list", "itemCode"));
  }

  if (row.category && !CATEGORIES.has(row.category as PriceCategory)) {
    errors.push(errorIssue("PRICE_LIST_INVALID_CATEGORY", `价目表第 ${rowNumber} 行类别无效：${row.category}`, "price-list", "category"));
  }

  if (row.unit && !UNITS.has(row.unit as PriceUnit)) {
    errors.push(errorIssue("PRICE_LIST_INVALID_UNIT", `价目表第 ${rowNumber} 行单位无效：${row.unit}`, "price-list", "unit"));
  }

  if (row.pricingMethod && !PRICING_METHODS.has(row.pricingMethod as PricingMethod)) {
    errors.push(
      errorIssue(
        "PRICE_LIST_INVALID_PRICING_METHOD",
        `价目表第 ${rowNumber} 行计价方式无效：${row.pricingMethod}`,
        "price-list",
        "pricingMethod"
      )
    );
  }

  const unitPrice = Number(row.unitPrice);
  if (!Number.isFinite(unitPrice) || unitPrice < 0) {
    errors.push(errorIssue("PRICE_LIST_INVALID_PRICE", `价目表第 ${rowNumber} 行单价无效：${row.unitPrice}`, "price-list", "unitPrice"));
  }

  return errors;
}

function parseEnabled(value?: string): boolean {
  if (!value) return true;
  return !["false", "0", "no", "n", "否"].includes(value.trim().toLowerCase());
}
