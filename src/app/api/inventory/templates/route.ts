import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextRequest, NextResponse } from "next/server";
import {
  BUSINESS_NATURE_OPTIONS,
  type BusinessNatureCode,
} from "@/config/industry-templates";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { syncDbToFirestore } from "@/lib/db";
import {
  applyIndustryTemplate,
  getBusinessSetupStatus,
  previewIndustryTemplate,
  type ConflictPolicy,
} from "@/lib/industry-template-service";
import {
  listUnitConversions,
  upsertUnitConversion,
} from "@/lib/unit-conversion-service";

async function _GET(req: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const bizId = ctx.activeBusiness.id;
  const codesParam = req.nextUrl.searchParams.get("codes");
  const codes = codesParam
    ? (codesParam
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean) as BusinessNatureCode[])
    : [];

  return NextResponse.json({
    status: getBusinessSetupStatus(bizId),
    catalog: BUSINESS_NATURE_OPTIONS,
    conversions: listUnitConversions(bizId),
    preview: codes.length > 0 ? previewIndustryTemplate(bizId, codes) : null,
  });
}

async function _POST(req: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "settings:manage")) {
    return NextResponse.json(
      { error: "Forbidden: settings:manage permission required." },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json()) as {
      primaryNature?: BusinessNatureCode;
      secondaryNatures?: BusinessNatureCode[];
      tradeMode?: "retail" | "wholesale" | "both";
      conflictPolicy?: ConflictPolicy;
      markSetupCompleted?: boolean;
    };

    if (!body.primaryNature) {
      return NextResponse.json(
        { error: "Primary business nature is required." },
        { status: 400 }
      );
    }

    const result = applyIndustryTemplate(
      ctx.activeBusiness.id,
      ctx.user.id,
      ctx.user.name,
      {
        primaryNature: body.primaryNature,
        secondaryNatures: body.secondaryNatures,
        tradeMode: body.tradeMode,
        conflictPolicy: body.conflictPolicy || "skip",
        markSetupCompleted: body.markSetupCompleted !== false,
      }
    );

    await syncDbToFirestore();
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to apply template." },
      { status: 400 }
    );
  }
}

async function _PATCH(req: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "inventory:create")) {
    return NextResponse.json(
      { error: "Forbidden: inventory:create permission required." },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json()) as {
      productId?: string | null;
      fromUnit: string;
      toUnit: string;
      factor: number;
      roundingMode?: "round" | "ceil" | "floor";
    };

    const id = upsertUnitConversion(ctx.activeBusiness.id, body);
    await syncDbToFirestore();
    return NextResponse.json({
      success: true,
      id,
      conversions: listUnitConversions(ctx.activeBusiness.id),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save conversion." },
      { status: 400 }
    );
  }
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
export const PATCH = withTelemetry(_PATCH);
