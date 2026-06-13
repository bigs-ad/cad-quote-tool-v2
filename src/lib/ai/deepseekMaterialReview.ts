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

const aiSuggestionSchema = z.object({
  id: z.string().trim().min(1),
  materialHint: z.string().trim().optional(),
  spec: z.string().trim().optional(),
  lengthMm: z.coerce.number().positive().max(10000).optional(),
  widthMm: z.coerce.number().positive().max(10000).optional(),
  heightMm: z.coerce.number().positive().max(10000).optional(),
  thicknessMm: z.coerce.number().positive().max(80).optional(),
  materialStatus: z.enum(["matched", "unconfirmed", "not_required"]).optional(),
  confidence: z.enum(["high", "medium", "low"]).optional(),
  note: z.string().trim().optional()
});

const aiResponseSchema = z.object({
  suggestions: z.array(aiSuggestionSchema)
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

    const parsedJson = parseJsonContent(content);
    const parsed = aiResponseSchema.safeParse(parsedJson);
    if (!parsed.success) {
      return {
        suggestions: [],
        warnings,
        errors: [errorIssue("AI_REVIEW_INVALID_JSON", "DeepSeek 返回的材料复核结果不符合 JSON 结构。", "ai")],
        model
      };
    }

    const itemIds = new Set(reviewItems.map((item) => item.id));
    const suggestions = parsed.data.suggestions
      .filter((suggestion) => itemIds.has(suggestion.id))
      .map((suggestion) => normalizeSuggestion(suggestion));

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
    "返回严格 JSON：{\"suggestions\":[{\"id\":\"...\",\"materialHint\":\"...\",\"spec\":\"18mm\",\"lengthMm\":800,\"widthMm\":600,\"heightMm\":2400,\"thicknessMm\":18,\"materialStatus\":\"unconfirmed\",\"confidence\":\"medium\",\"note\":\"...\"}]}。"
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
  try {
    return JSON.parse(content);
  } catch {
    const start = content.indexOf("{");
    const end = content.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(content.slice(start, end + 1));
    }
    throw new Error("AI response is not JSON");
  }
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
