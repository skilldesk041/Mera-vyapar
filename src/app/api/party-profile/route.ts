import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { withFirestoreFlush } from "@/lib/db";
import {
  addPartyDocument,
  addPartyNote,
  getPartyProfile,
  togglePartyActive,
  updatePartyCreditConfig,
  type PartyType,
} from "@/lib/party-profile-service";

async function _GET(req: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const partyType = (sp.get("partyType") || "customer") as PartyType;
  const partyId = sp.get("partyId") || "";
  if (!partyId || (partyType !== "customer" && partyType !== "supplier")) {
    return NextResponse.json({ error: "Invalid partyType or partyId" }, { status: 400 });
  }
  const perm = partyType === "customer" ? "customers:view" : "suppliers:view";
  if (!assertPermission(ctx, perm)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const profile = getPartyProfile(ctx.activeBusiness.id, partyType, partyId);
  if (!profile) return NextResponse.json({ error: "Party not found" }, { status: 404 });
  return NextResponse.json({ profile });
}

async function _POST(req: NextRequest) {
  return withFirestoreFlush(async () => {
    const ctx = await getSessionContext();
    if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    try {
      const body = (await req.json()) as Record<string, unknown>;
      const action = String(body.action || "");
      const partyType = (body.partyType === "supplier" ? "supplier" : "customer") as PartyType;
      const partyId = String(body.partyId || "");
      const perm = partyType === "customer" ? "customers:manage" : "suppliers:manage";
      if (!assertPermission(ctx, perm)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      if (action === "update_credit") {
        updatePartyCreditConfig(ctx.activeBusiness.id, ctx.user.id, ctx.user.name, ctx.activeBusiness.role, {
          partyType,
          partyId,
          creditLimit: Number(body.creditLimit || 0),
          maxCreditDays: Number(body.maxCreditDays || 30),
          warningThresholdPct: Number(body.warningThresholdPct || 80),
          blockCreditSales: Boolean(body.blockCreditSales),
          paymentTerms: String(body.paymentTerms || "Net 30"),
        });
      } else if (action === "add_note") {
        addPartyNote(ctx.activeBusiness.id, ctx.user.id, ctx.user.name, {
          partyType,
          partyId,
          noteType: String(body.noteType || "note"),
          content: String(body.content || ""),
          followUpDate: body.followUpDate ? String(body.followUpDate) : undefined,
        });
      } else if (action === "add_document") {
        addPartyDocument(ctx.activeBusiness.id, ctx.user.id, {
          partyType,
          partyId,
          title: String(body.title || ""),
          docType: String(body.docType || "general"),
          fileName: String(body.fileName || ""),
          mimeType: body.mimeType ? String(body.mimeType) : undefined,
          fileSize: Number(body.fileSize || 0),
          dataUrl: body.dataUrl ? String(body.dataUrl) : undefined,
        });
      } else if (action === "toggle_active") {
        togglePartyActive(
          ctx.activeBusiness.id,
          ctx.user.id,
          ctx.user.name,
          ctx.activeBusiness.role,
          partyType,
          partyId,
          Boolean(body.isActive)
        );
      } else {
        return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
      }

      const profile = getPartyProfile(ctx.activeBusiness.id, partyType, partyId);
      return NextResponse.json({ profile });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Party profile update failed" },
        { status: 400 }
      );
    }
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
