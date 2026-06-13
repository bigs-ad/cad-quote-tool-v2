import { describe, expect, it, vi } from "vitest";
import { reviewMaterialTakeoffWithDeepSeek } from "@/lib/ai/deepseekMaterialReview";
import type { MaterialTakeoffItem } from "@/lib/domain/types";

const sampleMaterial: MaterialTakeoffItem = {
  id: "MTO-001",
  kind: "panel",
  name: "活动层板18mm",
  materialHint: "板材/面材",
  quantity: 1,
  unit: "pcs",
  materialStatus: "unconfirmed",
  sourceLayer: "文字",
  sourceText: "活动层板800x600x18mm",
  confidence: "medium",
  note: "从普通文字标注识别；材料和板厚需要人工确认。"
};

describe("reviewMaterialTakeoffWithDeepSeek", () => {
  it("调用 DeepSeek chat completions 并解析材料复核建议", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  suggestions: [
                    {
                      id: "MTO-001",
                      materialHint: "板材/面材",
                      spec: "18mm",
                      lengthMm: 800,
                      widthMm: 600,
                      thicknessMm: 18,
                      materialStatus: "unconfirmed",
                      confidence: "medium",
                      note: "从来源文本提取到 800x600x18mm，具体材料仍需人工确认。"
                    }
                  ]
                })
              }
            }
          ]
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" }
        }
      )
    );

    const result = await reviewMaterialTakeoffWithDeepSeek({
      projectName: "AI 复核测试",
      materialTakeoff: [sampleMaterial],
      env: {
        DEEPSEEK_API_KEY: "test-key",
        DEEPSEEK_BASE_URL: "https://api.deepseek.com",
        DEEPSEEK_MODEL: "deepseek-v4-flash"
      } as unknown as NodeJS.ProcessEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      "https://api.deepseek.com/chat/completions",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer test-key"
        })
      })
    );
    expect(result.errors).toHaveLength(0);
    expect(result.suggestions).toEqual([
      expect.objectContaining({
        id: "MTO-001",
        spec: "18mm",
        lengthMm: 800,
        widthMm: 600,
        thicknessMm: 18,
        materialStatus: "unconfirmed"
      })
    ]);
  });

  it("未配置 API key 时返回明确错误且不发起网络请求", async () => {
    const fetchImpl = vi.fn();

    const result = await reviewMaterialTakeoffWithDeepSeek({
      materialTakeoff: [sampleMaterial],
      env: {} as unknown as NodeJS.ProcessEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.errors[0]?.code).toBe("AI_API_KEY_MISSING");
  });

  it("兼容 DeepSeek 返回的嵌套 JSON、中文枚举和带单位尺寸", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: [
                  "```json",
                  JSON.stringify({
                    data: {
                      suggestions: [
                        {
                          id: "MTO-001",
                          materialHint: "板材/面材",
                          spec: "18mm",
                          lengthMm: "800mm",
                          widthMm: "600mm",
                          thicknessMm: "18mm",
                          materialStatus: "未确认",
                          confidence: "中",
                          note: "尺寸来自源文本。"
                        }
                      ]
                    }
                  }),
                  "```"
                ].join("\n")
              }
            }
          ]
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" }
        }
      )
    );

    const result = await reviewMaterialTakeoffWithDeepSeek({
      materialTakeoff: [sampleMaterial],
      env: {
        DEEPSEEK_API_KEY: "test-key"
      } as unknown as NodeJS.ProcessEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch
    });

    expect(result.errors).toHaveLength(0);
    expect(result.suggestions).toEqual([
      expect.objectContaining({
        id: "MTO-001",
        lengthMm: 800,
        widthMm: 600,
        thicknessMm: 18,
        materialStatus: "unconfirmed",
        confidence: "medium"
      })
    ]);
  });

  it("兼容 DeepSeek 直接返回建议数组", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  {
                    id: "MTO-001",
                    materialHint: "板材/面材",
                    materialStatus: "unconfirmed",
                    confidence: "high"
                  }
                ])
              }
            }
          ]
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" }
        }
      )
    );

    const result = await reviewMaterialTakeoffWithDeepSeek({
      materialTakeoff: [sampleMaterial],
      env: {
        DEEPSEEK_API_KEY: "test-key"
      } as unknown as NodeJS.ProcessEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch
    });

    expect(result.errors).toHaveLength(0);
    expect(result.suggestions).toHaveLength(1);
    expect(result.suggestions[0]?.confidence).toBe("high");
  });

  it("DeepSeek 返回可解析 JSON 但没有可用建议时降级为警告", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  message: "没有足够证据补充材料。"
                })
              }
            }
          ]
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" }
        }
      )
    );

    const result = await reviewMaterialTakeoffWithDeepSeek({
      materialTakeoff: [sampleMaterial],
      env: {
        DEEPSEEK_API_KEY: "test-key"
      } as unknown as NodeJS.ProcessEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch
    });

    expect(result.errors).toHaveLength(0);
    expect(result.warnings.some((issue) => issue.code === "AI_REVIEW_NO_USABLE_SUGGESTIONS")).toBe(true);
  });

  it("DeepSeek 返回非 JSON 内容时仍返回明确错误", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "暂时无法判断。"
              }
            }
          ]
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" }
        }
      )
    );

    const result = await reviewMaterialTakeoffWithDeepSeek({
      materialTakeoff: [sampleMaterial],
      env: {
        DEEPSEEK_API_KEY: "test-key"
      } as unknown as NodeJS.ProcessEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch
    });

    expect(result.errors[0]?.code).toBe("AI_REVIEW_INVALID_JSON");
  });
});
