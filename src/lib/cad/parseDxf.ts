import type {
  AppIssue,
  Cabinet,
  CadParseResult,
  HardwareItem,
  MaterialTakeoffItem,
  MaterialTakeoffKind,
  MaterialStatus,
  Panel
} from "@/lib/domain/types";
import { errorIssue, warningIssue } from "@/lib/domain/issues";

const ALLOWED_LAYERS = new Set([
  "CABINET_PANEL",
  "CABINET_TEXT",
  "CABINET_DIM",
  "CABINET_HARDWARE",
  "CABINET_EDGE",
  "CABINET_IGNORE"
]);

const PANEL_KEYWORDS = [
  "活动层板",
  "岩板背板",
  "岩板面板",
  "岩板台面",
  "玻璃挡板",
  "折叠门",
  "背板",
  "门板",
  "层板",
  "侧板",
  "底板",
  "顶板",
  "面板",
  "挡板",
  "假门",
  "台面"
];

const HARDWARE_KEYWORDS: Array<{ keyword: string; name: string; kind: MaterialTakeoffKind }> = [
  { keyword: "海蒂诗三节轨", name: "海蒂诗三节轨", kind: "hardware" },
  { keyword: "三节轨", name: "三节轨", kind: "hardware" },
  { keyword: "轨道插座", name: "轨道插座", kind: "hardware" },
  { keyword: "LED灯带", name: "LED灯带", kind: "hardware" },
  { keyword: "灯带", name: "LED灯带", kind: "hardware" },
  { keyword: "下拉手", name: "下拉手", kind: "hardware" },
  { keyword: "拉手", name: "拉手", kind: "hardware" },
  { keyword: "烟斗铰", name: "烟斗铰", kind: "hardware" },
  { keyword: "铰链", name: "铰链", kind: "hardware" },
  { keyword: "铰", name: "铰链", kind: "hardware" },
  { keyword: "吊轨", name: "吊轨", kind: "hardware" },
  { keyword: "导轨", name: "导轨", kind: "hardware" },
  { keyword: "配电箱", name: "配电箱", kind: "accessory" },
  { keyword: "电箱", name: "电箱", kind: "accessory" },
  { keyword: "电源插座", name: "电源插座", kind: "hardware" },
  { keyword: "插座", name: "插座", kind: "hardware" },
  { keyword: "全身镜", name: "全身镜", kind: "accessory" },
  { keyword: "风口", name: "风口", kind: "accessory" },
  { keyword: "五金", name: "五金", kind: "hardware" }
];

const IGNORED_TEXT_PATTERNS = [
  /^(图号|流水编号|项目名称|区域|审核|制图|面材|油漆|产品名称|电话|部门主管|设计师|业务经理|店面面积|客户确认|设计时间|施工图完成时间|图纸页数)[:：]?$/i,
  /^(SHEET NO|PROJECT NO|PROJECT NAME|AREA|AUTHORIZED BY|DRAWN BY|SURFACE|PAINT|ITEM NAME)$/i,
  /^材料索引号[:：]/,
  /^详图/,
  /^立面索引号/,
  /^装修图名块/,
  /^中心线符号/,
  /^剖切符号/,
  /^引线箭头/,
  /源泉设计/,
  /动态块/,
  /^说明[:：]?$/,
  /^[0-9A-Z]$/
];

const MAX_DIMENSION_ASSOCIATION_DISTANCE = 13_000;
const MIN_DIMENSION_VALUE_MM = 10;
const MAX_DIMENSION_VALUE_MM = 5_000;
const MAX_THICKNESS_MM = 80;
const COMMON_THICKNESS_VALUES_MM = [10, 12, 15, 16, 18, 20, 22, 25, 30, 36];

type DxfPair = {
  code: string;
  value: string;
};

type DxfEntity = {
  type: string;
  layer?: string;
  values: Map<string, string[]>;
};

type InsertEntity = {
  blockName: string;
  layer?: string;
  attrs: Record<string, string>;
  x?: number;
  y?: number;
};

type DxfTextRecord = {
  type: "TEXT" | "MTEXT";
  layer?: string;
  rawText: string;
  text: string;
  x?: number;
  y?: number;
};

type DxfDimensionRecord = {
  layer?: string;
  value?: number;
  orientation?: "horizontal" | "vertical";
  x?: number;
  y?: number;
  centerX?: number;
  centerY?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  measured?: number;
  calculated?: number;
};

type HardwareCandidate = {
  name: string;
  kind: MaterialTakeoffKind;
  record: DxfTextRecord;
  sourceText: string;
};

type DimensionInference = {
  spec?: string;
  lengthMm?: number;
  widthMm?: number;
  heightMm?: number;
  thicknessMm?: number;
  sourceText?: string;
  dimensionSourceText?: string;
  specSourceText?: string;
};

export type ParseDxfOptions = {
  sourceFormat?: "dxf" | "dwg";
  sourceFileName?: string;
  convertedFrom?: "dwg";
};

export function parseDxfContent(content: string, options: ParseDxfOptions = {}): CadParseResult {
  const entities = parseEntities(content);
  const textRecords = extractStructuredText(entities);
  const inserts = extractInsertAttributes(entities);
  const unknownLayers = getUnknownLayers(entities);

  const cabinets: Cabinet[] = [];
  const panels: Panel[] = [];
  const hardware: HardwareItem[] = [];
  const warnings: AppIssue[] = unknownLayers.length > 0
    ? [
        warningIssue(
          "DXF_UNKNOWN_LAYER",
          `发现 ${unknownLayers.length} 个未按结构化规范处理的图层：${unknownLayers.slice(0, 12).join("、")}${unknownLayers.length > 12 ? " 等" : ""}`,
          "cad",
          "layer"
        )
      ]
    : [];
  const errors: AppIssue[] = [];

  for (const insert of inserts) {
    const blockName = insert.blockName.toUpperCase();
    if (blockName === "CABINET") {
      const cabinet = cabinetFromAttrs(insert.attrs, "block:CABINET");
      if (cabinet.ok) cabinets.push(cabinet.value);
      else errors.push(...cabinet.errors);
    }
    if (blockName === "PANEL") {
      const panel = panelFromAttrs(insert.attrs, "block:PANEL");
      if (panel.ok) panels.push(panel.value);
      else errors.push(...panel.errors);
    }
    if (blockName === "HARDWARE") {
      const hw = hardwareFromAttrs(insert.attrs, "block:HARDWARE");
      if (hw.ok) hardware.push(hw.value);
      else errors.push(...hw.errors);
    }
  }

  for (const record of textRecords) {
    const parsed = parseStructuredRecord(record);
    if (!parsed) continue;
    if (parsed.type === "CAB") {
      const cabinet = cabinetFromAttrs(parsed.fields, "text:CAB");
      if (cabinet.ok) cabinets.push(cabinet.value);
      else errors.push(...cabinet.errors);
    }
    if (parsed.type === "PANEL") {
      const panel = panelFromAttrs(parsed.fields, "text:PANEL");
      if (panel.ok) panels.push(panel.value);
      else errors.push(...panel.errors);
    }
    if (parsed.type === "HW") {
      const hw = hardwareFromAttrs(parsed.fields, "text:HW");
      if (hw.ok) hardware.push(hw.value);
      else errors.push(...hw.errors);
    }
  }

  let materialTakeoff = buildStructuredMaterialTakeoff(panels, hardware);
  const hasStructuredData = cabinets.length > 0 || panels.length > 0 || hardware.length > 0;

  if (!hasStructuredData) {
    const heuristic = parseActualDrawingEntities(entities);
    cabinets.push(...heuristic.cabinets);
    panels.push(...heuristic.panels);
    hardware.push(...heuristic.hardware);
    materialTakeoff = heuristic.materialTakeoff;
    warnings.push(...heuristic.warnings);
  }

  validateCadData(cabinets, panels, hardware).forEach((issue) => {
    if (issue.severity === "error") errors.push(issue);
    else warnings.push(issue);
  });

  if (cabinets.length === 0 && panels.length === 0 && hardware.length === 0 && materialTakeoff.length === 0) {
    errors.push(
      errorIssue(
        "DXF_NO_STRUCTURED_DATA",
        "DXF 中没有找到 CAB、PANEL、HW 结构化文本、块属性，或可识别的柜体/板件/五金文字。",
        "cad"
      )
    );
  }

  return {
    projectDrawing: {
      unit: "mm",
      sourceFormat: options.sourceFormat ?? "dxf",
      sourceFileName: options.sourceFileName,
      convertedFrom: options.convertedFrom
    },
    cabinets,
    panels,
    hardware,
    materialTakeoff,
    warnings,
    errors,
    unknownLayers
  };
}

function parseEntities(content: string): DxfEntity[] {
  const pairs = parsePairs(content);
  const entities: DxfEntity[] = [];
  let current: DxfEntity | undefined;

  for (const pair of pairs) {
    if (pair.code === "0") {
      if (current) entities.push(current);
      current = {
        type: pair.value.trim().toUpperCase(),
        values: new Map()
      };
      continue;
    }

    if (!current) continue;
    const value = pair.value.trim();
    const existing = current.values.get(pair.code) ?? [];
    existing.push(value);
    current.values.set(pair.code, existing);
    if (pair.code === "8") current.layer = value.toUpperCase();
  }

  if (current) entities.push(current);
  return entities;
}

function parsePairs(content: string): DxfPair[] {
  const lines = content.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const pairs: DxfPair[] = [];

  for (let index = 0; index < lines.length - 1; index += 2) {
    const code = lines[index]?.trim();
    const value = lines[index + 1] ?? "";
    if (!code) continue;
    pairs.push({ code, value });
  }

  return pairs;
}

function extractStructuredText(entities: DxfEntity[]): string[] {
  const records: string[] = [];

  for (const record of extractTextRecords(entities)) {
    if (record.layer && record.layer !== "CABINET_TEXT") continue;
    for (const line of record.text.split(/\n+/)) {
      const trimmed = line.trim();
      if (trimmed.startsWith("CAB|") || trimmed.startsWith("PANEL|") || trimmed.startsWith("HW|")) {
        records.push(trimmed);
      }
    }
  }

  return records;
}

function extractTextRecords(entities: DxfEntity[]): DxfTextRecord[] {
  const records: DxfTextRecord[] = [];

  for (const entity of entities) {
    if (entity.type !== "TEXT" && entity.type !== "MTEXT") continue;
    const rawText = [...(entity.values.get("1") ?? []), ...(entity.values.get("3") ?? [])].join("");
    const text = cleanCadText(rawText);
    if (!text) continue;
    records.push({
      type: entity.type,
      layer: entity.layer,
      rawText,
      text,
      x: numberValue(entity, "10"),
      y: numberValue(entity, "20")
    });
  }

  return records;
}

function extractInsertAttributes(entities: DxfEntity[]): InsertEntity[] {
  const inserts: InsertEntity[] = [];
  let current: InsertEntity | undefined;

  for (const entity of entities) {
    if (entity.type === "INSERT") {
      if (current) inserts.push(current);
      current = {
        blockName: firstValue(entity, "2"),
        layer: entity.layer,
        attrs: {},
        x: numberValue(entity, "10"),
        y: numberValue(entity, "20")
      };
      continue;
    }

    if (entity.type === "ATTRIB" && current) {
      const tag = firstValue(entity, "2");
      const value = firstValue(entity, "1");
      if (tag) current.attrs[tag] = value;
      continue;
    }

    if (entity.type === "SEQEND" && current) {
      inserts.push(current);
      current = undefined;
    }
  }

  if (current) inserts.push(current);
  return inserts.filter((insert) => insert.blockName);
}

function extractDimensionRecords(entities: DxfEntity[]): DxfDimensionRecord[] {
  return entities
    .filter((entity) => entity.type === "DIMENSION")
    .map((entity) => {
      const x1 = numberValue(entity, "13");
      const y1 = numberValue(entity, "23");
      const x2 = numberValue(entity, "14");
      const y2 = numberValue(entity, "24");
      const x = numberValue(entity, "10");
      const y = numberValue(entity, "20");
      const measured = numberValue(entity, "42");
      const calculated = x1 !== undefined && y1 !== undefined && x2 !== undefined && y2 !== undefined
        ? Math.hypot(x2 - x1, y2 - y1)
        : undefined;
      const value = measured !== undefined && measured > 0
        ? measured
        : calculated !== undefined && calculated > 0
          ? calculated
          : undefined;
      const orientation = x1 !== undefined && y1 !== undefined && x2 !== undefined && y2 !== undefined
        ? Math.abs(x2 - x1) >= Math.abs(y2 - y1)
          ? "horizontal" as const
          : "vertical" as const
        : undefined;

      return {
        layer: entity.layer,
        value,
        orientation,
        x,
        y,
        centerX: x1 !== undefined && x2 !== undefined ? (x1 + x2) / 2 : undefined,
        centerY: y1 !== undefined && y2 !== undefined ? (y1 + y2) / 2 : undefined,
        x1,
        y1,
        x2,
        y2,
        measured: measured !== undefined && measured > 0 ? measured : undefined,
        calculated: calculated !== undefined && calculated > 0 ? calculated : undefined
      };
    });
}

function getUnknownLayers(entities: DxfEntity[]): string[] {
  const layers = new Set<string>();
  for (const entity of entities) {
    if (!entity.layer || entity.layer === "0") continue;
    if (!ALLOWED_LAYERS.has(entity.layer)) layers.add(entity.layer);
  }
  return [...layers].sort();
}

function firstValue(entity: DxfEntity, code: string): string {
  return entity.values.get(code)?.[0]?.trim() ?? "";
}

function numberValue(entity: DxfEntity, code: string): number | undefined {
  const parsed = Number(firstValue(entity, code));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function cleanCadText(text: string): string {
  return text
    .replace(/\\P/g, "\n")
    .replace(/%%[cdp]/gi, "")
    .replace(/[{}]/g, "")
    .replace(/\\[A-Za-z]+[^;]*;/g, "")
    .replace(/\|b\d+\|i\d+\|c\d+\|p\d+;/gi, "")
    .replace(/^(YaHei|SimHei|SimSun|Arial|宋体|黑体)/i, "")
    .replace(/[ \t\r\n]+/g, "")
    .trim();
}

type ParsedStructuredRecord = {
  type: "CAB" | "PANEL" | "HW";
  fields: Record<string, string>;
};

function parseStructuredRecord(record: string): ParsedStructuredRecord | undefined {
  const parts = record.split("|").map((part) => part.trim());
  const type = parts.shift();
  if (type !== "CAB" && type !== "PANEL" && type !== "HW") return undefined;

  const fields: Record<string, string> = {};
  for (const part of parts) {
    const separatorIndex = part.indexOf("=");
    if (separatorIndex <= 0) continue;
    const key = part.slice(0, separatorIndex).trim();
    const value = part.slice(separatorIndex + 1).trim();
    fields[key] = value;
  }

  return { type, fields };
}

type BuildResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: AppIssue[] };

function cabinetFromAttrs(attrs: Record<string, string>, source: string): BuildResult<Cabinet> {
  const normalized = normalizeAttrs(attrs);
  const required = [
    ["cabinetId", readAttr(normalized, "cabinetid", "id")],
    ["name", readAttr(normalized, "name")],
    ["width", readAttr(normalized, "width", "w")],
    ["height", readAttr(normalized, "height", "h")],
    ["depth", readAttr(normalized, "depth", "d")],
    ["quantity", readAttr(normalized, "quantity", "qty")]
  ] as const;
  const errors = missingRequired(required, source);
  const width = positiveNumber(required[2][1]);
  const height = positiveNumber(required[3][1]);
  const depth = positiveNumber(required[4][1]);
  const quantity = positiveNumber(required[5][1]);
  if (!width || !height || !depth || !quantity) {
    errors.push(errorIssue("CAD_INVALID_NUMBER", "柜体尺寸和数量必须为正数。", source));
  }
  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      cabinetId: required[0][1],
      name: required[1][1],
      room: readAttr(normalized, "room") || undefined,
      width,
      height,
      depth,
      quantity,
      materialCode: readAttr(normalized, "materialcode", "mat") || undefined,
      note: readAttr(normalized, "note") || undefined
    }
  };
}

function panelFromAttrs(attrs: Record<string, string>, source: string): BuildResult<Panel> {
  const normalized = normalizeAttrs(attrs);
  const required = [
    ["cabinetId", readAttr(normalized, "cabinetid", "cab")],
    ["panelId", readAttr(normalized, "panelid", "id")],
    ["name", readAttr(normalized, "name")],
    ["length", readAttr(normalized, "length", "l")],
    ["width", readAttr(normalized, "width", "w")],
    ["thickness", readAttr(normalized, "thickness", "t")],
    ["quantity", readAttr(normalized, "quantity", "qty")],
    ["materialCode", readAttr(normalized, "materialcode", "mat")]
  ] as const;
  const errors = missingRequired(required, source);
  const length = positiveNumber(required[3][1]);
  const width = positiveNumber(required[4][1]);
  const thickness = positiveNumber(required[5][1]);
  const quantity = positiveNumber(required[6][1]);
  if (!length || !width || !thickness || !quantity) {
    errors.push(errorIssue("CAD_INVALID_NUMBER", "板件尺寸和数量必须为正数。", source));
  }
  if (errors.length > 0) return { ok: false, errors };

  const edgeBanding = readAttr(normalized, "edgebanding", "edge")
    .split(",")
    .map((edge) => edge.trim())
    .filter(Boolean);

  return {
    ok: true,
    value: {
      cabinetId: required[0][1],
      panelId: required[1][1],
      name: required[2][1],
      length,
      width,
      thickness,
      quantity,
      materialCode: required[7][1],
      edgeBanding: edgeBanding.length > 0 ? edgeBanding : undefined,
      edgeMaterialCode: readAttr(normalized, "edgematerialcode", "edgemat") || undefined,
      processCode: readAttr(normalized, "processcode") || undefined
    }
  };
}

function hardwareFromAttrs(attrs: Record<string, string>, source: string): BuildResult<HardwareItem> {
  const normalized = normalizeAttrs(attrs);
  const required = [
    ["cabinetId", readAttr(normalized, "cabinetid", "cab")],
    ["hardwareCode", readAttr(normalized, "hardwarecode", "code")],
    ["name", readAttr(normalized, "name")],
    ["quantity", readAttr(normalized, "quantity", "qty")]
  ] as const;
  const errors = missingRequired(required, source);
  const quantity = positiveNumber(required[3][1]);
  if (!quantity) {
    errors.push(errorIssue("CAD_INVALID_NUMBER", "五金数量必须为正数。", source));
  }
  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      cabinetId: required[0][1],
      hardwareCode: required[1][1],
      name: required[2][1],
      quantity
    }
  };
}

function parseActualDrawingEntities(entities: DxfEntity[]) {
  const textRecords = extractTextRecords(entities).filter((record) => !isIgnoredText(record.text));
  const insertRecords = extractInsertAttributes(entities);
  const dimensions = extractDimensionRecords(entities);
  const cabinetCandidates = extractCabinetCandidates(textRecords);
  const cabinets = cabinetCandidates.map((candidate, index) => ({
    cabinetId: `CAB-${String(index + 1).padStart(3, "0")}`,
    name: candidate.name,
    width: 0,
    height: candidate.height ?? 0,
    depth: 0,
    quantity: 1,
    note: "从实际施工图文字启发式识别，尺寸和所属关系需要人工复核。"
  }));
  const cabinetLocations = cabinetCandidates.map((candidate, index) => ({
    cabinetId: cabinets[index].cabinetId,
    x: candidate.record.x,
    y: candidate.record.y
  }));

  const panelCandidates = textRecords
    .map((record) => {
      const name = classifyPanelName(record.text);
      return name ? { name, record } : undefined;
    })
    .filter((candidate): candidate is { name: string; record: DxfTextRecord } => Boolean(candidate));

  const textHardwareCandidates: HardwareCandidate[] = textRecords
    .map((record) => {
      const classified = classifyHardwareName(record.text);
      return classified ? { ...classified, record, sourceText: record.text } : undefined;
    })
    .filter((candidate): candidate is HardwareCandidate => Boolean(candidate));

  const insertHardwareCandidates: HardwareCandidate[] = insertRecords
    .flatMap((insert) => {
      const classified = classifyHardwareName(insert.blockName) ?? (insert.layer?.includes("五金") ? { name: `五金块 ${insert.blockName}`, kind: "hardware" as const } : undefined);
      if (!classified) return [];
      const candidate: HardwareCandidate = {
        ...classified,
        record: {
          type: "TEXT" as const,
          layer: insert.layer,
          rawText: insert.blockName,
          text: insert.blockName,
          x: insert.x,
          y: insert.y
        },
        sourceText: insert.blockName
      };
      return [candidate];
    });

  const hardwareCandidates: HardwareCandidate[] = [
    ...textHardwareCandidates,
    ...insertHardwareCandidates
  ];

  if (cabinets.length === 0 && (panelCandidates.length > 0 || hardwareCandidates.length > 0)) {
    cabinets.push({
      cabinetId: "CAB-UNASSIGNED",
      name: "未归属柜体",
      width: 0,
      height: 0,
      depth: 0,
      quantity: 1,
      note: "图纸中识别到板件或五金，但未识别到明确柜体名称。"
    });
    cabinetLocations.push({ cabinetId: "CAB-UNASSIGNED", x: undefined, y: undefined });
  }

  const panelGroups = new Map<string, GroupedTakeoff>();
  for (const candidate of panelCandidates) {
    const cabinetId = nearestCabinetId(candidate.record, cabinetLocations) ?? cabinets[0]?.cabinetId ?? "CAB-UNASSIGNED";
    const dimensionInference = inferDimensionsForRecord(candidate.record, textRecords, dimensions);
    addGroupedTakeoff(panelGroups, {
      kind: "panel",
      name: candidate.name,
      materialHint: materialHintFor(candidate.name, "panel"),
      cabinetId,
      spec: dimensionInference.spec,
      lengthMm: dimensionInference.lengthMm,
      widthMm: dimensionInference.widthMm,
      heightMm: dimensionInference.heightMm,
      thicknessMm: dimensionInference.thicknessMm,
      sourceLayer: candidate.record.layer,
      sourceText: candidate.record.text,
      dimensionSourceText: dimensionInference.dimensionSourceText ?? dimensionInference.sourceText,
      specSourceText: dimensionInference.specSourceText ?? dimensionInference.sourceText,
      materialStatus: "unconfirmed",
      confidence: candidate.record.layer?.includes("文字") || candidate.record.layer?.includes("TEXT") ? "medium" : "low",
      note: dimensionInference.dimensionSourceText
        ? "从普通文字和邻近尺寸标注识别；材料和尺寸候选需要人工确认。"
        : dimensionInference.lengthMm || dimensionInference.widthMm || dimensionInference.heightMm || dimensionInference.thicknessMm
          ? "从普通文字标注识别；材料需要人工确认。"
        : "从普通文字标注识别；材料和尺寸规格需要人工确认。"
    });
  }

  const hardwareGroups = new Map<string, GroupedTakeoff>();
  for (const candidate of hardwareCandidates) {
    const cabinetId = nearestCabinetId(candidate.record, cabinetLocations) ?? cabinets[0]?.cabinetId ?? "CAB-UNASSIGNED";
    const dimensionInference = inferDimensionsForRecord(candidate.record, textRecords, dimensions);
    addGroupedTakeoff(hardwareGroups, {
      kind: candidate.kind,
      name: candidate.name,
      materialHint: materialHintFor(candidate.name, candidate.kind),
      cabinetId,
      spec: dimensionInference.spec,
      lengthMm: dimensionInference.lengthMm,
      widthMm: dimensionInference.widthMm,
      heightMm: dimensionInference.heightMm,
      thicknessMm: dimensionInference.thicknessMm,
      sourceLayer: candidate.record.layer,
      sourceText: candidate.sourceText,
      dimensionSourceText: dimensionInference.dimensionSourceText ?? dimensionInference.sourceText,
      specSourceText: dimensionInference.specSourceText ?? dimensionInference.sourceText,
      materialStatus: "unconfirmed",
      confidence: candidate.record.layer?.includes("五金") || candidate.name !== candidate.sourceText ? "medium" : "low",
      note: "从文字或块名启发式识别；具体型号或材料需要人工确认。"
    });
  }

  const panels = [...panelGroups.values()].map((group, index) => ({
    cabinetId: group.cabinetId,
    panelId: `P-${String(index + 1).padStart(3, "0")}`,
    name: group.name,
    length: group.lengthMm ?? 0,
    width: group.widthMm ?? 0,
    thickness: group.thicknessMm ?? 0,
    quantity: group.quantity,
    materialCode: group.materialCode ?? materialCodeFor("AUTO-PANEL", group.name)
  }));

  const hardware = [...hardwareGroups.values()].map((group, index) => ({
    cabinetId: group.cabinetId,
    hardwareCode: group.materialCode ?? materialCodeFor("AUTO-HW", group.name),
    name: group.name,
    quantity: group.quantity
  }));

  const materialTakeoff = [
    ...buildMaterialTakeoffItems(panelGroups, "MTO-P"),
    ...buildMaterialTakeoffItems(hardwareGroups, "MTO-H")
  ];

  const usableDimensions = dimensions.filter((dimension) => dimension.calculated || dimension.measured);
  const warnings = [
    warningIssue(
      "DXF_ACTUAL_DRAWING_HEURISTIC",
      "未找到结构化 CAB/PANEL/HW 数据，已按实际施工图文字、块名和图层启发式提取柜体、板件、五金和材料明细；尺寸和柜体归属需人工复核。",
      "cad"
    )
  ];

  const incompletePanels = panels.filter((panel) => panel.length <= 0 || panel.width <= 0 || panel.thickness <= 0);
  if (incompletePanels.length > 0) {
    warnings.push(
      warningIssue(
        "DXF_PANEL_DIMENSIONS_INCOMPLETE",
        `识别到 ${panels.length} 类板件/材料，其中 ${incompletePanels.length} 类缺少可直接报价的长宽厚，生成报价前需要人工补全。`,
        "cad"
      )
    );
  }

  if (dimensions.length > 0) {
    warnings.push(
      warningIssue(
        "DXF_DIMENSIONS_REFERENCE_ONLY",
        `读取到 ${dimensions.length} 条尺寸标注，其中 ${usableDimensions.length} 条可作为长宽厚候选；已写入可匹配到的材料明细，但生成报价前仍需人工确认。`,
        "cad"
      )
    );
  }

  return {
    cabinets,
    panels,
    hardware,
    materialTakeoff,
    warnings
  };
}

type CabinetCandidate = {
  name: string;
  height?: number;
  record: DxfTextRecord;
};

function extractCabinetCandidates(records: DxfTextRecord[]): CabinetCandidate[] {
  const candidates = new Map<string, CabinetCandidate>();

  for (const record of records) {
    const candidate = cabinetCandidateFromText(record);
    if (!candidate) continue;
    const existing = candidates.get(candidate.name);
    if (!existing || (!existing.height && candidate.height)) {
      candidates.set(candidate.name, candidate);
    }
  }

  return [...candidates.values()];
}

function cabinetCandidateFromText(record: DxfTextRecord): CabinetCandidate | undefined {
  const text = record.text;
  if (!text.includes("柜") && !text.includes("水吧台") && !text.includes("吧台")) return undefined;
  if (/^(柜高|吊顶深度)/.test(text)) return undefined;

  const height = extractHeight(text);
  const name = text
    .replace(/(?:柜高|高)\d+(?:\.\d+)?(?:mm|MM)?/g, "")
    .replace(/[：:]+$/g, "")
    .trim();

  if (!name || name.length < 2 || /^(柜|施工图)$/.test(name)) return undefined;
  return { name, height, record };
}

function extractHeight(text: string): number | undefined {
  const match = text.match(/(?:柜高|高)(\d+(?:\.\d+)?)(?:mm|MM)?/);
  if (!match) return undefined;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function classifyPanelName(text: string): string | undefined {
  if (isIgnoredText(text)) return undefined;
  return PANEL_KEYWORDS.find((keyword) => text.includes(keyword));
}

function classifyHardwareName(text: string): { name: string; kind: MaterialTakeoffKind } | undefined {
  if (isIgnoredText(text)) return undefined;
  const normalized = text.toUpperCase();
  const match = HARDWARE_KEYWORDS.find((item) => normalized.includes(item.keyword.toUpperCase()));
  return match ? { name: match.name, kind: match.kind } : undefined;
}

function isIgnoredText(text: string): boolean {
  if (!text || text.length > 80) return true;
  return IGNORED_TEXT_PATTERNS.some((pattern) => pattern.test(text));
}

type GroupedTakeoff = {
  kind: MaterialTakeoffKind;
  name: string;
  materialHint?: string;
  materialCode?: string;
  cabinetId: string;
  quantity: number;
  sourceLayer?: string;
  sourceText?: string;
  spec?: string;
  lengthMm?: number;
  widthMm?: number;
  heightMm?: number;
  thicknessMm?: number;
  materialStatus: MaterialStatus;
  dimensionSourceText?: string;
  specSourceText?: string;
  confidence: "high" | "medium" | "low";
  note?: string;
};

function addGroupedTakeoff(groups: Map<string, GroupedTakeoff>, item: Omit<GroupedTakeoff, "quantity">): void {
  const key = [
    item.kind,
    item.cabinetId,
    item.name,
    item.spec ?? "",
    item.lengthMm ?? "",
    item.widthMm ?? "",
    item.heightMm ?? "",
    item.thicknessMm ?? "",
    item.sourceLayer ?? ""
  ].join("|");
  const existing = groups.get(key);
  if (existing) {
    existing.quantity += 1;
    return;
  }
  groups.set(key, {
    ...item,
    quantity: 1
  });
}

function buildMaterialTakeoffItems(groups: Map<string, GroupedTakeoff>, prefix: string): MaterialTakeoffItem[] {
  return [...groups.values()].map((group, index) => ({
    id: `${prefix}-${String(index + 1).padStart(3, "0")}`,
    kind: group.kind,
    name: group.name,
    materialHint: group.materialHint,
    materialCode: group.materialCode,
    cabinetId: group.cabinetId,
    quantity: group.quantity,
    unit: group.kind === "panel" ? "pcs" : "item",
    spec: group.spec,
    lengthMm: group.lengthMm,
    widthMm: group.widthMm,
    heightMm: group.heightMm,
    thicknessMm: group.thicknessMm,
    materialStatus: group.materialStatus,
    sourceLayer: group.sourceLayer,
    sourceText: group.sourceText,
    dimensionSourceText: group.dimensionSourceText,
    specSourceText: group.specSourceText,
    confidence: group.confidence,
    note: group.note
  }));
}

function buildStructuredMaterialTakeoff(panels: Panel[], hardware: HardwareItem[]): MaterialTakeoffItem[] {
  return [
    ...panels.map((panel, index) => ({
      id: `MTO-P-${String(index + 1).padStart(3, "0")}`,
      kind: "panel" as const,
      name: panel.name,
      materialHint: materialHintFor(panel.name, "panel"),
      materialCode: panel.materialCode,
      cabinetId: panel.cabinetId,
      quantity: panel.quantity,
      unit: "pcs" as const,
      spec: panel.thickness > 0 ? `${panel.thickness}mm` : undefined,
      lengthMm: panel.length > 0 ? panel.length : undefined,
      widthMm: panel.width > 0 ? panel.width : undefined,
      thicknessMm: panel.thickness > 0 ? panel.thickness : undefined,
      materialStatus: "matched" as const,
      dimensionSourceText: "结构化板件记录",
      specSourceText: panel.thickness > 0 ? "结构化板件记录" : undefined,
      confidence: "high" as const,
      note: "来自结构化板件记录。"
    })),
    ...hardware.map((item, index) => ({
      id: `MTO-H-${String(index + 1).padStart(3, "0")}`,
      kind: "hardware" as const,
      name: item.name,
      materialHint: materialHintFor(item.name, "hardware"),
      materialCode: item.hardwareCode,
      cabinetId: item.cabinetId,
      quantity: item.quantity,
      unit: "pcs" as const,
      materialStatus: "matched" as const,
      confidence: "high" as const,
      note: "来自结构化五金记录。"
    }))
  ];
}

function inferDimensionsForRecord(
  record: DxfTextRecord,
  allRecords: DxfTextRecord[],
  dimensionRecords: DxfDimensionRecord[] = []
): DimensionInference {
  const direct = extractMaterialDimensions(record.text);
  const directInference = direct
    ? {
        ...direct,
        sourceText: record.text,
        specSourceText: direct.thicknessMm ? record.text : undefined
      }
    : {};

  if (record.x === undefined || record.y === undefined) return directInference;

  let nearest: { record: DxfTextRecord; distance: number; dimensions: DimensionInference } | undefined;
  for (const candidate of allRecords) {
    if (candidate === record || candidate.x === undefined || candidate.y === undefined) continue;
    const dimensions = extractMaterialDimensions(candidate.text);
    if (!dimensions) continue;
    const distance = (record.x - candidate.x) ** 2 + (record.y - candidate.y) ** 2;
    if (distance > 2_500 ** 2) continue;
    if (!nearest || distance < nearest.distance) {
      nearest = { record: candidate, distance, dimensions };
    }
  }

  const nearbyTextInference = nearest
    ? {
        ...nearest.dimensions,
        sourceText: nearest.record.text,
        specSourceText: nearest.dimensions.thicknessMm ? nearest.record.text : undefined
      }
    : {};
  const dimensionInference = inferDimensionsFromDimensionRecords(record, dimensionRecords);

  return mergeDimensionInferences(directInference, nearbyTextInference, dimensionInference);
}

function mergeDimensionInferences(...items: DimensionInference[]): DimensionInference {
  const merged: DimensionInference = {};
  for (const item of items) {
    if (!merged.spec && item.spec) merged.spec = item.spec;
    if (!merged.lengthMm && item.lengthMm) merged.lengthMm = item.lengthMm;
    if (!merged.widthMm && item.widthMm) merged.widthMm = item.widthMm;
    if (!merged.heightMm && item.heightMm) merged.heightMm = item.heightMm;
    if (!merged.thicknessMm && item.thicknessMm) merged.thicknessMm = item.thicknessMm;
    if (!merged.sourceText && item.sourceText) merged.sourceText = item.sourceText;
    if (!merged.dimensionSourceText && item.dimensionSourceText) merged.dimensionSourceText = item.dimensionSourceText;
    if (!merged.specSourceText && item.specSourceText) merged.specSourceText = item.specSourceText;
  }
  if (!merged.spec && merged.thicknessMm) merged.spec = `${roundDimension(merged.thicknessMm)}mm`;
  return merged;
}

function inferDimensionsFromDimensionRecords(record: DxfTextRecord, dimensions: DxfDimensionRecord[]): DimensionInference {
  if (record.x === undefined || record.y === undefined) return {};

  const candidates = dimensions
    .map((dimension) => {
      const value = dimension.value;
      if (!isUsableDimensionValue(value)) return undefined;
      const distance = distanceFromTextToDimension(record, dimension);
      if (distance === undefined || distance > MAX_DIMENSION_ASSOCIATION_DISTANCE) return undefined;
      return {
        ...dimension,
        value,
        distance
      };
    })
    .filter((candidate): candidate is DxfDimensionRecord & { value: number; distance: number } => Boolean(candidate))
    .sort((a, b) => dimensionScore(a) - dimensionScore(b));

  if (candidates.length === 0) return {};

  const horizontal = candidates.find((candidate) => candidate.orientation === "horizontal" && candidate.value > MAX_THICKNESS_MM);
  const vertical = candidates.find((candidate) => candidate.orientation === "vertical" && candidate.value > MAX_THICKNESS_MM);
  const thickness = candidates.find((candidate) => isLikelyThicknessDimensionValue(candidate.value));

  const inference: DimensionInference = {};
  const sourceParts: string[] = [];

  if (horizontal) {
    inference.lengthMm = roundDimension(horizontal.value);
    sourceParts.push(`长${formatDimensionValue(horizontal.value)}(水平标注,距${Math.round(horizontal.distance)})`);
  }
  if (vertical) {
    inference.widthMm = roundDimension(vertical.value);
    sourceParts.push(`宽${formatDimensionValue(vertical.value)}(垂直标注,距${Math.round(vertical.distance)})`);
  }
  if (thickness) {
    inference.thicknessMm = roundDimension(thickness.value);
    inference.spec = `${formatDimensionValue(thickness.value)}mm`;
    inference.specSourceText = `尺寸标注候选：厚${formatDimensionValue(thickness.value)}`;
    sourceParts.push(`厚${formatDimensionValue(thickness.value)}(尺寸标注,距${Math.round(thickness.distance)})`);
  }

  if (sourceParts.length === 0) return {};
  inference.dimensionSourceText = `尺寸标注候选：${sourceParts.join("；")}`;
  return inference;
}

function dimensionScore(candidate: DxfDimensionRecord & { value: number; distance: number }): number {
  const smallValuePenalty = candidate.value <= MAX_THICKNESS_MM ? 600 : 0;
  const largeValuePenalty = candidate.value > 3_000 ? 500 : 0;
  const layerBonus = candidate.layer?.includes("DIM") || candidate.layer?.includes("标注") ? -150 : 0;
  return candidate.distance + smallValuePenalty + largeValuePenalty + layerBonus;
}

function distanceFromTextToDimension(record: DxfTextRecord, dimension: DxfDimensionRecord): number | undefined {
  if (record.x === undefined || record.y === undefined) return undefined;
  const distances: number[] = [];
  if (
    dimension.x1 !== undefined &&
    dimension.y1 !== undefined &&
    dimension.x2 !== undefined &&
    dimension.y2 !== undefined
  ) {
    distances.push(distanceToSegment(record.x, record.y, dimension.x1, dimension.y1, dimension.x2, dimension.y2));
  }
  if (dimension.centerX !== undefined && dimension.centerY !== undefined) {
    distances.push(Math.hypot(record.x - dimension.centerX, record.y - dimension.centerY));
  }
  if (dimension.x !== undefined && dimension.y !== undefined) {
    distances.push(Math.hypot(record.x - dimension.x, record.y - dimension.y));
  }
  return distances.length > 0 ? Math.min(...distances) : undefined;
}

function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (dx === 0 && dy === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function isUsableDimensionValue(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value >= MIN_DIMENSION_VALUE_MM && value <= MAX_DIMENSION_VALUE_MM;
}

function isLikelyThicknessDimensionValue(value: number): boolean {
  const rounded = roundDimension(value);
  return COMMON_THICKNESS_VALUES_MM.some((candidate) => Math.abs(candidate - rounded) <= 0.6);
}

function roundDimension(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatDimensionValue(value: number): string {
  const rounded = roundDimension(value);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function extractMaterialDimensions(text: string): DimensionInference | undefined {
  const structured = extractStructuredDimensions(text);
  const thickness = extractThickness(text);
  const combined: DimensionInference = {
    ...structured,
    ...thickness
  };

  if (combined.lengthMm || combined.widthMm || combined.heightMm || combined.thicknessMm) {
    return combined;
  }

  return undefined;
}

function extractStructuredDimensions(text: string): DimensionInference | undefined {
  const normalized = text
    .replace(/[×Xx＊]/g, "*")
    .replace(/（/g, "(")
    .replace(/）/g, ")");

  const labelled = extractLabelledDimensions(normalized);
  if (labelled) return labelled;

  const tupleMatch = normalized.match(/(\d{2,5}(?:\.\d+)?)(?:mm|MM|㎜)?\s*\*\s*(\d{2,5}(?:\.\d+)?)(?:mm|MM|㎜)?(?:\s*\*\s*(\d{1,5}(?:\.\d+)?)(?:mm|MM|㎜)?)?/);
  if (!tupleMatch) return undefined;

  const first = normalizeDimension(tupleMatch[1]);
  const second = normalizeDimension(tupleMatch[2]);
  const third = tupleMatch[3] ? normalizeDimension(tupleMatch[3]) : undefined;
  if (!first || !second) return undefined;

  const dimensions: DimensionInference = {
    lengthMm: first,
    widthMm: second
  };

  if (third) {
    if (third <= 80 || /厚|板厚|thick/i.test(normalized)) {
      dimensions.thicknessMm = third;
      dimensions.spec = `${third}mm`;
    } else {
      dimensions.heightMm = third;
    }
  }

  return dimensions;
}

function extractLabelledDimensions(text: string): DimensionInference | undefined {
  const length = matchLabelledNumber(text, ["长", "长度", "L"]);
  const width = matchLabelledNumber(text, ["宽", "宽度", "W"]);
  const height = matchLabelledNumber(text, ["高", "高度", "H"]);
  const depth = matchLabelledNumber(text, ["深", "深度", "D"]);
  const thickness = matchLabelledNumber(text, ["厚", "厚度", "板厚", "T"]);

  const dimensions: DimensionInference = {
    lengthMm: length,
    widthMm: width,
    heightMm: height ?? depth,
    thicknessMm: thickness,
    spec: thickness ? `${thickness}mm` : undefined
  };

  return dimensions.lengthMm || dimensions.widthMm || dimensions.heightMm || dimensions.thicknessMm
    ? dimensions
    : undefined;
}

function matchLabelledNumber(text: string, labels: string[]): number | undefined {
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = text.match(new RegExp(`${escaped}[:：=]?\\s*(\\d{1,5}(?:\\.\\d+)?)(?:mm|MM|㎜)?`));
    if (!match) continue;
    const value = normalizeDimension(match[1]);
    if (value) return value;
  }
  return undefined;
}

function extractThickness(text: string): DimensionInference | undefined {
  const patterns = [
    /(?:板厚|厚度|厚)[:：]?(\d{1,3}(?:\.\d+)?)(?:mm|MM|㎜)?/,
    /(\d{1,3}(?:\.\d+)?)(?:mm|MM|㎜)(?:厚|板)?/,
    /(\d{1,3}(?:\.\d+)?)厚/
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const thicknessMm = Number(match[1]);
    if (!Number.isFinite(thicknessMm) || thicknessMm <= 0 || thicknessMm > 80) continue;
    return {
      spec: `${thicknessMm}mm`,
      thicknessMm
    };
  }

  return undefined;
}

function normalizeDimension(value: string): number | undefined {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10000) return undefined;
  return parsed;
}

function materialHintFor(name: string, kind: MaterialTakeoffKind): string {
  if (name.includes("岩板")) return "岩板";
  if (name.includes("玻璃") || name.includes("镜")) return "玻璃/镜面";
  if (name.includes("灯")) return "灯具/电气";
  if (name.includes("插座") || name.includes("电箱") || name.includes("配电箱")) return "电气配件";
  if (kind === "hardware") return "五金";
  if (kind === "accessory") return "配件";
  if (name.includes("门")) return "门板/门类";
  if (name.includes("板") || name.includes("台面")) return "板材/面材";
  return "材料待确认";
}

function nearestCabinetId(record: DxfTextRecord, locations: Array<{ cabinetId: string; x?: number; y?: number }>): string | undefined {
  if (record.x === undefined || record.y === undefined || locations.length === 0) return locations[0]?.cabinetId;
  let nearest: { cabinetId: string; distance: number } | undefined;

  for (const location of locations) {
    if (location.x === undefined || location.y === undefined) continue;
    const distance = (record.x - location.x) ** 2 + (record.y - location.y) ** 2;
    if (!nearest || distance < nearest.distance) {
      nearest = { cabinetId: location.cabinetId, distance };
    }
  }

  return nearest?.cabinetId ?? locations[0]?.cabinetId;
}

function materialCodeFor(prefix: string, name: string): string {
  return `${prefix}-${name.replace(/\s+/g, "")}`;
}

function normalizeAttrs(attrs: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(attrs).map(([key, value]) => [key.trim().toLowerCase(), value.trim()])
  );
}

function readAttr(attrs: Record<string, string>, ...keys: string[]): string {
  for (const key of keys) {
    const value = attrs[key.toLowerCase()];
    if (value) return value;
  }
  return "";
}

function missingRequired(required: readonly (readonly [string, string])[], source: string) {
  return required
    .filter(([, value]) => !value)
    .map(([field]) => errorIssue("CAD_MISSING_FIELD", `CAD 记录缺少必需字段：${field}`, source, field));
}

function positiveNumber(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function validateCadData(cabinets: Cabinet[], panels: Panel[], hardware: HardwareItem[]) {
  const issues: AppIssue[] = [];
  const cabinetIds = new Set<string>();

  for (const cabinet of cabinets) {
    if (cabinetIds.has(cabinet.cabinetId)) {
      issues.push(errorIssue("CAD_DUPLICATE_CABINET_ID", `柜体编号重复：${cabinet.cabinetId}`, "cad"));
    }
    cabinetIds.add(cabinet.cabinetId);
  }

  for (const panel of panels) {
    if (cabinetIds.size > 0 && !cabinetIds.has(panel.cabinetId)) {
      issues.push(errorIssue("CAD_PANEL_UNKNOWN_CABINET", `板件 ${panel.panelId} 引用了不存在的柜体：${panel.cabinetId}`, "cad"));
    }
  }

  for (const item of hardware) {
    if (cabinetIds.size > 0 && !cabinetIds.has(item.cabinetId)) {
      issues.push(errorIssue("CAD_HARDWARE_UNKNOWN_CABINET", `五金 ${item.hardwareCode} 引用了不存在的柜体：${item.cabinetId}`, "cad"));
    }
  }

  return issues;
}
