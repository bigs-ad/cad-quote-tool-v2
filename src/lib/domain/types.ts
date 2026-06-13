export type IssueSeverity = "error" | "warning";

export interface AppIssue {
  severity: IssueSeverity;
  code: string;
  message: string;
  source?: string;
  field?: string;
}

export interface ProjectInfo {
  projectName: string;
  customerName?: string;
  quoteDate: string;
  address?: string;
  remark?: string;
}

export interface Cabinet {
  cabinetId: string;
  name: string;
  room?: string;
  width: number;
  height: number;
  depth: number;
  quantity: number;
  materialCode?: string;
  note?: string;
}

export interface Panel {
  cabinetId: string;
  panelId: string;
  name: string;
  length: number;
  width: number;
  thickness: number;
  quantity: number;
  materialCode: string;
  edgeBanding?: string[];
  edgeMaterialCode?: string;
  processCode?: string;
}

export interface HardwareItem {
  cabinetId: string;
  hardwareCode: string;
  name: string;
  quantity: number;
}

export type MaterialTakeoffKind = "panel" | "hardware" | "accessory" | "note";
export type MaterialStatus = "matched" | "unconfirmed" | "not_required";

export interface MaterialTakeoffItem {
  id: string;
  kind: MaterialTakeoffKind;
  name: string;
  materialHint?: string;
  materialCode?: string;
  cabinetId?: string;
  quantity: number;
  unit: "pcs" | "m" | "m2" | "item";
  spec?: string;
  lengthMm?: number;
  widthMm?: number;
  heightMm?: number;
  thicknessMm?: number;
  materialStatus: MaterialStatus;
  sourceLayer?: string;
  sourceText?: string;
  dimensionSourceText?: string;
  specSourceText?: string;
  confidence: "high" | "medium" | "low";
  note?: string;
}

export type PriceCategory =
  | "board"
  | "edge"
  | "hardware"
  | "processing"
  | "installation"
  | "service";

export type PricingMethod =
  | "area"
  | "length"
  | "quantity"
  | "fixed"
  | "percentage";

export type PriceUnit = "m2" | "m" | "pcs" | "set" | "item" | "%";

export interface PriceListItem {
  itemCode: string;
  itemName: string;
  category: PriceCategory;
  spec: string;
  unit: PriceUnit;
  unitPrice: number;
  pricingMethod: PricingMethod;
  enabled: boolean;
  note?: string;
}

export interface CadParseResult {
  projectDrawing: {
    unit: "mm";
    sourceFormat: "dxf" | "dwg";
    sourceFileName?: string;
    convertedFrom?: "dwg";
  };
  cabinets: Cabinet[];
  panels: Panel[];
  hardware: HardwareItem[];
  materialTakeoff: MaterialTakeoffItem[];
  warnings: AppIssue[];
  errors: AppIssue[];
  unknownLayers: string[];
}

export interface PriceListParseResult {
  items: PriceListItem[];
  warnings: AppIssue[];
  errors: AppIssue[];
}

export type QuoteCategory =
  | "board"
  | "edge"
  | "hardware"
  | "processing"
  | "installation"
  | "waste"
  | "management"
  | "tax";

export interface QuoteLine {
  id: string;
  category: QuoteCategory;
  sourceId?: string;
  itemCode?: string;
  itemName: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  amount: number;
  formula: string;
  evidence: string;
}

export interface QuoteCategorySummary {
  category: QuoteCategory;
  label: string;
  amount: number;
}

export interface QuoteTotals {
  subtotal: number;
  managementFee: number;
  tax: number;
  total: number;
}

export interface QuoteResult {
  projectInfo: ProjectInfo;
  lines: QuoteLine[];
  summaries: QuoteCategorySummary[];
  totals: QuoteTotals;
  generatedAt: string;
  warnings: AppIssue[];
  errors: AppIssue[];
}

export interface PricingRules {
  currency: "CNY";
  unitSystem: "mm";
  rounding: {
    lineAmountDecimals: number;
    totalAmountDecimals: number;
  };
  board: {
    wasteRate: number;
    areaFormula: string;
    amountFormula: string;
  };
  edgeBanding: {
    lengthFormula: string;
    defaultEdgeMaterialCode: string;
  };
  hardware: {
    amountFormula: string;
  };
  processing: {
    defaultMethod: "per_panel";
    perPanelAmount: number;
  };
  installation: {
    method: "percentage";
    rate: number;
    base: "material_and_processing";
  };
  managementFee: {
    enabled: boolean;
    rate: number;
  };
  tax: {
    enabled: boolean;
    rate: number;
  };
}

export interface QuoteInput {
  projectInfo: ProjectInfo;
  cabinets: Cabinet[];
  panels: Panel[];
  hardware: HardwareItem[];
  priceListItems: PriceListItem[];
  rules: PricingRules;
}
