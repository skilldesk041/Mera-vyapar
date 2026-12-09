import { withTelemetry } from "@/lib/telemetry/with-telemetry";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { assertPermission, getSessionContext } from "@/lib/auth";
import { getDb, withFirestoreFlush } from "@/lib/db";
import {
  listUnitConversions,
  validateUnitCompatibility,
} from "@/lib/unit-conversion-service";

const DEFAULT_UNITS = [
  { name: "Pieces", short_name: "pcs" },
  { name: "Kilograms", short_name: "kg" },
  { name: "Grams", short_name: "g" },
  { name: "Litres", short_name: "ltr" },
  { name: "Millilitres", short_name: "ml" },
  { name: "Boxes", short_name: "box" },
  { name: "Packs", short_name: "pack" },
  { name: "Dozen", short_name: "dozen" },
  { name: "Metres", short_name: "mtr" },
];

const DEFAULT_GROUPS = [
  "General",
  "Grocery",
  "Electronics",
  "Stationery",
  "Personal Care",
  "Beverages",
  "Hardware",
];

const DEFAULT_CATEGORIES = [
  "Standard",
  "Fast Moving",
  "Premium",
  "Finished Goods",
  "Raw Material",
  "Seasonal",
];

function ensureMasters(businessId: string) {
  const db = getDb();
  const unitCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM inventory_units WHERE business_id = ?")
      .get(businessId) as { c: number }
  ).c;
  if (unitCount === 0) {
    const ins = db.prepare(
      "INSERT OR IGNORE INTO inventory_units (id, business_id, name, short_name) VALUES (?, ?, ?, ?)"
    );
    for (const u of DEFAULT_UNITS) {
      ins.run(`unit_${crypto.randomUUID()}`, businessId, u.name, u.short_name);
    }
  }

  const grpCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM stock_groups WHERE business_id = ?")
      .get(businessId) as { c: number }
  ).c;
  if (grpCount === 0) {
    const ins = db.prepare(
      "INSERT OR IGNORE INTO stock_groups (id, business_id, name) VALUES (?, ?, ?)"
    );
    for (const g of DEFAULT_GROUPS) {
      ins.run(`sgrp_${crypto.randomUUID()}`, businessId, g);
    }
  }

  const catCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM stock_categories WHERE business_id = ?")
      .get(businessId) as { c: number }
  ).c;
  if (catCount === 0) {
    const ins = db.prepare(
      "INSERT OR IGNORE INTO stock_categories (id, business_id, name) VALUES (?, ?, ?)"
    );
    for (const c of DEFAULT_CATEGORIES) {
      ins.run(`scat_${crypto.randomUUID()}`, businessId, c);
    }
  }
}

function fetchAllMasters(businessId: string) {
  const db = getDb();
  const units = db
    .prepare(
      `SELECT u.*,
              (SELECT COUNT(*) FROM products p
               WHERE p.business_id = u.business_id AND p.is_active = 1
                 AND (LOWER(p.unit) = LOWER(u.short_name) OR LOWER(COALESCE(p.base_unit, '')) = LOWER(u.short_name))) as product_count
       FROM inventory_units u
       WHERE u.business_id = ? AND u.is_active = 1
       ORDER BY u.name ASC`
    )
    .all(businessId) as Array<Record<string, unknown>>;
  const groups = db
    .prepare(
      `SELECT g.*, pgrp.name as parent_name,
              (SELECT COUNT(*) FROM products p
               WHERE p.business_id = g.business_id AND p.is_active = 1
                 AND LOWER(COALESCE(p.category, '')) = LOWER(g.name)) as product_count
       FROM stock_groups g
       LEFT JOIN stock_groups pgrp ON pgrp.id = g.parent_group_id
       WHERE g.business_id = ? AND g.is_active = 1
       ORDER BY COALESCE(pgrp.name, g.name) ASC, g.name ASC`
    )
    .all(businessId) as Array<Record<string, unknown>>;
  const categories = db
    .prepare(
      `SELECT c.*,
              (SELECT COUNT(*) FROM products p
               WHERE p.business_id = c.business_id AND p.is_active = 1
                 AND LOWER(COALESCE(p.category, '')) = LOWER(c.name)) as product_count
       FROM stock_categories c
       WHERE c.business_id = ? AND c.is_active = 1
       ORDER BY c.name ASC`
    )
    .all(businessId) as Array<Record<string, unknown>>;

  return {
    units: units.map((u) => ({ ...u })),
    groups: groups.map((g) => ({ ...g })),
    categories: categories.map((c) => ({ ...c })),
    conversions: listUnitConversions(businessId),
  };
}

async function _GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!assertPermission(ctx, "inventory:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  ensureMasters(ctx.activeBusiness.id);
  return NextResponse.json(fetchAllMasters(ctx.activeBusiness.id), {
    headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },
  });
}

async function _POST(request: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (
    !assertPermission(ctx, "inventory:manage") &&
    !assertPermission(ctx, "inventory:create")
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const bizId = ctx.activeBusiness.id;
    ensureMasters(bizId);
    const db = getDb();
    const body = (await request.json()) as {
      kind: "unit" | "group" | "category";
      name: string;
      shortName?: string;
      description?: string;
      parentGroupId?: string | null;
      classificationType?: string;
      measurementType?: string;
      decimalPlaces?: number;
      baseUnitCode?: string | null;
      conversionFactor?: number;
    };

    const trimmedName = body.name?.trim();
    if (!trimmedName) {
      return NextResponse.json({ error: "Name is required." }, { status: 400 });
    }

    if (body.kind === "unit") {
      const shortName = (body.shortName?.trim() || trimmedName).toLowerCase();
      const measurementType = body.measurementType?.trim() || "count";
      const decimalPlaces = Math.max(0, Math.min(4, Number(body.decimalPlaces ?? 0)));
      const baseUnitCode = body.baseUnitCode?.trim()?.toLowerCase() || null;
      const conversionFactor = Math.max(0.0001, Number(body.conversionFactor ?? 1));

      if (baseUnitCode && baseUnitCode !== shortName) {
        const baseRow = db
          .prepare(
            "SELECT measurement_type FROM inventory_units WHERE business_id = ? AND LOWER(short_name) = ? AND is_active = 1"
          )
          .get(bizId, baseUnitCode) as { measurement_type?: string } | undefined;
        if (baseRow?.measurement_type) {
          const compat = validateUnitCompatibility(
            measurementType,
            baseRow.measurement_type,
            false
          );
          if (!compat.valid) {
            return NextResponse.json({ error: compat.reason }, { status: 400 });
          }
        }
      }

      const existing = db
        .prepare(
          "SELECT id, is_active FROM inventory_units WHERE business_id = ? AND LOWER(short_name) = LOWER(?)"
        )
        .get(bizId, shortName) as { id: string; is_active: number } | undefined;

      if (existing) {
        if (existing.is_active === 1) {
          return NextResponse.json(
            { error: `Unit symbol "${shortName}" already exists.` },
            { status: 400 }
          );
        }
        db.prepare(
          `UPDATE inventory_units
           SET name = ?, measurement_type = ?, decimal_places = ?, base_unit_code = ?, conversion_factor = ?, is_active = 1
           WHERE id = ?`
        ).run(trimmedName, measurementType, decimalPlaces, baseUnitCode, conversionFactor, existing.id);
      } else {
        db.prepare(
          `INSERT INTO inventory_units (
             id, business_id, name, short_name, decimal_places, measurement_type, base_unit_code, conversion_factor, is_active
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
        ).run(
          `unit_${crypto.randomUUID()}`,
          bizId,
          trimmedName,
          shortName,
          decimalPlaces,
          measurementType,
          baseUnitCode,
          conversionFactor
        );
      }
    } else if (body.kind === "group") {
      const parentId = body.parentGroupId?.trim() || null;
      if (parentId) {
        const parentRow = db
          .prepare("SELECT id FROM stock_groups WHERE id = ? AND business_id = ?")
          .get(parentId, bizId);
        if (!parentRow) {
          return NextResponse.json({ error: "Parent group not found." }, { status: 400 });
        }
      }
      const existing = db
        .prepare(
          "SELECT id, is_active FROM stock_groups WHERE business_id = ? AND LOWER(name) = LOWER(?)"
        )
        .get(bizId, trimmedName) as { id: string; is_active: number } | undefined;

      if (existing) {
        if (existing.is_active === 1) {
          return NextResponse.json(
            { error: `Stock Group "${trimmedName}" already exists.` },
            { status: 400 }
          );
        }
        db.prepare(
          "UPDATE stock_groups SET description = ?, parent_group_id = ?, is_active = 1 WHERE id = ?"
        ).run(body.description?.trim() || null, parentId, existing.id);
      } else {
        db.prepare(
          "INSERT INTO stock_groups (id, business_id, name, description, parent_group_id, is_active) VALUES (?, ?, ?, ?, ?, 1)"
        ).run(
          `sgrp_${crypto.randomUUID()}`,
          bizId,
          trimmedName,
          body.description?.trim() || null,
          parentId
        );
      }
    } else if (body.kind === "category") {
      const classificationType = body.classificationType?.trim() || "general";
      const existing = db
        .prepare(
          "SELECT id, is_active FROM stock_categories WHERE business_id = ? AND LOWER(name) = LOWER(?)"
        )
        .get(bizId, trimmedName) as { id: string; is_active: number } | undefined;

      if (existing) {
        if (existing.is_active === 1) {
          return NextResponse.json(
            { error: `Stock Category "${trimmedName}" already exists.` },
            { status: 400 }
          );
        }
        db.prepare(
          "UPDATE stock_categories SET description = ?, classification_type = ?, is_active = 1 WHERE id = ?"
        ).run(body.description?.trim() || null, classificationType, existing.id);
      } else {
        db.prepare(
          "INSERT INTO stock_categories (id, business_id, name, description, classification_type, is_active) VALUES (?, ?, ?, ?, ?, 1)"
        ).run(
          `scat_${crypto.randomUUID()}`,
          bizId,
          trimmedName,
          body.description?.trim() || null,
          classificationType
        );
      }
    } else {
      return NextResponse.json({ error: "Invalid kind" }, { status: 400 });
    }

    return NextResponse.json(fetchAllMasters(bizId));
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save master." },
      { status: 500 }
    );
  }
  });
}

async function _DELETE(request: NextRequest) {
  return withFirestoreFlush(async () => {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (
    !assertPermission(ctx, "inventory:manage") &&
    !assertPermission(ctx, "inventory:delete")
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  const kind = searchParams.get("kind");
  if (!id || !kind) {
    return NextResponse.json({ error: "Missing id or kind" }, { status: 400 });
  }

  const db = getDb();
  const bizId = ctx.activeBusiness.id;
  const table =
    kind === "unit"
      ? "inventory_units"
      : kind === "group"
        ? "stock_groups"
        : kind === "category"
          ? "stock_categories"
          : null;

  if (!table) {
    return NextResponse.json({ error: "Invalid kind" }, { status: 400 });
  }

  if (kind === "group") {
    const grp = db
      .prepare("SELECT name FROM stock_groups WHERE id = ? AND business_id = ?")
      .get(id, bizId) as { name: string } | undefined;
    if (grp) {
      const childCount = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM stock_groups WHERE parent_group_id = ? AND business_id = ? AND is_active = 1"
          )
          .get(id, bizId) as { c: number }
      ).c;
      if (childCount > 0) {
        return NextResponse.json(
          { error: `Cannot delete "${grp.name}": ${childCount} subgroup(s) depend on it.` },
          { status: 400 }
        );
      }
      const prodCount = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM products WHERE business_id = ? AND is_active = 1 AND LOWER(COALESCE(category, '')) = LOWER(?)"
          )
          .get(bizId, grp.name) as { c: number }
      ).c;
      if (prodCount > 0) {
        return NextResponse.json(
          { error: `Cannot delete "${grp.name}": referenced by ${prodCount} active product(s).` },
          { status: 400 }
        );
      }
    }
  } else if (kind === "category") {
    const cat = db
      .prepare("SELECT name FROM stock_categories WHERE id = ? AND business_id = ?")
      .get(id, bizId) as { name: string } | undefined;
    if (cat) {
      const prodCount = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM products WHERE business_id = ? AND is_active = 1 AND LOWER(COALESCE(category, '')) = LOWER(?)"
          )
          .get(bizId, cat.name) as { c: number }
      ).c;
      if (prodCount > 0) {
        return NextResponse.json(
          { error: `Cannot delete "${cat.name}": referenced by ${prodCount} active product(s).` },
          { status: 400 }
        );
      }
    }
  } else if (kind === "unit") {
    const unit = db
      .prepare("SELECT short_name FROM inventory_units WHERE id = ? AND business_id = ?")
      .get(id, bizId) as { short_name: string } | undefined;
    if (unit) {
      const prodCount = (
        db
          .prepare(
            `SELECT COUNT(*) as c FROM products
             WHERE business_id = ? AND is_active = 1
               AND (LOWER(unit) = LOWER(?) OR LOWER(COALESCE(base_unit, '')) = LOWER(?) OR LOWER(COALESCE(purchase_unit, '')) = LOWER(?) OR LOWER(COALESCE(sales_unit, '')) = LOWER(?))`
          )
          .get(bizId, unit.short_name, unit.short_name, unit.short_name, unit.short_name) as {
          c: number;
        }
      ).c;
      if (prodCount > 0) {
        return NextResponse.json(
          {
            error: `Cannot delete unit "${unit.short_name}": referenced by ${prodCount} active product(s).`,
          },
          { status: 400 }
        );
      }
    }
  }

  db.prepare(`UPDATE ${table} SET is_active = 0 WHERE id = ? AND business_id = ?`).run(
    id,
    bizId
  );

  return NextResponse.json(fetchAllMasters(bizId));
  });
}

export const GET = withTelemetry(_GET);
export const POST = withTelemetry(_POST);
export const DELETE = withTelemetry(_DELETE);
