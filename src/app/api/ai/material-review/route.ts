import { NextResponse } from "next/server";
import { reviewMaterialTakeoffWithDeepSeek } from "@/lib/ai/deepseekMaterialReview";
import { errorIssue } from "@/lib/domain/issues";
import { aiMaterialReviewRequestSchema } from "@/lib/validation/schemas";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = await request.json();
  const parsed = aiMaterialReviewRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        suggestions: [],
        errors: [
          errorIssue(
            "AI_REVIEW_REQUEST_INVALID",
            "AI 材料复核请求数据无效，请先完成 CAD 解析并保留材料清单字段。",
            "ai"
          )
        ],
        warnings: []
      },
      { status: 400 }
    );
  }

  const result = await reviewMaterialTakeoffWithDeepSeek({
    projectName: parsed.data.projectName,
    materialTakeoff: parsed.data.materialTakeoff
  });

  return NextResponse.json(result, {
    status: result.errors.length > 0 ? 400 : 200
  });
}
