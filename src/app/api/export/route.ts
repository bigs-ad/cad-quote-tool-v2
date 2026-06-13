import { NextResponse } from "next/server";
import { buildQuoteWorkbookBuffer } from "@/lib/export/exportExcel";
import { exportRequestSchema } from "@/lib/validation/schemas";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = await request.json();
  const parsed = exportRequestSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        errors: parsed.error.issues.map((issue) => ({
          severity: "error",
          code: "EXPORT_REQUEST_INVALID",
          message: issue.message,
          field: issue.path.join(".")
        }))
      },
      { status: 400 }
    );
  }

  const buffer = await buildQuoteWorkbookBuffer(parsed.data);

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="cad-quote-${Date.now()}.xlsx"`
    }
  });
}
