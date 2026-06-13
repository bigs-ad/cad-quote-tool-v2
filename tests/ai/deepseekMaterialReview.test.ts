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
});
