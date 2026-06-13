import { z } from "zod";
import type { QuoteResult } from "@/lib/domain/types";

const optionalText = z.string().trim().optional();
const requiredText = z.string().trim().min(1);
const positiveNumber = z.coerce.number().positive();
const nonNegativeNumber = z.coerce.number().nonnegative();

export const projectInfoSchema = z.object({
  projectName: requiredText,
  customerName: optionalText,
  quoteDate: requiredText,
  address: optionalText,
  remark: optionalText
});

export const cabinetSchema = z.object({
  cabinetId: requiredText,
  name: requiredText,
  room: optionalText,
  width: nonNegativeNumber,
  height: nonNegativeNumber,
  depth: nonNegativeNumber,
  quantity: positiveNumber,
  materialCode: optionalText,
  note: optionalText
});

export const panelSchema = z.object({
  cabinetId: requiredText,
  panelId: requiredText,
  name: requiredText,
  length: nonNegativeNumber,
  width: nonNegativeNumber,
  thickness: nonNegativeNumber,
  quantity: positiveNumber,
  materialCode: requiredText,
  edgeBanding: z.array(z.string().trim()).optional(),
  edgeMaterialCode: optionalText,
  processCode: optionalText
});

export const hardwareItemSchema = z.object({
  cabinetId: requiredText,
  hardwareCode: requiredText,
  name: requiredText,
  quantity: positiveNumber
});

export const materialTakeoffItemSchema = z.object({
  id: requiredText,
  kind: z.enum(["panel", "hardware", "accessory", "note"]),
  name: requiredText,
  materialHint: optionalText,
  materialCode: optionalText,
  cabinetId: optionalText,
  quantity: nonNegativeNumber,
  unit: z.enum(["pcs", "m", "m2", "item"]),
  spec: optionalText,
  lengthMm: nonNegativeNumber.optional(),
  widthMm: nonNegativeNumber.optional(),
  heightMm: nonNegativeNumber.optional(),
  thicknessMm: nonNegativeNumber.optional(),
  materialStatus: z.enum(["matched", "unconfirmed", "not_required"]),
  sourceLayer: optionalText,
  sourceText: optionalText,
  dimensionSourceText: optionalText,
  specSourceText: optionalText,
  confidence: z.enum(["high", "medium", "low"]),
  note: optionalText
});

export const priceListItemSchema = z.object({
  itemCode: requiredText,
  itemName: requiredText,
  category: z.enum(["board", "edge", "hardware", "processing", "installation", "service"]),
  spec: requiredText,
  unit: z.enum(["m2", "m", "pcs", "set", "item", "%"]),
  unitPrice: nonNegativeNumber,
  pricingMethod: z.enum(["area", "length", "quantity", "fixed", "percentage"]),
  enabled: z.boolean(),
  note: optionalText
});

export const quoteRequestSchema = z.object({
  projectInfo: projectInfoSchema,
  cabinets: z.array(cabinetSchema),
  panels: z.array(panelSchema),
  hardware: z.array(hardwareItemSchema),
  priceListItems: z.array(priceListItemSchema)
});

export const exportRequestSchema = z.object({
  quote: z.custom<QuoteResult>((value) => typeof value === "object" && value !== null),
  cabinets: z.array(cabinetSchema),
  panels: z.array(panelSchema),
  hardware: z.array(hardwareItemSchema),
  materialTakeoff: z.array(materialTakeoffItemSchema).optional()
});

export const materialExportRequestSchema = z.object({
  projectName: optionalText,
  cabinets: z.array(cabinetSchema),
  panels: z.array(panelSchema),
  hardware: z.array(hardwareItemSchema),
  materialTakeoff: z.array(materialTakeoffItemSchema)
});

export const aiMaterialReviewRequestSchema = z.object({
  projectName: optionalText,
  materialTakeoff: z.array(materialTakeoffItemSchema).min(1).max(500)
});
