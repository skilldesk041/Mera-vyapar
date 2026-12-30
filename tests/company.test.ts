import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, describe, it } from "node:test";
import { getDb } from "../src/lib/db";
import { hasPermission } from "../src/lib/permissions";
import { createProduct } from "../src/lib/inventory-service";
import {
  adjustWarehouseStock,
  approveAndDispatchTransfer,
  authenticateCompanyAdmin,
  authenticateCompanyShop,
  createCompanyBranch,
  createStockTransfer,
  getCentralInventory,
  getCompanyOverview,
  listCompanyBranches,
  listStockTransfers,
  receiveStockTransfer,
  registerCompany,
  toggleBranchAccess,
} from "../src/lib/company-service";

describe("Mera Vyapar Merchant Admin & Multi-Shop Ecosystem", () => {
  const db = getDb();
  const suffix = crypto.randomUUID().slice(0, 8);
  const adminEmail = `admin.${suffix}@factorytest.in`;
  const indepBizId = `biz_indep_${suffix}`;

  let companyId = "";
  let companyCode = "";
  let adminUserId = "";
  let warehouseId = "";
  let branch1Id = "";
  let branch1ShopBizId = "";
  let branch1EmpId = "";
  let branch2ShopBizId = "";
  let productId = "";
  let transferId = "";
  let transferItemId = "";

  after(() => {
    const bizIds = [companyId, branch1ShopBizId, branch2ShopBizId, indepBizId].filter(Boolean);
    for (const bid of bizIds) {
      db.prepare(
        "DELETE FROM stock_transfer_items WHERE transfer_id IN (SELECT id FROM stock_transfers WHERE company_business_id = ?)"
      ).run(bid);
      db.prepare("DELETE FROM stock_transfers WHERE company_business_id = ?").run(bid);
      db.prepare("DELETE FROM warehouse_stock WHERE company_business_id = ?").run(bid);
      db.prepare("DELETE FROM company_shop_credentials WHERE company_business_id = ?").run(bid);
      db.prepare(
        "DELETE FROM company_branches WHERE company_business_id = ? OR shop_business_id = ?"
      ).run(bid, bid);
      db.prepare("DELETE FROM warehouses WHERE company_business_id = ?").run(bid);
      db.prepare("DELETE FROM products WHERE business_id = ?").run(bid);
      db.prepare("DELETE FROM audit_logs WHERE business_id = ?").run(bid);
      db.prepare("DELETE FROM sessions WHERE active_business_id = ?").run(bid);
      db.prepare("DELETE FROM business_members WHERE business_id = ?").run(bid);
      db.prepare("DELETE FROM businesses WHERE id = ?").run(bid);
    }
    if (adminUserId) {
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(adminUserId);
      db.prepare("DELETE FROM users WHERE id = ?").run(adminUserId);
    }
  });

  it("registers a new factory/company with primary warehouse and company code", () => {
    const reg = registerCompany({
      companyName: `Test Precision Works ${suffix}`,
      businessType: "manufacturer",
      ownerName: "Vikram Patel",
      email: adminEmail,
      adminName: "Vikram Patel",
      adminEmail,
      password: "Password@123",
      state: "Maharashtra",
      pincode: "411001",
      primaryWarehouseName: "Pune Factory Warehouse",
    });

    companyId = reg.companyId;
    companyCode = reg.companyCode;
    adminUserId = reg.userId;
    warehouseId = reg.warehouseId;

    assert.ok(companyId.startsWith("biz_"));
    assert.ok(companyCode.startsWith("CMP-"));
    assert.ok(warehouseId.startsWith("wh_"));
    assert.ok(reg.sessionId);

    const login = authenticateCompanyAdmin({
      companyCode,
      adminIdOrEmail: adminEmail,
      password: "Password@123",
    });
    assert.equal(login.companyId, companyId);
    assert.equal(login.redirectTo, "/company");

    assert.throws(() => {
      authenticateCompanyAdmin({
        companyCode,
        adminIdOrEmail: adminEmail,
        password: "WrongPassword",
      });
    }, /Invalid/);
  });

  it("creates branch shops with unique per-shop credentials and enforces access revocation", () => {
    const b1 = createCompanyBranch(companyId, adminUserId, "Vikram Patel", "owner", {
      shopName: "Pune City Showroom",
      shopCode: `SHP1-${suffix}`,
      branchManager: "Amit Joshi",
      city: "Pune",
      state: "Maharashtra",
      assignedWarehouseId: warehouseId,
      employeeId: "PUNE" + crypto.randomInt(1000, 10000),
      password: "Shop1@Password",
    });

    branch1Id = b1.branchId;
    branch1ShopBizId = b1.shopBusinessId;
    branch1EmpId = b1.employeeId;

    const b2 = createCompanyBranch(companyId, adminUserId, "Vikram Patel", "owner", {
      shopName: "Mumbai Retail Outlet",
      shopCode: `SHP2-${suffix}`,
      branchManager: "Neha Rao",
      city: "Mumbai",
      state: "Maharashtra",
      assignedWarehouseId: warehouseId,
      employeeId: "SHOP" + crypto.randomInt(1000, 10000),
      password: "Shop2@Password",
    });
    branch2ShopBizId = b2.shopBusinessId;

    const shopAuth = authenticateCompanyShop({
      companyCode,
      shopOrEmployeeId: branch1EmpId,
      password: "Shop1@Password",
    });
    assert.equal(shopAuth.shopBusinessId, branch1ShopBizId);
    assert.equal(shopAuth.redirectTo, "/dashboard");

    // Unique credential isolation: Shop 2 password must NOT log into Shop 1
    assert.throws(() => {
      authenticateCompanyShop({
        companyCode,
        shopOrEmployeeId: branch1EmpId,
        password: "Shop2@Password",
      });
    }, /Invalid/);

    // Revoke & re-activate access
    toggleBranchAccess(companyId, adminUserId, "Vikram Patel", "owner", branch1Id, false);
    assert.throws(() => {
      authenticateCompanyShop({
        companyCode,
        shopOrEmployeeId: branch1EmpId,
        password: "Shop1@Password",
      });
    }, /revoked/i);

    toggleBranchAccess(companyId, adminUserId, "Vikram Patel", "owner", branch1Id, true);
    const reAuth = authenticateCompanyShop({
      companyCode,
      shopOrEmployeeId: branch1EmpId,
      password: "Shop1@Password",
    });
    assert.equal(reAuth.shopBusinessId, branch1ShopBizId);
  });

  it("executes central inventory, warehouse stock addition, dispatch in-transit, and partial/damaged/rejected receipt", () => {
    const prod = createProduct(companyId, adminUserId, "Vikram Patel", {
      name: `Industrial Valve ${suffix}`,
      sku: `VLV-${suffix}`,
      unit: "pcs",
      costPrice: 500,
      salePrice: 850,
      openingStock: 0,
      lowStockThreshold: 10,
      gstRate: 18,
    });
    productId = prod.id;

    // Initial central inventory = 0
    let inv = getCentralInventory(companyId) as Array<Record<string, unknown>>;
    const item0 = inv.find((p) => String(p.id) === productId);
    assert.ok(item0);
    assert.equal(item0.warehouseStock, 0);
    assert.equal(item0.shopStock, 0);
    assert.equal(item0.consolidatedStock, 0);

    // Add 50 units to factory warehouse
    adjustWarehouseStock(companyId, adminUserId, "Vikram Patel", "owner", {
      warehouseId,
      productId,
      quantityChange: 50,
      reason: "Production batch #1",
    });

    inv = getCentralInventory(companyId) as Array<Record<string, unknown>>;
    assert.equal(inv.find((p) => String(p.id) === productId)?.warehouseStock, 50);

    // Create transfer of 20 units to Shop 1
    const trf = createStockTransfer(companyId, adminUserId, "Vikram Patel", "owner", {
      sourceType: "warehouse",
      sourceId: warehouseId,
      destinationType: "shop",
      destinationId: branch1Id,
      notes: "Initial stock allocation",
      items: [{ productId, quantity: 20 }],
    });
    transferId = trf.id;
    assert.equal(trf.status, "pending_approval");

    const listed = listStockTransfers(companyId) as Array<Record<string, unknown>>;
    const foundTrf = listed.find((t) => String(t.id) === transferId);
    assert.ok(foundTrf);
    transferItemId = String((foundTrf.items as Array<Record<string, unknown>>)[0].id);

    // Dispatch -> In Transit (warehouse becomes 30, shop still 0)
    const disp = approveAndDispatchTransfer(
      companyId,
      adminUserId,
      "Vikram Patel",
      "owner",
      transferId
    );
    assert.equal(disp.status, "dispatched");

    inv = getCentralInventory(companyId) as Array<Record<string, unknown>>;
    const itemInTransit = inv.find((p) => String(p.id) === productId)!;
    assert.equal(itemInTransit.warehouseStock, 30);
    assert.equal(itemInTransit.shopStock, 0);
    assert.equal(itemInTransit.consolidatedStock, 30);

    // Receive: 15 accepted, 3 damaged, 2 rejected
    const rec = receiveStockTransfer(
      companyId,
      adminUserId,
      "Vikram Patel",
      "owner",
      transferId,
      [{ transferItemId, acceptedQty: 15, damagedQty: 3, rejectedQty: 2 }]
    );
    assert.equal(rec.status, "received");

    inv = getCentralInventory(companyId) as Array<Record<string, unknown>>;
    const itemAfter = inv.find((p) => String(p.id) === productId)!;
    assert.equal(itemAfter.warehouseStock, 30);
    assert.equal(itemAfter.shopStock, 15);
    assert.equal(itemAfter.consolidatedStock, 45);

    const overview = getCompanyOverview(companyId);
    assert.equal(overview.kpis.totalShops, 2);
    assert.equal(overview.kpis.activeShops, 2);
    assert.equal(overview.kpis.totalStockDistributed, 15);
  });

  it("enforces tenant isolation and RBAC permissions", () => {
    db.prepare(
      "INSERT INTO businesses (id, name, account_model) VALUES (?, ?, 'independent')"
    ).run(indepBizId, "Independent Test Shop");

    const indepBranches = listCompanyBranches(indepBizId);
    const indepInv = getCentralInventory(indepBizId);
    const indepTrf = listStockTransfers(indepBizId);
    assert.equal(indepBranches.length, 0);
    assert.equal(indepInv.length, 0);
    assert.equal(indepTrf.length, 0);

    assert.equal(hasPermission("owner", "company:view"), true);
    assert.equal(hasPermission("owner", "company:manage_branches"), true);
    assert.equal(hasPermission("cashier", "company:view"), false);
    assert.equal(hasPermission("cashier", "company:manage_branches"), false);
  });
});
