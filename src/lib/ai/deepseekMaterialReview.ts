import { z } from "zod";
import { errorIssue, warningIssue } from "@/lib/domain/issues";
import type { AppIssue, MaterialTakeoffItem, MaterialStatus } from "@/lib/domain/types";

export interface AiMaterialReviewInput {
  projectName?: string;
  materialTakeoff: MaterialTakeoffItem[];
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}

export interface AiMaterialSuggestion {
  id: string;
  materialHint?: string;
  spec?: string;
  lengthMm?: number;
  widthMm?: number;
  heightMm?: number;
  thicknessMm?: number;
  materialStatus?: MaterialStatus;
  confidence?: MaterialTakeoffItem["confidence"];
  note?: string;
}

export interface AiMaterialReviewResult {
  suggestions: AiMaterialSuggestion[];
  warnings: AppIssue[];
  errors: AppIssue[];
  model?: string;
}

const DEFAULT_BASE_URL = "https://api.deepseek.com";
const DEFAULT_MODEL = "deepseek-v4-flash";
const MAX_REVIEW_ITEMS = 200;

const optionalTextSchema = z.preprocess(normalizeOptionalTextValue, z.string().optional());
const optionalDimensionSchema = (max: number) =>
  z.preprocess((value) => normalizeOptionalPositiveNumberValue(value, max), z.number().positive().max(max).optional());

const aiSuggestionSchema = z.object({
  id: z.preprocess(normalizeRequiredTextValue, z.string().trim().min(1)),
  materialHint: optionalTextSchema,
  spec: optionalTextSchema,
  lengthMm: optionalDimensionSchema(10000),
  widthMm: optionalDimensionSchema(10000),
  heightMm: optionalDimensionSchema(10000),
  thicknessMm: optionalDimensionSchema(80),
  materialStatus: z.preprocess(normalizeMaterialStatusValue, z.enum(["matched", "unconfirmed", "not_required"]).optional()),
  confidence: z.preprocess(normalizeConfidenceValue, z.enum(["high", "medium", "low"]).optional()),
  note: optionalTextSchema
});

type DeepSeekChatResponse = {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
};

export async function reviewMaterialTakeoffWithDeepSeek(input: AiMaterialReviewInput): Promise<AiMaterialReviewResult> {
  const env = input.env ?? process.env;
  const apiKey = env.DEEPSEEK_API_KEY?.trim();
  const model = env.DEEPSEEK_MODEL?.trim() || DEFAULT_MODEL;
  const baseUrl = stripTrailingSlash(env.DEEPSEEK_BASE_URL?.trim() || DEFAULT_BASE_URL);
  const fetcher = input.fetchImpl ?? fetch;

  if (!apiKey) {
    return {
      suggestions: [],
      warnings: [],
      errors: [errorIssue("AI_API_KEY_MISSING", "未配置 DEEPSEEK_API_KEY，无法执行 AI 材料复核。", "ai")]
    };
  }

  const reviewItems = input.materialTakeoff.slice(0, MAX_REVIEW_ITEMS);
  const warnings: AppIssue[] = [];
  if (input.materialTakeoff.length > MAX_REVIEW_ITEMS) {
    warnings.push(
      warningIssue(
        "AI_REVIEW_ITEM_LIMIT",
        `AI 复核最多处理前 ${MAX_REVIEW_ITEMS} 条材料清单，其余条目保持原样。`,
        "ai"
      )
    );
  }

  try {
    const response = await fetcher(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content: buildSystemPrompt()
          },
          {
            role: "user",
            content: JSON.stringify({
              projectName: input.projectName ?? "",
              items: reviewItems.map(compactMaterialItem)
            })
          }
        ],
        response_format: { type: "json_object" },
        thinking: { type: "disabled" },
        temperature: 0,
        max_tokens: 4096,
        stream: false
      })
    });

    if (!response.ok) {
      const detail = await response.text();
      return {
        suggestions: [],
        warnings,
        errors: [
          errorIssue(
            "AI_REVIEW_REQUEST_FAILED",
            `DeepSeek 复核请求失败：HTTP ${response.status}${detail ? `，${truncate(detail, 160)}` : ""}`,
            "ai"
          )
        ],
        model
      };
    }

    const data = (await response.json()) as DeepSeekChatResponse;
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      return {
        suggestions: [],
        warnings,
        errors: [errorIssue("AI_REVIEW_EMPTY_RESPONSE", "DeepSeek 未返回可解析的材料复核结果。", "ai")],
        model
      };
    }

    let parsedJson: unknown;
    try {
      parsedJson = parseJsonContent(content);
    } catch {
      return {
        suggestions: [],
        warnings,
        errors: [errorIssue("AI_REVIEW_INVALID_JSON", "DeepSeek 返回的材料复核结果不符合 JSON 结构。", "ai")],
        model
      };
    }

    const candidateSuggestions = extractSuggestionCandidates(parsedJson);
    if (!candidateSuggestions || candidateSuggestions.length === 0) {
      return {
        suggestions: [],
        warnings: [
          ...warnings,
          warningIssue(
            "AI_REVIEW_NO_USABLE_SUGGESTIONS",
            "DeepSeek 返回了 JSON，但没有找到可合并的材料建议；材料清单保持原样。",
            "ai"
          )
        ],
        errors: [],
        model
      };
    }

    const parsedSuggestions = parseSuggestionCandidates(candidateSuggestions, warnings);
    const itemIds = new Set(reviewItems.map((item) => item.id));
    const suggestions = parsedSuggestions
      .filter((suggestion) => itemIds.has(suggestion.id))
      .map((suggestion) => normalizeSuggestion(suggestion));
    const unmatchedCount = parsedSuggestions.length - suggestions.length;

    if (parsedSuggestions.length === 0) {
      warnings.push(
        warningIssue(
          "AI_REVIEW_NO_USABLE_SUGGESTIONS",
          "DeepSeek 返回的材料建议字段不完整，无法合并到当前材料清单；材料清单保持原样。",
          "ai"
        )
      );
    } else if (unmatchedCount > 0) {
      warnings.push(
        warningIssue(
          "AI_REVIEW_UNMATCHED_SUGGESTIONS",
          `DeepSeek 返回的 ${unmatchedCount} 条材料建议没有匹配当前材料 ID，已忽略。`,
          "ai"
        )
      );
    }

    return {
      suggestions,
      warnings,
      errors: [],
      model
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "未知错误";
    return {
      suggestions: [],
      warnings,
      errors: [errorIssue("AI_REVIEW_REQUEST_FAILED", `DeepSeek 复核请求失败：${message}`, "ai")],
      model
    };
  }
}

function buildSystemPrompt(): string {
  return [
    "你是全屋定制柜体材料清单复核助手，只能基于输入 JSON 中的名称、来源文本、图层、规格来源和现有字段给出建议。",
    "目标是补充或修正 materialHint、spec、lengthMm、widthMm、heightMm、thicknessMm、materialStatus、confidence、note。",
    "不要编造品牌、花色、材料编码、数量、柜体归属、长宽高厚或图纸中没有证据的材料。",
    "只有来源文本中明确出现长、宽、高、深、厚、L、W、H、D、T 或 800x600x18 这类尺寸表达时，才允许输出尺寸字段。",
    "没有明确材料或规格证据时，materialStatus 保持 unconfirmed，并在 note 中说明需要人工确认。",
    "只有输入中已有明确 materialCode 或来源文本能直接证明材料匹配时，才允许 materialStatus 为 matched。",
    "只返回 JSON 对象，不要 Markdown 代码块，不要解释性文字。",
    "顶层必须是 suggestions 数组；suggestions[].id 必须来自输入 items[].id。",
    "materialStatus 只能是 matched、unconfirmed、not_required；confidence 只能是 high、medium、low。",
    "返回格式：{\"suggestions\":[{\"id\":\"...\",\"materialHint\":\"...\",\"spec\":\"18mm\",\"lengthMm\":800,\"widthMm\":600,\"heightMm\":2400,\"thicknessMm\":18,\"materialStatus\":\"unconfirmed\",\"confidence\":\"medium\",\"note\":\"...\"}]}。"
  ].join("\n");
}

function compactMaterialItem(item: MaterialTakeoffItem) {
  return {
    id: item.id,
    kind: item.kind,
    name: item.name,
    materialHint: item.materialHint ?? "",
    materialCode: item.materialCode ?? "",
    cabinetId: item.cabinetId ?? "",
    quantity: item.quantity,
    unit: item.unit,
    spec: item.spec ?? "",
    lengthMm: item.lengthMm ?? "",
    widthMm: item.widthMm ?? "",
    heightMm: item.heightMm ?? "",
    thicknessMm: item.thicknessMm ?? "",
    materialStatus: item.materialStatus,
    sourceLayer: item.sourceLayer ?? "",
    sourceText: item.sourceText ?? "",
    dimensionSourceText: item.dimensionSourceText ?? "",
    specSourceText: item.specSourceText ?? "",
    confidence: item.confidence,
    note: item.note ?? ""
  };
}

function parseSuggestionCandidates(candidates: unknown[], warnings: AppIssue[]): Array<z.infer<typeof aiSuggestionSchema>> {
  const suggestions: Array<z.infer<typeof aiSuggestionSchema>> = [];
  let rejectedCount = 0;

  for (const candidate of candidates) {
    const parsed = aiSuggestionSchema.safeParse(candidate);
    if (parsed.success) {
      suggestions.push(parsed.data);
    } else {
      rejectedCount += 1;
    }
  }

  if (rejectedCount > 0) {
    warnings.push(
      warningIssue(
        "AI_REVIEW_DROPPED_INVALID_SUGGESTIONS",
        `DeepSeek 返回的 ${rejectedCount} 条材料建议字段不完整或格式不支持，已忽略。`,
        "ai"
      )
    );
  }

  return suggestions;
}

function normalizeSuggestion(suggestion: z.infer<typeof aiSuggestionSchema>): AiMaterialSuggestion {
  return {
    id: suggestion.id,
    materialHint: emptyToUndefined(suggestion.materialHint),
    spec: emptyToUndefined(suggestion.spec),
    lengthMm: suggestion.lengthMm,
    widthMm: suggestion.widthMm,
    heightMm: suggestion.heightMm,
    thicknessMm: suggestion.thicknessMm,
    materialStatus: suggestion.materialStatus,
    confidence: suggestion.confidence,
    note: emptyToUndefined(suggestion.note)
  };
}

function parseJsonContent(content: string): unknown {
  const trimmed = stripMarkdownFence(content.trim());
  try {
    return JSON.parse(trimmed);
  } catch {
    const jsonSlice = extractJsonSlice(trimmed);
    if (jsonSlice) {
      return JSON.parse(jsonSlice);
    }
    throw new Error("AI response is not JSON");
  }
}

function extractSuggestionCandidates(value: unknown): unknown[] | undefined {
  return findSuggestionArray(value, 0);
}

function findSuggestionArray(value: unknown, depth: number): unknown[] | undefined {
  if (depth > 4) return undefined;
  if (Array.isArray(value)) return value;
  if (!isRecord(value)) return undefined;

  const directKeys = ["suggestions", "materials", "materialSuggestions", "material_takeoff", "items"];
  for (const key of directKeys) {
    const directValue = value[key];
    if (Array.isArray(directValue)) return directValue;
  }

  if ("id" in value) return [value];

  const nestedKeys = ["data", "result", "results", "response", "output"];
  for (const key of nestedKeys) {
    const nested = findSuggestionArray(value[key], depth + 1);
    if (nested) return nested;
  }

  return undefined;
}

function stripMarkdownFence(content: string): string {
  const fence = content.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fence ? fence[1].trim() : content;
}

function extractJsonSlice(content: string): string | undefined {
  for (let index = 0; index < content.length; index += 1) {
    const char = content[index];
    if (char !== "{" && char !== "[") continue;

    const slice = readBalancedJsonSlice(content, index);
    if (!slice) continue;

    try {
      JSON.parse(slice);
      return slice;
    } catch {
      continue;
    }
  }

  return undefined;
}

function readBalancedJsonSlice(content: string, start: number): string | undefined {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;

  for (let index = start; index < content.length; index += 1) {
    const char = content[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === "\"") {
        inString = false;
      }
      continue;
    }

    if (char === "\"") {
      inString = true;
      continue;
    }

    if (char === "{") {
      stack.push("}");
      continue;
    }

    if (char === "[") {
      stack.push("]");
      continue;
    }

    if (char === "}" || char === "]") {
      const expected = stack.pop();
      if (expected !== char) return undefined;
      if (stack.length === 0) return content.slice(start, index + 1);
    }
  }

  return undefined;
}

function normalizeRequiredTextValue(value: unknown): unknown {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") return value.trim();
  return value;
}

function normalizeOptionalTextValue(value: unknown): unknown {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return undefined;

  const trimmed = value.trim();
  if (!trimmed || ["null", "undefined", "无", "未知", "不详", "不确定"].includes(trimmed.toLowerCase())) {
    return undefined;
  }
  return trimmed;
}

function normalizeOptionalPositiveNumberValue(value: unknown, max: number): unknown {
  const numericValue = parseOptionalNumber(value);
  if (numericValue === undefined || numericValue <= 0 || numericValue > max) return undefined;
  return numericValue;
}

function parseOptionalNumber(value: unknown): number | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string") return undefined;

  const trimmed = value.trim().replace(/,/g, "");
  if (!trimmed) return undefined;

  const exact = Number(trimmed);
  if (Number.isFinite(exact)) return exact;

  const matched = trimmed.match(/-?\d+(?:\.\d+)?/);
  if (!matched) return undefined;

  const numericValue = Number(matched[0]);
  return Number.isFinite(numericValue) ? numericValue : undefined;
}

function normalizeMaterialStatusValue(value: unknown): unknown {
  const normalized = normalizeEnumToken(value);
  if (!normalized) return undefined;

  const statusMap: Record<string, MaterialStatus> = {
    matched: "matched",
    match: "matched",
    confirmed: "matched",
    yes: "matched",
    true: "matched",
    "已匹配": "matched",
    "匹配": "matched",
    "确认": "matched",
    unconfirmed: "unconfirmed",
    uncertain: "unconfirmed",
    unknown: "unconfirmed",
    pending: "unconfirmed",
    "未确认": "unconfirmed",
    "待确认": "unconfirmed",
    "不确定": "unconfirmed",
    "未知": "unconfirmed",
    not_required: "not_required",
    none: "not_required",
    no: "not_required",
    false: "not_required",
    "无需": "not_required",
    "不需要": "not_required",
    "不适用": "not_required"
  };

  return statusMap[normalized] ?? undefined;
}

function normalizeConfidenceValue(value: unknown): unknown {
  const normalized = normalizeEnumToken(value);
  if (!normalized) return undefined;

  const confidenceMap: Record<string, MaterialTakeoffItem["confidence"]> = {
    high: "high",
    sure: "high",
    confident: "high",
    "高": "high",
    "较高": "high",
    "确定": "high",
    medium: "medium",
    mid: "medium",
    moderate: "medium",
    "中": "medium",
    "中等": "medium",
    "一般": "medium",
    low: "low",
    weak: "low",
    unsure: "low",
    "低": "low",
    "较低": "low",
    "不确定": "low"
  };

  return confidenceMap[normalized] ?? undefined;
}

function normalizeEnumToken(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "boolean") return String(value);
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.toLowerCase().replace(/[\s-]+/g, "_");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function emptyToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function truncate(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value;
}
