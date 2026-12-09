import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  ensureFirestoreHydrated,
  extractMutatedTable,
  flushFirestoreSync,
  markTableDirty,
} from "./firestore-sync";

const DATA_DIR =
  process.env.MERA_VYAPAR_DATA_DIR ||
  (process.env.VERCEL
    ? path.join(os.tmpdir(), "mera-vyapar-data")
    : path.join(process.cwd(), ".data"));
export const DB_PATH = path.join(DATA_DIR, "mera-vyapar.db");

declare global {
  var __mvDb: DatabaseSync | undefined;
}

function hashPasswordSync(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function ensureColumns(
  db: DatabaseSync,
  table: string,
  columns: Array<{ name: string; def: string }>
) {
  const existing = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
  }>;
  const names = new Set(existing.map((c) => c.name));
  for (const col of columns) {
    if (!names.has(col.name)) {
      try {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${col.name} ${col.def};`);
      } catch (err) {
        if (!String(err).includes("duplicate column name")) throw err;
      }
    }
  }
}

function initSchema(db: DatabaseSync) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS businesses (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      gstin TEXT,
      plan TEXT NOT NULL DEFAULT 'free',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS business_members (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('owner','admin','manager','cashier','staff')),
      UNIQUE (business_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      active_business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      sku TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'pcs',
      sale_price REAL NOT NULL,
      cost_price REAL NOT NULL DEFAULT 0,
      gst_rate REAL NOT NULL DEFAULT 18,
      stock_qty INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_products_biz ON products(business_id, is_active);

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      phone TEXT,
      email TEXT,
      gstin TEXT,
      balance REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_customers_biz ON customers(business_id);

    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      phone TEXT,
      email TEXT,
      gstin TEXT,
      balance REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_suppliers_biz ON suppliers(business_id);

    CREATE TABLE IF NOT EXISTS sales_invoices (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      invoice_no TEXT NOT NULL,
      customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
      customer_name TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('confirmed','draft','cancelled','returned')),
      subtotal REAL NOT NULL,
      tax_amount REAL NOT NULL DEFAULT 0,
      return_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL,
      invoice_date TEXT NOT NULL,
      due_date TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_sales_biz_date ON sales_invoices(business_id, invoice_date, status);

    CREATE TABLE IF NOT EXISTS sales_items (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      invoice_id TEXT NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      cost_price REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sales_items_biz ON sales_items(business_id, invoice_id);

    CREATE TABLE IF NOT EXISTS purchase_invoices (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      bill_no TEXT NOT NULL,
      supplier_id TEXT REFERENCES suppliers(id) ON DELETE SET NULL,
      supplier_name TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('confirmed','draft','cancelled','returned')),
      return_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL,
      bill_date TEXT NOT NULL,
      due_date TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_purchase_biz_date ON purchase_invoices(business_id, bill_date, status);

    CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      amount REAL NOT NULL,
      expense_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_expenses_biz_date ON expenses(business_id, expense_date);

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'info',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_notifications_biz ON notifications(business_id, is_read);

    CREATE TABLE IF NOT EXISTS activities (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      entity_name TEXT NOT NULL,
      amount REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_activities_biz ON activities(business_id, created_at);

    CREATE TABLE IF NOT EXISTS calendar_events (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      event_date TEXT NOT NULL,
      event_type TEXT NOT NULL DEFAULT 'reminder'
    );
    CREATE INDEX IF NOT EXISTS idx_calendar_biz_date ON calendar_events(business_id, event_date);

    CREATE TABLE IF NOT EXISTS stock_movements (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      movement_type TEXT NOT NULL CHECK (
        movement_type IN (
          'opening_stock',
          'purchase_received',
          'sale',
          'sales_return',
          'purchase_return',
          'adjustment_increase',
          'adjustment_decrease',
          'reversal'
        )
      ),
      quantity INTEGER NOT NULL,
      unit TEXT NOT NULL DEFAULT 'pcs',
      reference_id TEXT,
      reference_no TEXT,
      previous_qty INTEGER NOT NULL,
      resulting_qty INTEGER NOT NULL,
      user_id TEXT,
      user_name TEXT,
      reason TEXT,
      notes TEXT,
      idempotency_key TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_movements_biz_prod ON stock_movements(business_id, product_id, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_movements_idempotency ON stock_movements(business_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS stock_alerts (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      product_name TEXT NOT NULL,
      alert_type TEXT NOT NULL CHECK (
        alert_type IN ('out_of_stock', 'low_stock', 'stock_updated', 'stock_adjustment', 'purchase_received')
      ),
      quantity INTEGER NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_stock_alerts_biz ON stock_alerts(business_id, is_read, created_at);

    CREATE TABLE IF NOT EXISTS invoice_payments (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      invoice_id TEXT NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL CHECK (payment_method IN ('cash','upi','card','bank_transfer')),
      reference_no TEXT,
      account_name TEXT,
      status TEXT NOT NULL DEFAULT 'confirmed',
      recorded_by TEXT,
      recorded_by_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_payments_biz_inv ON invoice_payments(business_id, invoice_id);

    CREATE TABLE IF NOT EXISTS sales_returns (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      invoice_id TEXT NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL,
      quantity REAL NOT NULL,
      condition TEXT NOT NULL DEFAULT 'sellable',
      refund_amount REAL NOT NULL,
      reason TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_returns_biz_inv ON sales_returns(business_id, invoice_id);

    CREATE TABLE IF NOT EXISTS purchase_items (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      purchase_id TEXT NOT NULL REFERENCES purchase_invoices(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL,
      sku TEXT,
      hsn_code TEXT,
      unit TEXT NOT NULL DEFAULT 'pcs',
      quantity REAL NOT NULL,
      unit_rate REAL NOT NULL,
      discount_amount REAL NOT NULL DEFAULT 0,
      gst_rate REAL NOT NULL DEFAULT 18,
      tax_amount REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL,
      returned_qty REAL NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_purchase_items_biz ON purchase_items(business_id, purchase_id);

    CREATE TABLE IF NOT EXISTS purchase_payments (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      purchase_id TEXT NOT NULL REFERENCES purchase_invoices(id) ON DELETE CASCADE,
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL CHECK (payment_method IN ('cash','upi','card','bank_transfer')),
      reference_no TEXT,
      account_name TEXT,
      status TEXT NOT NULL DEFAULT 'confirmed',
      recorded_by TEXT,
      recorded_by_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_pur_pay_biz ON purchase_payments(business_id, purchase_id);

    CREATE TABLE IF NOT EXISTS purchase_returns (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      purchase_id TEXT NOT NULL REFERENCES purchase_invoices(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL,
      quantity REAL NOT NULL,
      refund_amount REAL NOT NULL,
      reason TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_pur_ret_biz ON purchase_returns(business_id, purchase_id);

    CREATE TABLE IF NOT EXISTS supplier_ledger (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
      purchase_id TEXT REFERENCES purchase_invoices(id) ON DELETE SET NULL,
      reference_no TEXT,
      entry_type TEXT NOT NULL CHECK (entry_type IN ('purchase','payment','return','reversal')),
      debit REAL NOT NULL DEFAULT 0,
      credit REAL NOT NULL DEFAULT 0,
      balance_after REAL NOT NULL DEFAULT 0,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_sup_ledger_biz ON supplier_ledger(business_id, supplier_id, created_at);

    CREATE TABLE IF NOT EXISTS customer_ledger (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      invoice_id TEXT REFERENCES sales_invoices(id) ON DELETE SET NULL,
      payment_id TEXT,
      reference_no TEXT,
      entry_type TEXT NOT NULL CHECK (entry_type IN ('opening','sale','payment','return','adjustment','reversal')),
      debit REAL NOT NULL DEFAULT 0,
      credit REAL NOT NULL DEFAULT 0,
      balance_after REAL NOT NULL DEFAULT 0,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_cust_ledger_biz ON customer_ledger(business_id, customer_id, created_at);

    CREATE TABLE IF NOT EXISTS customer_payments (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      amount REAL NOT NULL,
      unallocated_amount REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL CHECK (payment_method IN ('cash','upi','card','bank_transfer')),
      deposit_account TEXT,
      reference_no TEXT,
      payment_date TEXT NOT NULL,
      notes TEXT,
      recorded_by TEXT,
      recorded_by_name TEXT,
      idempotency_key TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_cust_pay_biz ON customer_payments(business_id, customer_id, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_cust_pay_idem ON customer_payments(business_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS supplier_products (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      supplier_sku TEXT,
      last_purchase_rate REAL NOT NULL DEFAULT 0,
      min_order_qty INTEGER NOT NULL DEFAULT 1,
      is_preferred INTEGER NOT NULL DEFAULT 0,
      last_purchase_date TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (business_id, supplier_id, product_id)
    );
    CREATE INDEX IF NOT EXISTS idx_sup_prod_biz ON supplier_products(business_id, supplier_id);

    CREATE TABLE IF NOT EXISTS supplier_payments (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
      amount REAL NOT NULL,
      unallocated_amount REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL CHECK (payment_method IN ('cash','upi','card','bank_transfer')),
      source_account TEXT,
      reference_no TEXT,
      payment_date TEXT NOT NULL,
      notes TEXT,
      recorded_by TEXT,
      recorded_by_name TEXT,
      idempotency_key TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_sup_pay_biz ON supplier_payments(business_id, supplier_id, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_sup_pay_idem ON supplier_payments(business_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS purchase_orders (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      po_no TEXT NOT NULL,
      supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
      supplier_name TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('draft','pending_approval','approved','sent','partially_received','received','cancelled')),
      order_date TEXT NOT NULL,
      expected_date TEXT,
      subtotal REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      terms TEXT,
      notes TEXT,
      approved_by TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_po_biz ON purchase_orders(business_id, supplier_id, status);

    CREATE TABLE IF NOT EXISTS purchase_order_items (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      po_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'pcs',
      ordered_qty REAL NOT NULL,
      received_qty REAL NOT NULL DEFAULT 0,
      unit_rate REAL NOT NULL,
      gst_rate REAL NOT NULL DEFAULT 18,
      line_total REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      user_id TEXT,
      user_name TEXT,
      user_role TEXT,
      module TEXT NOT NULL,
      action_type TEXT NOT NULL,
      entity_type TEXT,
      entity_id TEXT,
      transaction_ref TEXT,
      description TEXT NOT NULL,
      before_state TEXT,
      after_state TEXT,
      metadata TEXT,
      status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success','failed','denied')),
      idempotency_key TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_audit_biz_date ON audit_logs(business_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_biz_mod ON audit_logs(business_id, module, action_type);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_audit_idem ON audit_logs(business_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS gst_business_configs (
      business_id TEXT PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
      legal_name TEXT NOT NULL DEFAULT '',
      trade_name TEXT NOT NULL DEFAULT '',
      gstin TEXT,
      registration_type TEXT NOT NULL DEFAULT 'regular',
      state TEXT,
      state_code TEXT,
      principal_address TEXT,
      additional_locations TEXT,
      registration_date TEXT,
      financial_year TEXT NOT NULL DEFAULT '2026-27',
      filing_frequency TEXT NOT NULL DEFAULT 'monthly',
      composition_scheme INTEGER NOT NULL DEFAULT 0,
      composition_rate REAL NOT NULL DEFAULT 1,
      gst_enabled INTEGER NOT NULL DEFAULT 1,
      default_tax_inclusive INTEGER NOT NULL DEFAULT 0,
      default_place_of_supply TEXT,
      default_invoice_type TEXT NOT NULL DEFAULT 'tax_invoice',
      hsn_required INTEGER NOT NULL DEFAULT 1,
      rounding_rule TEXT NOT NULL DEFAULT 'nearest',
      einvoice_enabled INTEGER NOT NULL DEFAULT 0,
      einvoice_threshold REAL NOT NULL DEFAULT 50000000,
      eway_bill_enabled INTEGER NOT NULL DEFAULT 0,
      eway_bill_threshold REAL NOT NULL DEFAULT 50000,
      verification_status TEXT NOT NULL DEFAULT 'unverified',
      verification_provider TEXT,
      verified_at TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS gst_tax_rules (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      tax_category TEXT NOT NULL,
      rate REAL NOT NULL,
      cess_rate REAL NOT NULL DEFAULT 0,
      effective_from TEXT NOT NULL,
      effective_until TEXT,
      supply_type TEXT NOT NULL DEFAULT 'all',
      hsn_sac_code TEXT,
      business_category TEXT NOT NULL DEFAULT 'regular',
      notification_ref TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_verified_date TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_gst_rules_biz ON gst_tax_rules(business_id, is_active, effective_from);

    CREATE TABLE IF NOT EXISTS hsn_sac_master (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      code_type TEXT NOT NULL DEFAULT 'HSN',
      description TEXT NOT NULL,
      gst_rate REAL NOT NULL DEFAULT 18,
      cess_rate REAL NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'pcs',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_hsn_biz_code ON hsn_sac_master(business_id, code);

    CREATE TABLE IF NOT EXISTS gst_itc_records (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      purchase_invoice_id TEXT NOT NULL REFERENCES purchase_invoices(id) ON DELETE CASCADE,
      supplier_gstin TEXT,
      supplier_invoice_no TEXT,
      invoice_date TEXT NOT NULL,
      taxable_value REAL NOT NULL DEFAULT 0,
      cgst REAL NOT NULL DEFAULT 0,
      sgst REAL NOT NULL DEFAULT 0,
      igst REAL NOT NULL DEFAULT 0,
      cess REAL NOT NULL DEFAULT 0,
      eligibility TEXT NOT NULL DEFAULT 'pending_review',
      reconciliation_status TEXT NOT NULL DEFAULT 'pending',
      reversal_amount REAL NOT NULL DEFAULT 0,
      reason TEXT,
      updated_by TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_itc_purchase ON gst_itc_records(business_id, purchase_invoice_id);

    CREATE TABLE IF NOT EXISTS gst_reconciliation_records (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      recon_type TEXT NOT NULL,
      return_period TEXT NOT NULL,
      external_ref TEXT,
      external_gstin TEXT,
      external_date TEXT,
      external_taxable REAL NOT NULL DEFAULT 0,
      external_tax REAL NOT NULL DEFAULT 0,
      internal_invoice_id TEXT,
      internal_taxable REAL NOT NULL DEFAULT 0,
      internal_tax REAL NOT NULL DEFAULT 0,
      match_status TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_recon_biz_period ON gst_reconciliation_records(business_id, recon_type, return_period);

    CREATE TABLE IF NOT EXISTS gst_einvoices (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      sales_invoice_id TEXT NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
      invoice_number TEXT NOT NULL,
      irn TEXT,
      ack_no TEXT,
      ack_date TEXT,
      signed_qr_data TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      error_message TEXT,
      payload_json TEXT,
      response_json TEXT,
      idempotency_key TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_einv_invoice ON gst_einvoices(business_id, sales_invoice_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_einv_idem ON gst_einvoices(business_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS gst_eway_bills (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      document_type TEXT NOT NULL DEFAULT 'tax_invoice',
      document_id TEXT NOT NULL,
      document_number TEXT NOT NULL,
      ewb_no TEXT,
      valid_from TEXT,
      valid_until TEXT,
      transporter_name TEXT,
      transporter_id TEXT,
      vehicle_number TEXT,
      transport_mode TEXT NOT NULL DEFAULT 'road',
      distance_km REAL NOT NULL DEFAULT 0,
      dispatch_from TEXT,
      ship_to TEXT,
      consignment_value REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      error_message TEXT,
      payload_json TEXT,
      response_json TEXT,
      idempotency_key TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_ewb_biz_doc ON gst_eway_bills(business_id, document_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ewb_idem ON gst_eway_bills(business_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS business_preferences (
      business_id TEXT PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
      invoice_number_format TEXT NOT NULL DEFAULT '{PREFIX}-{FY}-{SEQ}',
      auto_invoice_numbering INTEGER NOT NULL DEFAULT 1,
      default_due_days INTEGER NOT NULL DEFAULT 15,
      default_invoice_notes TEXT NOT NULL DEFAULT 'Thank you for your business!',
      default_terms TEXT NOT NULL DEFAULT 'Goods once sold will not be taken back without original bill.',
      date_format TEXT NOT NULL DEFAULT 'DD/MM/YYYY',
      decimal_precision INTEGER NOT NULL DEFAULT 2,
      show_logo INTEGER NOT NULL DEFAULT 1,
      show_hsn INTEGER NOT NULL DEFAULT 1,
      show_tax_breakdown INTEGER NOT NULL DEFAULT 1,
      show_bank_details INTEGER NOT NULL DEFAULT 0,
      show_upi_qr INTEGER NOT NULL DEFAULT 0,
      show_signature INTEGER NOT NULL DEFAULT 1,
      invoice_footer TEXT NOT NULL DEFAULT 'This is a computer-generated invoice.',
      invoice_template_id TEXT NOT NULL DEFAULT 'classic_business',
      invoice_primary_color TEXT NOT NULL DEFAULT '#172033',
      invoice_secondary_color TEXT NOT NULL DEFAULT '#3478F6',
      invoice_paper_size TEXT NOT NULL DEFAULT 'A4',
      default_sales_doc_type TEXT NOT NULL DEFAULT 'tax_invoice',
      default_purchase_doc_type TEXT NOT NULL DEFAULT 'tax_invoice',
      default_payment_terms TEXT NOT NULL DEFAULT 'Due on Receipt',
      default_sales_discount REAL NOT NULL DEFAULT 0,
      default_purchase_discount REAL NOT NULL DEFAULT 0,
      default_price_type TEXT NOT NULL DEFAULT 'exclusive',
      require_customer_for_sales INTEGER NOT NULL DEFAULT 0,
      require_supplier_for_purchases INTEGER NOT NULL DEFAULT 1,
      auto_stock_update INTEGER NOT NULL DEFAULT 1,
      stock_valuation_method TEXT NOT NULL DEFAULT 'weighted_average',
      default_low_stock_threshold INTEGER NOT NULL DEFAULT 10,
      default_unit TEXT NOT NULL DEFAULT 'pcs',
      batch_tracking INTEGER NOT NULL DEFAULT 0,
      expiry_tracking INTEGER NOT NULL DEFAULT 0,
      serial_tracking INTEGER NOT NULL DEFAULT 0,
      warehouse_enabled INTEGER NOT NULL DEFAULT 0,
      default_payment_method TEXT NOT NULL DEFAULT 'cash',
      upi_id TEXT,
      bank_name TEXT,
      account_holder TEXT,
      account_number TEXT,
      ifsc TEXT,
      branch_name TEXT,
      payment_reminders_enabled INTEGER NOT NULL DEFAULT 1,
      notify_invoice INTEGER NOT NULL DEFAULT 1,
      notify_payment_received INTEGER NOT NULL DEFAULT 1,
      notify_payment_due INTEGER NOT NULL DEFAULT 1,
      notify_low_stock INTEGER NOT NULL DEFAULT 1,
      notify_purchase INTEGER NOT NULL DEFAULT 1,
      notify_daily_summary INTEGER NOT NULL DEFAULT 0,
      channel_in_app INTEGER NOT NULL DEFAULT 1,
      channel_email INTEGER NOT NULL DEFAULT 0,
      channel_whatsapp INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_preferences (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      theme TEXT NOT NULL DEFAULT 'light',
      language TEXT NOT NULL DEFAULT 'en-IN',
      date_format TEXT NOT NULL DEFAULT 'DD/MM/YYYY',
      number_format TEXT NOT NULL DEFAULT 'en-IN',
      currency_format TEXT NOT NULL DEFAULT 'INR',
      sidebar_collapsed INTEGER NOT NULL DEFAULT 0,
      default_dashboard TEXT NOT NULL DEFAULT '/dashboard',
      table_density TEXT NOT NULL DEFAULT 'comfortable',
      notification_toast INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS business_backups (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      export_type TEXT NOT NULL DEFAULT 'full_json',
      record_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'completed',
      created_by TEXT,
      created_by_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_backups_biz ON business_backups(business_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS account_groups (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      parent_id TEXT REFERENCES account_groups(id) ON DELETE SET NULL,
      primary_group TEXT NOT NULL CHECK (primary_group IN ('capital','assets','liabilities','income','expenses')),
      nature TEXT NOT NULL CHECK (nature IN ('debit','credit')),
      description TEXT,
      is_system INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_acc_groups_biz_code ON account_groups(business_id, code);

    CREATE TABLE IF NOT EXISTS account_ledgers (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      group_id TEXT NOT NULL REFERENCES account_groups(id) ON DELETE RESTRICT,
      opening_balance REAL NOT NULL DEFAULT 0,
      opening_type TEXT NOT NULL DEFAULT 'debit' CHECK (opening_type IN ('debit','credit')),
      opening_date TEXT,
      system_key TEXT,
      gstin TEXT,
      address TEXT,
      phone TEXT,
      email TEXT,
      bank_name TEXT,
      account_number TEXT,
      ifsc TEXT,
      branch TEXT,
      credit_limit REAL NOT NULL DEFAULT 0,
      credit_period INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      is_system INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_acc_ledgers_biz_code ON account_ledgers(business_id, code);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_acc_ledgers_sys ON account_ledgers(business_id, system_key) WHERE system_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS cash_bank_accounts (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      ledger_id TEXT NOT NULL REFERENCES account_ledgers(id) ON DELETE RESTRICT,
      account_kind TEXT NOT NULL CHECK (account_kind IN ('cash','bank')),
      account_name TEXT NOT NULL,
      bank_name TEXT,
      account_holder TEXT,
      account_number TEXT,
      ifsc TEXT,
      branch TEXT,
      account_type TEXT NOT NULL DEFAULT 'current',
      opening_balance REAL NOT NULL DEFAULT 0,
      opening_date TEXT,
      is_default INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_cb_biz ON cash_bank_accounts(business_id, account_kind, is_active);

    CREATE TABLE IF NOT EXISTS cost_centres (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Department',
      description TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_cost_centres_biz ON cost_centres(business_id, code);

    CREATE TABLE IF NOT EXISTS income_expense_categories (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('income','expense')),
      name TEXT NOT NULL,
      parent_id TEXT,
      ledger_id TEXT REFERENCES account_ledgers(id) ON DELETE SET NULL,
      is_system INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_ie_cat_biz ON income_expense_categories(business_id, kind, is_active);

    CREATE TABLE IF NOT EXISTS accounting_vouchers (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      voucher_no TEXT NOT NULL,
      voucher_type TEXT NOT NULL CHECK (voucher_type IN ('payment','receipt','contra','journal','sales','purchase','debit_note','credit_note')),
      voucher_date TEXT NOT NULL,
      total_amount REAL NOT NULL DEFAULT 0,
      narration TEXT,
      reference_no TEXT,
      source_type TEXT,
      source_id TEXT,
      status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('draft','posted','reversed','cancelled')),
      reversed_voucher_id TEXT,
      reversal_reason TEXT,
      idempotency_key TEXT,
      created_by TEXT,
      created_by_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_vouchers_biz_no ON accounting_vouchers(business_id, voucher_no);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_vouchers_idem ON accounting_vouchers(business_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_vouchers_biz_date ON accounting_vouchers(business_id, voucher_date DESC, voucher_type);

    CREATE TABLE IF NOT EXISTS accounting_entries (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      voucher_id TEXT NOT NULL REFERENCES accounting_vouchers(id) ON DELETE CASCADE,
      ledger_id TEXT NOT NULL REFERENCES account_ledgers(id) ON DELETE RESTRICT,
      cost_centre_id TEXT REFERENCES cost_centres(id) ON DELETE SET NULL,
      entry_date TEXT NOT NULL,
      debit REAL NOT NULL DEFAULT 0,
      credit REAL NOT NULL DEFAULT 0,
      debit_paise INTEGER NOT NULL DEFAULT 0,
      credit_paise INTEGER NOT NULL DEFAULT 0,
      narration TEXT,
      reconciled INTEGER NOT NULL DEFAULT 0,
      reconciliation_date TEXT,
      reconciliation_ref TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_entries_biz_ledger ON accounting_entries(business_id, ledger_id, entry_date);
    CREATE INDEX IF NOT EXISTS idx_entries_voucher ON accounting_entries(voucher_id);

    CREATE TABLE IF NOT EXISTS bank_reconciliations (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      bank_account_id TEXT NOT NULL REFERENCES cash_bank_accounts(id) ON DELETE CASCADE,
      recon_date TEXT NOT NULL,
      statement_opening REAL NOT NULL DEFAULT 0,
      statement_closing REAL NOT NULL DEFAULT 0,
      book_closing REAL NOT NULL DEFAULT 0,
      difference REAL NOT NULL DEFAULT 0,
      matched_count INTEGER NOT NULL DEFAULT 0,
      unmatched_count INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_bank_recon_biz ON bank_reconciliations(business_id, bank_account_id, recon_date DESC);

    CREATE TABLE IF NOT EXISTS inventory_units (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      short_name TEXT NOT NULL,
      decimal_places INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_units_biz ON inventory_units(business_id, short_name);

    CREATE TABLE IF NOT EXISTS stock_groups (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_groups_biz ON stock_groups(business_id, name);

    CREATE TABLE IF NOT EXISTS stock_categories (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_categories_biz ON stock_categories(business_id, name);

    CREATE TABLE IF NOT EXISTS warehouses (
      id TEXT PRIMARY KEY,
      company_business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      address TEXT,
      city TEXT,
      state TEXT,
      is_primary INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_wh_biz_code ON warehouses(company_business_id, code);

    CREATE TABLE IF NOT EXISTS company_branches (
      id TEXT PRIMARY KEY,
      company_business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      shop_business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      shop_code TEXT NOT NULL,
      shop_name TEXT NOT NULL,
      shop_type TEXT NOT NULL DEFAULT 'retail',
      branch_manager TEXT,
      phone TEXT,
      email TEXT,
      address TEXT,
      city TEXT,
      state TEXT,
      pincode TEXT,
      opening_date TEXT,
      assigned_warehouse_id TEXT REFERENCES warehouses(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_branch_comp_code ON company_branches(company_business_id, shop_code);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_branch_shop ON company_branches(shop_business_id);

    CREATE TABLE IF NOT EXISTS company_shop_credentials (
      id TEXT PRIMARY KEY,
      company_business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      branch_id TEXT NOT NULL REFERENCES company_branches(id) ON DELETE CASCADE,
      shop_business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      company_code TEXT NOT NULL,
      shop_code TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'manager',
      is_active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_shop_cred_lookup ON company_shop_credentials(company_code, employee_id);

    CREATE TABLE IF NOT EXISTS warehouse_stock (
      id TEXT PRIMARY KEY,
      company_business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      warehouse_id TEXT NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_wh_stock_uniq ON warehouse_stock(warehouse_id, product_id);

    CREATE TABLE IF NOT EXISTS stock_transfers (
      id TEXT PRIMARY KEY,
      company_business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      transfer_no TEXT NOT NULL,
      source_type TEXT NOT NULL CHECK (source_type IN ('warehouse','shop')),
      source_id TEXT NOT NULL,
      source_name TEXT NOT NULL,
      destination_type TEXT NOT NULL CHECK (destination_type IN ('warehouse','shop')),
      destination_id TEXT NOT NULL,
      destination_name TEXT NOT NULL,
      transfer_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('draft','pending_approval','approved','dispatched','partially_received','received','rejected','cancelled')),
      notes TEXT,
      authorized_by TEXT,
      idempotency_key TEXT,
      created_by TEXT,
      created_by_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_transfers_no ON stock_transfers(company_business_id, transfer_no);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_transfers_idem ON stock_transfers(company_business_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS stock_transfer_items (
      id TEXT PRIMARY KEY,
      transfer_id TEXT NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
      product_name TEXT NOT NULL,
      sku TEXT NOT NULL,
      requested_qty INTEGER NOT NULL,
      dispatched_qty INTEGER NOT NULL DEFAULT 0,
      accepted_qty INTEGER NOT NULL DEFAULT 0,
      damaged_qty INTEGER NOT NULL DEFAULT 0,
      rejected_qty INTEGER NOT NULL DEFAULT 0,
      in_transit_qty INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS subscription_payments (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      user_id TEXT,
      plan_id TEXT NOT NULL,
      amount_paise INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'INR',
      razorpay_order_id TEXT,
      razorpay_payment_id TEXT,
      razorpay_signature TEXT,
      status TEXT NOT NULL DEFAULT 'created',
      period_start TEXT,
      period_end TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_sub_payments_biz
      ON subscription_payments(business_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saas_plans (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      short_description TEXT,
      description TEXT,
      badge TEXT,
      display_order INTEGER NOT NULL DEFAULT 0,
      is_recommended INTEGER NOT NULL DEFAULT 0,
      is_popular INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_visible INTEGER NOT NULL DEFAULT 1,
      monthly_price REAL NOT NULL DEFAULT 0,
      quarterly_price REAL NOT NULL DEFAULT 0,
      half_yearly_price REAL NOT NULL DEFAULT 0,
      annual_price REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'INR',
      setup_fee REAL NOT NULL DEFAULT 0,
      trial_days INTEGER NOT NULL DEFAULT 0,
      grace_days INTEGER NOT NULL DEFAULT 3,
      tax_rate REAL NOT NULL DEFAULT 18,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saas_plan_versions (
      id TEXT PRIMARY KEY,
      plan_id TEXT NOT NULL REFERENCES saas_plans(id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      pricing_snapshot_json TEXT NOT NULL,
      changed_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saas_features (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      category TEXT NOT NULL,
      feature_type TEXT NOT NULL DEFAULT 'boolean',
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS saas_plan_entitlements (
      id TEXT PRIMARY KEY,
      plan_id TEXT NOT NULL REFERENCES saas_plans(id) ON DELETE CASCADE,
      feature_code TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      limit_value REAL,
      UNIQUE(plan_id, feature_code)
    );

    CREATE TABLE IF NOT EXISTS saas_coupons (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      campaign_name TEXT,
      discount_type TEXT NOT NULL DEFAULT 'percentage',
      discount_value REAL NOT NULL DEFAULT 0,
      max_discount_cap REAL,
      min_order_amount REAL NOT NULL DEFAULT 0,
      max_redemptions INTEGER,
      max_per_business INTEGER NOT NULL DEFAULT 1,
      redeemed_count INTEGER NOT NULL DEFAULT 0,
      applicable_plans_json TEXT NOT NULL DEFAULT '[]',
      applicable_cycles_json TEXT NOT NULL DEFAULT '[]',
      new_customers_only INTEGER NOT NULL DEFAULT 0,
      stackable INTEGER NOT NULL DEFAULT 0,
      start_date TEXT,
      expiry_date TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saas_coupon_redemptions (
      id TEXT PRIMARY KEY,
      coupon_id TEXT NOT NULL REFERENCES saas_coupons(id) ON DELETE CASCADE,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      subscription_payment_id TEXT,
      discount_paise INTEGER NOT NULL DEFAULT 0,
      redeemed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saas_usage_overrides (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      feature_code TEXT NOT NULL,
      limit_value REAL,
      reason TEXT,
      updated_by TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(business_id, feature_code)
    );

    CREATE TABLE IF NOT EXISTS saas_addons (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      price REAL NOT NULL DEFAULT 0,
      billing_cycle TEXT NOT NULL DEFAULT 'monthly',
      feature_code TEXT,
      quota_increment REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saas_rate_limit_policies (
      id TEXT PRIMARY KEY,
      endpoint_group TEXT NOT NULL UNIQUE,
      max_requests INTEGER NOT NULL DEFAULT 60,
      window_seconds INTEGER NOT NULL DEFAULT 60,
      burst_limit INTEGER NOT NULL DEFAULT 10,
      scope TEXT NOT NULL DEFAULT 'ip',
      enforcement_mode TEXT NOT NULL DEFAULT 'block',
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saas_support_tickets (
      id TEXT PRIMARY KEY,
      ticket_no TEXT NOT NULL UNIQUE,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      user_id TEXT,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      priority TEXT NOT NULL DEFAULT 'medium',
      status TEXT NOT NULL DEFAULT 'open',
      assigned_admin TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saas_support_replies (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL REFERENCES saas_support_tickets(id) ON DELETE CASCADE,
      author_type TEXT NOT NULL DEFAULT 'admin',
      author_name TEXT NOT NULL,
      message TEXT NOT NULL,
      is_internal_note INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS public_support_queries (
      id TEXT PRIMARY KEY,
      query_no TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      subject TEXT NOT NULL DEFAULT 'Website Support Inquiry',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      admin_note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saas_announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'info',
      target_audience TEXT NOT NULL DEFAULT 'all',
      target_plan TEXT,
      priority TEXT NOT NULL DEFAULT 'normal',
      start_date TEXT,
      end_date TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saas_platform_audit_logs (
      id TEXT PRIMARY KEY,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      business_id TEXT,
      before_json TEXT,
      after_json TEXT,
      reason TEXT,
      correlation_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seo_pages (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      canonical_url TEXT,
      robots_index INTEGER NOT NULL DEFAULT 1,
      robots_follow INTEGER NOT NULL DEFAULT 1,
      og_title TEXT,
      og_description TEXT,
      og_image TEXT,
      focus_keyword TEXT,
      secondary_keywords TEXT,
      schema_type TEXT NOT NULL DEFAULT 'SoftwareApplication',
      content_status TEXT NOT NULL DEFAULT 'published',
      h1_text TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS seo_redirects (
      id TEXT PRIMARY KEY,
      source_path TEXT NOT NULL UNIQUE,
      target_path TEXT NOT NULL,
      status_code INTEGER NOT NULL DEFAULT 301,
      is_active INTEGER NOT NULL DEFAULT 1,
      hits INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS seo_blog_posts (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      excerpt TEXT NOT NULL,
      content_md TEXT NOT NULL,
      featured_image TEXT,
      author_name TEXT NOT NULL DEFAULT 'Mera Vyapar Editorial Team',
      category TEXT NOT NULL DEFAULT 'Billing Software Guides',
      tags_json TEXT NOT NULL DEFAULT '[]',
      seo_title TEXT,
      seo_description TEXT,
      canonical_url TEXT,
      og_image TEXT,
      status TEXT NOT NULL DEFAULT 'published',
      published_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS seo_keyword_map (
      id TEXT PRIMARY KEY,
      cluster_name TEXT NOT NULL,
      intent TEXT NOT NULL DEFAULT 'commercial',
      primary_keyword TEXT NOT NULL,
      secondary_keywords TEXT NOT NULL DEFAULT '',
      target_url TEXT NOT NULL,
      notes TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS unit_conversions (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id) ON DELETE CASCADE,
      from_unit TEXT NOT NULL,
      to_unit TEXT NOT NULL,
      factor REAL NOT NULL,
      measurement_type TEXT NOT NULL DEFAULT 'count',
      rounding_mode TEXT NOT NULL DEFAULT 'round',
      is_configurable INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_unit_conv_unique
      ON unit_conversions(business_id, COALESCE(product_id, ''), from_unit, to_unit);

    CREATE TABLE IF NOT EXISTS business_template_applications (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      template_code TEXT NOT NULL,
      template_version TEXT NOT NULL,
      is_primary INTEGER NOT NULL DEFAULT 0,
      conflict_policy TEXT NOT NULL DEFAULT 'skip',
      summary_json TEXT,
      applied_by TEXT,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_bta_biz ON business_template_applications(business_id, template_code);

    CREATE TABLE IF NOT EXISTS saved_custom_reports (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      module TEXT NOT NULL,
      report_type TEXT NOT NULL DEFAULT 'summary',
      columns_json TEXT NOT NULL DEFAULT '[]',
      filters_json TEXT NOT NULL DEFAULT '{}',
      group_by TEXT,
      sort_by TEXT,
      sort_dir TEXT NOT NULL DEFAULT 'desc',
      schedule_cron TEXT,
      created_by TEXT,
      created_by_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_scr_biz ON saved_custom_reports(business_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS party_credit_configs (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      party_type TEXT NOT NULL CHECK (party_type IN ('customer', 'supplier')),
      party_id TEXT NOT NULL,
      credit_limit REAL NOT NULL DEFAULT 0,
      max_credit_days INTEGER NOT NULL DEFAULT 30,
      warning_threshold_pct REAL NOT NULL DEFAULT 80,
      block_credit_sales INTEGER NOT NULL DEFAULT 0,
      payment_terms TEXT DEFAULT 'Net 30',
      updated_by TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(business_id, party_type, party_id)
    );

    CREATE TABLE IF NOT EXISTS party_notes (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      party_type TEXT NOT NULL CHECK (party_type IN ('customer', 'supplier')),
      party_id TEXT NOT NULL,
      note_type TEXT NOT NULL DEFAULT 'note',
      content TEXT NOT NULL,
      follow_up_date TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      created_by TEXT,
      created_by_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_party_notes_lookup ON party_notes(business_id, party_type, party_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS party_documents (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      party_type TEXT NOT NULL CHECK (party_type IN ('customer', 'supplier')),
      party_id TEXT NOT NULL,
      title TEXT NOT NULL,
      doc_type TEXT NOT NULL DEFAULT 'general',
      file_name TEXT NOT NULL,
      mime_type TEXT,
      file_size INTEGER NOT NULL DEFAULT 0,
      data_url TEXT,
      uploaded_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_party_docs_lookup ON party_documents(business_id, party_type, party_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS sales_quotations (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      quotation_no TEXT NOT NULL,
      quotation_date TEXT NOT NULL,
      valid_until TEXT,
      customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
      customer_name TEXT NOT NULL,
      customer_phone TEXT,
      customer_gstin TEXT,
      customer_address TEXT,
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','viewed','accepted','rejected','expired','converted','cancelled')),
      subtotal REAL NOT NULL DEFAULT 0,
      discount_type TEXT NOT NULL DEFAULT 'fixed',
      discount_value REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      shipping_charges REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      terms TEXT,
      notes TEXT,
      converted_invoice_id TEXT,
      converted_invoice_no TEXT,
      converted_at TEXT,
      created_by TEXT,
      created_by_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(business_id, quotation_no)
    );
    CREATE INDEX IF NOT EXISTS idx_quotations_biz ON sales_quotations(business_id, quotation_date DESC, status);

    CREATE TABLE IF NOT EXISTS sales_quotation_items (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      quotation_id TEXT NOT NULL REFERENCES sales_quotations(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL,
      sku TEXT,
      hsn_code TEXT,
      unit TEXT NOT NULL DEFAULT 'pcs',
      quantity REAL NOT NULL DEFAULT 1,
      unit_price REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      gst_rate REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_qitems_qid ON sales_quotation_items(quotation_id);

    CREATE TABLE IF NOT EXISTS invoice_verification_tokens (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      invoice_id TEXT NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
      token TEXT NOT NULL UNIQUE,
      is_revoked INTEGER NOT NULL DEFAULT 0,
      revoked_reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      revoked_at TEXT,
      UNIQUE(business_id, invoice_id)
    );
    CREATE INDEX IF NOT EXISTS idx_ivt_token ON invoice_verification_tokens(token);

    CREATE TABLE IF NOT EXISTS invoice_otp_sessions (
      id TEXT PRIMARY KEY,
      token_id TEXT NOT NULL REFERENCES invoice_verification_tokens(id) ON DELETE CASCADE,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      invoice_id TEXT NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
      phone_hash TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      verified INTEGER NOT NULL DEFAULT 0,
      access_token TEXT,
      otp_expires_at TEXT NOT NULL,
      access_expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_ios_access ON invoice_otp_sessions(access_token);

    CREATE TABLE IF NOT EXISTS payment_follow_ups (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      invoice_id TEXT REFERENCES sales_invoices(id) ON DELETE SET NULL,
      follow_up_type TEXT NOT NULL CHECK (follow_up_type IN ('whatsapp', 'call', 'in_person', 'other')),
      message TEXT NOT NULL,
      follow_up_date TEXT NOT NULL,
      next_follow_up_date TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'contacted', 'payment_promised', 'no_response', 'completed')),
      whatsapp_status TEXT CHECK (whatsapp_status IN ('prepared', 'opened_by_user', 'sent_confirmed', 'delivered')),
      reminder_completed INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT,
      idempotency_key TEXT,
      created_by TEXT,
      created_by_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_pfu_biz_cust ON payment_follow_ups(business_id, customer_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_pfu_biz_next ON payment_follow_ups(business_id, next_follow_up_date, reminder_completed);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_pfu_idem ON payment_follow_ups(business_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
  `);

  ensureColumns(db, "businesses", [
    { name: "currency", def: "TEXT NOT NULL DEFAULT 'INR'" },
    { name: "allow_negative_stock", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "invoice_prefix", def: "TEXT NOT NULL DEFAULT 'INV'" },
    { name: "next_invoice_seq", def: "INTEGER NOT NULL DEFAULT 1008" },
    { name: "purchase_prefix", def: "TEXT NOT NULL DEFAULT 'PUR'" },
    { name: "next_purchase_seq", def: "INTEGER NOT NULL DEFAULT 503" },
    { name: "customer_prefix", def: "TEXT NOT NULL DEFAULT 'CUST'" },
    { name: "next_customer_seq", def: "INTEGER NOT NULL DEFAULT 103" },
    { name: "supplier_prefix", def: "TEXT NOT NULL DEFAULT 'SUP'" },
    { name: "next_supplier_seq", def: "INTEGER NOT NULL DEFAULT 102" },
    { name: "po_prefix", def: "TEXT NOT NULL DEFAULT 'PO'" },
    { name: "next_po_seq", def: "INTEGER NOT NULL DEFAULT 201" },
    { name: "block_on_credit_limit", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "address", def: "TEXT" },
    { name: "phone", def: "TEXT" },
    { name: "email", def: "TEXT" },
    { name: "enabled_payment_methods", def: "TEXT NOT NULL DEFAULT '[\"cash\",\"upi\",\"card\",\"bank_transfer\"]'" },
    { name: "round_off_enabled", def: "INTEGER NOT NULL DEFAULT 1" },
    { name: "gst_enabled", def: "INTEGER NOT NULL DEFAULT 1" },
    { name: "favorite_payment_methods", def: "TEXT" },
    { name: "logo_url", def: "TEXT" },
    { name: "signature_url", def: "TEXT" },
    { name: "business_type", def: "TEXT NOT NULL DEFAULT 'retail'" },
    { name: "owner_name", def: "TEXT" },
    { name: "alt_phone", def: "TEXT" },
    { name: "city", def: "TEXT" },
    { name: "state", def: "TEXT" },
    { name: "pincode", def: "TEXT" },
    { name: "country", def: "TEXT NOT NULL DEFAULT 'India'" },
    { name: "financial_year", def: "TEXT NOT NULL DEFAULT '2026-27'" },
    { name: "description", def: "TEXT" },
    { name: "website", def: "TEXT" },
    { name: "updated_by", def: "TEXT" },
    { name: "updated_at", def: "TEXT" },
    { name: "account_model", def: "TEXT NOT NULL DEFAULT 'independent'" },
    { name: "subscription_plan", def: "TEXT NOT NULL DEFAULT 'none'" },
    { name: "subscription_status", def: "TEXT NOT NULL DEFAULT 'pending'" },
    { name: "trial_started_at", def: "TEXT" },
    { name: "trial_ends_at", def: "TEXT" },
    { name: "plan_expires_at", def: "TEXT" },
    { name: "razorpay_customer_id", def: "TEXT" },
    { name: "razorpay_subscription_id", def: "TEXT" },
    { name: "company_code", def: "TEXT" },
    { name: "parent_company_id", def: "TEXT" },
    { name: "verification_status", def: "TEXT NOT NULL DEFAULT 'verified'" },
    { name: "suspension_reason", def: "TEXT" },
    { name: "suspended_at", def: "TEXT" },
    { name: "last_active_at", def: "TEXT" },
    { name: "primary_business_nature", def: "TEXT" },
    { name: "secondary_business_natures_json", def: "TEXT NOT NULL DEFAULT '[]'" },
    { name: "trade_mode", def: "TEXT NOT NULL DEFAULT 'retail'" },
    { name: "setup_completed", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "applied_templates_json", def: "TEXT NOT NULL DEFAULT '[]'" },
  ]);

  ensureColumns(db, "saas_plans", [
    { name: "gst_enabled", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "gst_rate", def: "REAL NOT NULL DEFAULT 18" },
  ]);

  ensureColumns(db, "saas_announcements", [
    { name: "placement", def: "TEXT NOT NULL DEFAULT 'ticker'" },
    { name: "template_key", def: "TEXT" },
    { name: "cta_label", def: "TEXT" },
    { name: "cta_href", def: "TEXT" },
  ]);

  ensureColumns(db, "stock_groups", [
    { name: "parent_group_id", def: "TEXT" },
    { name: "template_code", def: "TEXT" },
    { name: "source_template_version", def: "TEXT" },
  ]);

  ensureColumns(db, "stock_categories", [
    { name: "classification_type", def: "TEXT NOT NULL DEFAULT 'general'" },
    { name: "template_code", def: "TEXT" },
  ]);

  ensureColumns(db, "inventory_units", [
    { name: "measurement_type", def: "TEXT NOT NULL DEFAULT 'count'" },
    { name: "base_unit_code", def: "TEXT" },
    { name: "conversion_factor", def: "REAL NOT NULL DEFAULT 1" },
    { name: "rounding_mode", def: "TEXT NOT NULL DEFAULT 'round'" },
    { name: "is_configurable", def: "INTEGER NOT NULL DEFAULT 1" },
    { name: "template_code", def: "TEXT" },
  ]);

  ensureColumns(db, "products", [
    { name: "base_unit", def: "TEXT" },
    { name: "purchase_unit", def: "TEXT" },
    { name: "sales_unit", def: "TEXT" },
    { name: "purchase_conversion_factor", def: "REAL NOT NULL DEFAULT 1" },
    { name: "sales_conversion_factor", def: "REAL NOT NULL DEFAULT 1" },
    { name: "attributes_json", def: "TEXT NOT NULL DEFAULT '{}'" },
  ]);

  ensureColumns(db, "business_preferences", [
    { name: "invoice_template_id", def: "TEXT NOT NULL DEFAULT 'classic_business'" },
    { name: "invoice_primary_color", def: "TEXT NOT NULL DEFAULT '#172033'" },
    { name: "invoice_secondary_color", def: "TEXT NOT NULL DEFAULT '#3478F6'" },
    { name: "invoice_paper_size", def: "TEXT NOT NULL DEFAULT 'A4'" },
  ]);

  ensureColumns(db, "customers", [
    { name: "party_code", def: "TEXT" },
    { name: "contact_person", def: "TEXT" },
    { name: "shipping_address", def: "TEXT" },
    { name: "state", def: "TEXT" },
    { name: "pin_code", def: "TEXT" },
    { name: "business_category", def: "TEXT" },
    { name: "is_active", def: "INTEGER NOT NULL DEFAULT 1" },
  ]);

  ensureColumns(db, "suppliers", [
    { name: "party_code", def: "TEXT" },
    { name: "contact_person", def: "TEXT" },
    { name: "shipping_address", def: "TEXT" },
    { name: "state", def: "TEXT" },
    { name: "pin_code", def: "TEXT" },
    { name: "business_category", def: "TEXT" },
    { name: "is_active", def: "INTEGER NOT NULL DEFAULT 1" },
  ]);

  ensureColumns(db, "sales_quotations", [
    { name: "is_interstate", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "cgst_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "sgst_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "igst_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "round_off", def: "REAL NOT NULL DEFAULT 0" },
    { name: "round_off_enabled", def: "INTEGER NOT NULL DEFAULT 1" },
    { name: "amount_in_words", def: "TEXT" },
  ]);

  ensureColumns(db, "sales_quotation_items", [
    { name: "discount_type", def: "TEXT NOT NULL DEFAULT 'fixed'" },
    { name: "discount_value", def: "REAL NOT NULL DEFAULT 0" },
    { name: "tax_inclusive", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "sort_order", def: "INTEGER NOT NULL DEFAULT 0" },
  ]);

  ensureColumns(db, "users", [
    { name: "status", def: "TEXT NOT NULL DEFAULT 'active'" },
    { name: "phone", def: "TEXT" },
    { name: "last_active_at", def: "TEXT" },
    { name: "primary_business_nature", def: "TEXT" },
    { name: "secondary_business_natures_json", def: "TEXT NOT NULL DEFAULT '[]'" },
    { name: "trade_mode", def: "TEXT NOT NULL DEFAULT 'retail'" },
    { name: "setup_completed", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "applied_templates_json", def: "TEXT NOT NULL DEFAULT '[]'" },
  ]);

  ensureColumns(db, "saas_plans", [
    { name: "gst_enabled", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "gst_rate", def: "REAL NOT NULL DEFAULT 18" },
  ]);

  ensureColumns(db, "saas_announcements", [
    { name: "placement", def: "TEXT NOT NULL DEFAULT 'ticker'" },
    { name: "template_key", def: "TEXT" },
    { name: "cta_label", def: "TEXT" },
    { name: "cta_href", def: "TEXT" },
  ]);

  ensureColumns(db, "stock_groups", [
    { name: "parent_group_id", def: "TEXT" },
    { name: "template_code", def: "TEXT" },
    { name: "source_template_version", def: "TEXT" },
  ]);

  ensureColumns(db, "stock_categories", [
    { name: "classification_type", def: "TEXT NOT NULL DEFAULT 'general'" },
    { name: "template_code", def: "TEXT" },
  ]);

  ensureColumns(db, "inventory_units", [
    { name: "measurement_type", def: "TEXT NOT NULL DEFAULT 'count'" },
    { name: "base_unit_code", def: "TEXT" },
    { name: "conversion_factor", def: "REAL NOT NULL DEFAULT 1" },
    { name: "rounding_mode", def: "TEXT NOT NULL DEFAULT 'round'" },
    { name: "is_configurable", def: "INTEGER NOT NULL DEFAULT 1" },
    { name: "template_code", def: "TEXT" },
  ]);

  ensureColumns(db, "products", [
    { name: "base_unit", def: "TEXT" },
    { name: "purchase_unit", def: "TEXT" },
    { name: "sales_unit", def: "TEXT" },
    { name: "purchase_conversion_factor", def: "REAL NOT NULL DEFAULT 1" },
    { name: "sales_conversion_factor", def: "REAL NOT NULL DEFAULT 1" },
    { name: "attributes_json", def: "TEXT NOT NULL DEFAULT '{}'" },
  ]);

  ensureColumns(db, "business_preferences", [
    { name: "invoice_template_id", def: "TEXT NOT NULL DEFAULT 'classic_business'" },
    { name: "invoice_primary_color", def: "TEXT NOT NULL DEFAULT '#172033'" },
    { name: "invoice_secondary_color", def: "TEXT NOT NULL DEFAULT '#3478F6'" },
    { name: "invoice_paper_size", def: "TEXT NOT NULL DEFAULT 'A4'" },
  ]);

  ensureColumns(db, "customers", [
    { name: "party_code", def: "TEXT" },
    { name: "contact_person", def: "TEXT" },
    { name: "shipping_address", def: "TEXT" },
    { name: "state", def: "TEXT" },
    { name: "pin_code", def: "TEXT" },
    { name: "business_category", def: "TEXT" },
    { name: "is_active", def: "INTEGER NOT NULL DEFAULT 1" },
  ]);

  ensureColumns(db, "suppliers", [
    { name: "party_code", def: "TEXT" },
    { name: "contact_person", def: "TEXT" },
    { name: "shipping_address", def: "TEXT" },
    { name: "state", def: "TEXT" },
    { name: "pin_code", def: "TEXT" },
    { name: "business_category", def: "TEXT" },
    { name: "is_active", def: "INTEGER NOT NULL DEFAULT 1" },
  ]);

  ensureColumns(db, "sales_quotations", [
    { name: "is_interstate", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "cgst_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "sgst_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "igst_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "round_off", def: "REAL NOT NULL DEFAULT 0" },
    { name: "round_off_enabled", def: "INTEGER NOT NULL DEFAULT 1" },
    { name: "amount_in_words", def: "TEXT" },
  ]);

  ensureColumns(db, "sales_quotation_items", [
    { name: "discount_type", def: "TEXT NOT NULL DEFAULT 'fixed'" },
    { name: "discount_value", def: "REAL NOT NULL DEFAULT 0" },
    { name: "tax_inclusive", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "sort_order", def: "INTEGER NOT NULL DEFAULT 0" },
  ]);

  ensureColumns(db, "subscription_payments", [
    { name: "billing_cycle", def: "TEXT NOT NULL DEFAULT 'monthly'" },
    { name: "coupon_code", def: "TEXT" },
    { name: "discount_paise", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "refunded_paise", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "gateway", def: "TEXT NOT NULL DEFAULT 'razorpay'" },
    { name: "notes", def: "TEXT" },
  ]);

  ensureColumns(db, "business_members", [
    { name: "is_active", def: "INTEGER NOT NULL DEFAULT 1" },
    { name: "invited_by", def: "TEXT" },
    { name: "updated_at", def: "TEXT" },
  ]);

  ensureColumns(db, "expenses", [
    { name: "category", def: "TEXT NOT NULL DEFAULT 'Other Expenses'" },
    { name: "ledger_id", def: "TEXT" },
    { name: "payment_account_id", def: "TEXT" },
    { name: "payment_method", def: "TEXT NOT NULL DEFAULT 'cash'" },
    { name: "vendor_name", def: "TEXT" },
    { name: "reference_no", def: "TEXT" },
    { name: "gst_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "itc_eligible", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "cost_centre_id", def: "TEXT" },
    { name: "voucher_id", def: "TEXT" },
    { name: "status", def: "TEXT NOT NULL DEFAULT 'posted'" },
    { name: "notes", def: "TEXT" },
    { name: "created_by", def: "TEXT" },
  ]);

  ensureColumns(db, "suppliers", [
    { name: "supplier_code", def: "TEXT" },
    { name: "supplier_type", def: "TEXT NOT NULL DEFAULT 'distributor'" },
    { name: "category", def: "TEXT NOT NULL DEFAULT 'General'" },
    { name: "contact_person", def: "TEXT" },
    { name: "alt_phone", def: "TEXT" },
    { name: "whatsapp", def: "TEXT" },
    { name: "website", def: "TEXT" },
    { name: "business_name", def: "TEXT" },
    { name: "gst_type", def: "TEXT NOT NULL DEFAULT 'unregistered'" },
    { name: "pan", def: "TEXT" },
    { name: "tax_treatment", def: "TEXT" },
    { name: "billing_address", def: "TEXT" },
    { name: "shipping_address", def: "TEXT" },
    { name: "city", def: "TEXT" },
    { name: "district", def: "TEXT" },
    { name: "pincode", def: "TEXT" },
    { name: "country", def: "TEXT NOT NULL DEFAULT 'India'" },
    { name: "opening_balance", def: "REAL NOT NULL DEFAULT 0" },
    { name: "opening_balance_type", def: "TEXT NOT NULL DEFAULT 'payable'" },
    { name: "credit_limit", def: "REAL NOT NULL DEFAULT 0" },
    { name: "credit_period_days", def: "INTEGER NOT NULL DEFAULT 30" },
    { name: "payment_terms", def: "TEXT" },
    { name: "preferred_payment_method", def: "TEXT DEFAULT 'bank_transfer'" },
    { name: "bank_account_holder", def: "TEXT" },
    { name: "bank_name", def: "TEXT" },
    { name: "bank_account_number", def: "TEXT" },
    { name: "bank_ifsc", def: "TEXT" },
    { name: "bank_branch", def: "TEXT" },
    { name: "notes", def: "TEXT" },
    { name: "internal_remarks", def: "TEXT" },
    { name: "tags", def: "TEXT" },
    { name: "status", def: "TEXT NOT NULL DEFAULT 'active'" },
    { name: "updated_at", def: "TEXT" },
  ]);

  ensureColumns(db, "customers", [
    { name: "customer_code", def: "TEXT" },
    { name: "customer_type", def: "TEXT NOT NULL DEFAULT 'retail'" },
    { name: "alt_phone", def: "TEXT" },
    { name: "whatsapp", def: "TEXT" },
    { name: "business_name", def: "TEXT" },
    { name: "gst_type", def: "TEXT NOT NULL DEFAULT 'unregistered'" },
    { name: "pan", def: "TEXT" },
    { name: "category", def: "TEXT NOT NULL DEFAULT 'General'" },
    { name: "billing_address", def: "TEXT" },
    { name: "shipping_address", def: "TEXT" },
    { name: "city", def: "TEXT" },
    { name: "district", def: "TEXT" },
    { name: "state", def: "TEXT" },
    { name: "pincode", def: "TEXT" },
    { name: "country", def: "TEXT NOT NULL DEFAULT 'India'" },
    { name: "opening_balance", def: "REAL NOT NULL DEFAULT 0" },
    { name: "opening_balance_type", def: "TEXT NOT NULL DEFAULT 'receivable'" },
    { name: "credit_limit", def: "REAL NOT NULL DEFAULT 0" },
    { name: "credit_period_days", def: "INTEGER NOT NULL DEFAULT 30" },
    { name: "payment_terms", def: "TEXT" },
    { name: "notes", def: "TEXT" },
    { name: "tags", def: "TEXT" },
    { name: "status", def: "TEXT NOT NULL DEFAULT 'active'" },
    { name: "advance_balance", def: "REAL NOT NULL DEFAULT 0" },
    { name: "updated_at", def: "TEXT" },
  ]);

  ensureColumns(db, "suppliers", [
    { name: "address", def: "TEXT" },
    { name: "state", def: "TEXT" },
  ]);

  ensureColumns(db, "purchase_invoices", [
    { name: "supplier_phone", def: "TEXT" },
    { name: "supplier_gstin", def: "TEXT" },
    { name: "supplier_address", def: "TEXT" },
    { name: "supplier_state", def: "TEXT" },
    { name: "supplier_invoice_no", def: "TEXT" },
    { name: "reference_no", def: "TEXT" },
    { name: "subtotal", def: "REAL NOT NULL DEFAULT 0" },
    { name: "discount_type", def: "TEXT NOT NULL DEFAULT 'fixed'" },
    { name: "discount_value", def: "REAL NOT NULL DEFAULT 0" },
    { name: "discount_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "shipping_charges", def: "REAL NOT NULL DEFAULT 0" },
    { name: "cgst_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "sgst_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "igst_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "tax_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "round_off", def: "REAL NOT NULL DEFAULT 0" },
    { name: "paid_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "balance_due", def: "REAL NOT NULL DEFAULT 0" },
    { name: "payment_status", def: "TEXT NOT NULL DEFAULT 'paid'" },
    { name: "is_interstate", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "cess_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "document_type", def: "TEXT NOT NULL DEFAULT 'tax_invoice'" },
    { name: "place_of_supply", def: "TEXT" },
    { name: "reverse_charge", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "gst_treatment", def: "TEXT NOT NULL DEFAULT 'regular'" },
    { name: "idempotency_key", def: "TEXT" },
    { name: "created_by", def: "TEXT" },
    { name: "created_by_name", def: "TEXT" },
    { name: "updated_at", def: "TEXT" },
  ]);

  ensureColumns(db, "sales_invoices", [
    { name: "customer_phone", def: "TEXT" },
    { name: "customer_gstin", def: "TEXT" },
    { name: "customer_address", def: "TEXT" },
    { name: "discount_type", def: "TEXT NOT NULL DEFAULT 'fixed'" },
    { name: "discount_value", def: "REAL NOT NULL DEFAULT 0" },
    { name: "discount_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "shipping_charges", def: "REAL NOT NULL DEFAULT 0" },
    { name: "cgst_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "sgst_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "igst_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "round_off", def: "REAL NOT NULL DEFAULT 0" },
    { name: "paid_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "balance_due", def: "REAL NOT NULL DEFAULT 0" },
    { name: "payment_status", def: "TEXT NOT NULL DEFAULT 'paid'" },
    { name: "is_interstate", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "cess_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "document_type", def: "TEXT NOT NULL DEFAULT 'tax_invoice'" },
    { name: "place_of_supply", def: "TEXT" },
    { name: "reverse_charge", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "gst_treatment", def: "TEXT NOT NULL DEFAULT 'regular'" },
    { name: "idempotency_key", def: "TEXT" },
    { name: "created_by", def: "TEXT" },
    { name: "created_by_name", def: "TEXT" },
  ]);

  ensureColumns(db, "sales_items", [
    { name: "description", def: "TEXT" },
    { name: "sku", def: "TEXT" },
    { name: "hsn_code", def: "TEXT" },
    { name: "unit", def: "TEXT NOT NULL DEFAULT 'pcs'" },
    { name: "gst_rate", def: "REAL NOT NULL DEFAULT 18" },
    { name: "tax_inclusive", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "tax_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "cess_rate", def: "REAL NOT NULL DEFAULT 0" },
    { name: "cess_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "supply_type", def: "TEXT NOT NULL DEFAULT 'taxable'" },
    { name: "discount_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "is_custom", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "returned_qty", def: "REAL NOT NULL DEFAULT 0" },
  ]);

  ensureColumns(db, "purchase_items", [
    { name: "cess_rate", def: "REAL NOT NULL DEFAULT 0" },
    { name: "cess_amount", def: "REAL NOT NULL DEFAULT 0" },
    { name: "supply_type", def: "TEXT NOT NULL DEFAULT 'taxable'" },
  ]);

  ensureColumns(db, "products", [
    { name: "description", def: "TEXT" },
    { name: "product_type", def: "TEXT NOT NULL DEFAULT 'goods'" },
    { name: "category", def: "TEXT NOT NULL DEFAULT 'General'" },
    { name: "brand", def: "TEXT" },
    { name: "model", def: "TEXT" },
    { name: "barcode", def: "TEXT" },
    { name: "hsn_code", def: "TEXT" },
    { name: "tax_inclusive", def: "INTEGER NOT NULL DEFAULT 0" },
    { name: "low_stock_threshold", def: "INTEGER NOT NULL DEFAULT 10" },
    { name: "image_url", def: "TEXT" },
    { name: "status", def: "TEXT NOT NULL DEFAULT 'active'" },
    { name: "updated_at", def: "TEXT" },
  ]);

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_products_biz_sku
      ON products(business_id, sku) WHERE is_active = 1 AND sku IS NOT NULL AND sku != '';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_products_biz_barcode
      ON products(business_id, barcode) WHERE is_active = 1 AND barcode IS NOT NULL AND barcode != '';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_biz_idempotency
      ON sales_invoices(business_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_biz_invno
      ON sales_invoices(business_id, invoice_no);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_pur_biz_idempotency
      ON purchase_invoices(business_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_pur_biz_billno
      ON purchase_invoices(business_id, bill_no);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_cust_biz_code
      ON customers(business_id, customer_code) WHERE customer_code IS NOT NULL AND customer_code != '';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_sup_biz_code
      ON suppliers(business_id, supplier_code) WHERE supplier_code IS NOT NULL AND supplier_code != '';
  `);
}

function seedDemoData(db: DatabaseSync) {
  const existing = db
    .prepare("SELECT id FROM users WHERE email = ?")
    .get("demo@meravyapar.in") as { id: string } | undefined;
  if (existing) return;

  const userId = "usr_demo_owner";
  const bizId1 = "biz_sharma_mart";
  const bizId2 = "biz_sharma_wholesale";

  db.prepare(
    "INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)"
  ).run(userId, "Vinkal Prajapati", "demo@meravyapar.in", hashPasswordSync("Demo@1234"));

  db.prepare(
    "INSERT INTO businesses (id, name, gstin, plan) VALUES (?, ?, ?, ?)"
  ).run(bizId1, "Sharma Retail & Electronics", "07AABCS1429B1ZS", "free");

  db.prepare(
    "INSERT INTO businesses (id, name, gstin, plan) VALUES (?, ?, ?, ?)"
  ).run(bizId2, "Sharma Wholesale Hub", "07AABCS1429B2ZR", "pro");

  db.prepare(
    "INSERT INTO business_members (id, business_id, user_id, role) VALUES (?, ?, ?, ?)"
  ).run("mem_1", bizId1, userId, "owner");

  db.prepare(
    "INSERT INTO business_members (id, business_id, user_id, role) VALUES (?, ?, ?, ?)"
  ).run("mem_2", bizId2, userId, "owner");

  const products = [
    { id: "prd_1", name: "Mobile Phone Cover", sku: "MPC-101", unit: "pcs", sale: 390, cost: 220, stock: 185 },
    { id: "prd_2", name: "USB-C Fast Cable", sku: "USB-204", unit: "pcs", sale: 295, cost: 165, stock: 240 },
    { id: "prd_3", name: "10000mAh Power Bank", sku: "PBK-309", unit: "pcs", sale: 785, cost: 520, stock: 64 },
    { id: "prd_4", name: "Wireless Earphones", sku: "EAR-412", unit: "pcs", sale: 350, cost: 210, stock: 98 },
    { id: "prd_5", name: "Tempered Glass Guard", sku: "TGG-515", unit: "pcs", sale: 150, cost: 65, stock: 255 },
  ];

  const insertProd = db.prepare(
    "INSERT INTO products (id, business_id, name, sku, unit, sale_price, cost_price, gst_rate, stock_qty) VALUES (?, ?, ?, ?, ?, ?, ?, 18, ?)"
  );
  for (const p of products) {
    insertProd.run(p.id, bizId1, p.name, p.sku, p.unit, p.sale, p.cost, p.stock);
  }

  db.prepare(
    "INSERT INTO customers (id, business_id, name, phone, email, balance) VALUES (?, ?, ?, ?, ?, ?)"
  ).run("cus_1", bizId1, "Rahul Kumar", "+91 98110 22334", "rahul.k@example.in", 0);
  db.prepare(
    "INSERT INTO customers (id, business_id, name, phone, email, balance) VALUES (?, ?, ?, ?, ?, ?)"
  ).run("cus_2", bizId1, "Anita Verma", "+91 98220 44556", "anita.v@example.in", 2450);

  db.prepare(
    "INSERT INTO suppliers (id, business_id, name, phone, email, balance) VALUES (?, ?, ?, ?, ?, ?)"
  ).run("sup_1", bizId1, "Metro Tech Distributors", "+91 98765 11223", "orders@metrotech.in", 8750);

  // Relative dates anchored around today so Last 7 Days / Today / This Month always show real data
  const today = new Date();
  const fmt = (daysAgo: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() - daysAgo);
    return d.toISOString().slice(0, 10);
  };

  const salesSeed = [
    { id: "inv_1", no: "INV-1001", custId: "cus_1", cust: "Rahul Kumar", daysAgo: 0, prd: products[0], qty: 12 },
    { id: "inv_2", no: "INV-1002", custId: "cus_2", cust: "Anita Verma", daysAgo: 1, prd: products[2], qty: 10 },
    { id: "inv_3", no: "INV-1003", custId: "cus_1", cust: "Rahul Kumar", daysAgo: 2, prd: products[1], qty: 20 },
    { id: "inv_4", no: "INV-1004", custId: "cus_2", cust: "Anita Verma", daysAgo: 3, prd: products[3], qty: 18 },
    { id: "inv_5", no: "INV-1005", custId: "cus_1", cust: "Rahul Kumar", daysAgo: 5, prd: products[0], qty: 20 },
    { id: "inv_6", no: "INV-1006", custId: "cus_2", cust: "Anita Verma", daysAgo: 9, prd: products[4], qty: 30 },
    { id: "inv_7", no: "INV-1007", custId: "cus_1", cust: "Rahul Kumar", daysAgo: 12, prd: products[1], qty: 16 },
  ];

  const insertSale = db.prepare(
    "INSERT INTO sales_invoices (id, business_id, invoice_no, customer_id, customer_name, status, subtotal, tax_amount, return_amount, total_amount, invoice_date, due_date) VALUES (?, ?, ?, ?, ?, 'confirmed', ?, ?, 0, ?, ?, ?)"
  );
  const insertSaleItem = db.prepare(
    "INSERT INTO sales_items (id, business_id, invoice_id, product_id, product_name, quantity, unit_price, cost_price, line_total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  );

  for (const s of salesSeed) {
    const lineTotal = s.prd.sale * s.qty;
    const tax = Math.round(lineTotal * 0.18);
    const total = lineTotal + tax;
    const invDate = fmt(s.daysAgo);
    const dueDate = fmt(s.daysAgo - 7);
    insertSale.run(s.id, bizId1, s.no, s.custId, s.cust, lineTotal, tax, total, invDate, dueDate);
    insertSaleItem.run(
      `si_${s.id}`,
      bizId1,
      s.id,
      s.prd.id,
      s.prd.name,
      s.qty,
      s.prd.sale,
      s.prd.cost,
      lineTotal
    );
  }

  db.prepare(
    "INSERT INTO purchase_invoices (id, business_id, bill_no, supplier_id, supplier_name, status, return_amount, total_amount, bill_date, due_date) VALUES (?, ?, ?, ?, ?, 'confirmed', 0, ?, ?, ?)"
  ).run("pur_1", bizId1, "PUR-501", "sup_1", "Metro Tech Distributors", 18500, fmt(1), fmt(-5));

  db.prepare(
    "INSERT INTO purchase_invoices (id, business_id, bill_no, supplier_id, supplier_name, status, return_amount, total_amount, bill_date, due_date) VALUES (?, ?, ?, ?, ?, 'confirmed', 0, ?, ?, ?)"
  ).run("pur_2", bizId1, "PUR-502", "sup_1", "Metro Tech Distributors", 13700, fmt(4), fmt(-2));

  db.prepare(
    "INSERT INTO expenses (id, business_id, title, amount, expense_date) VALUES (?, ?, ?, ?, ?)"
  ).run("exp_1", bizId1, "Store Electricity & Internet", 2200, fmt(2));

  db.prepare(
    "INSERT INTO notifications (id, business_id, title, message, category, is_read) VALUES (?, ?, ?, ?, ?, 0)"
  ).run("not_1", bizId1, "Low Stock Alert", "10000mAh Power Bank stock is at 64 pcs.", "warning");
  db.prepare(
    "INSERT INTO notifications (id, business_id, title, message, category, is_read) VALUES (?, ?, ?, ?, ?, 0)"
  ).run("not_2", bizId1, "Payment Due Reminder", "Supplier bill PUR-501 due in 5 days.", "info");

  db.prepare(
    "INSERT INTO activities (id, business_id, type, title, entity_name, amount, created_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now', '-10 minutes'))"
  ).run("act_1", bizId1, "sale", "New Sale", "INV-1001 • Rahul Kumar", 5522);
  db.prepare(
    "INSERT INTO activities (id, business_id, type, title, entity_name, amount, created_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now', '-1 hour'))"
  ).run("act_2", bizId1, "purchase", "New Purchase", "PUR-501 • Metro Tech Distributors", 18500);
  db.prepare(
    "INSERT INTO activities (id, business_id, type, title, entity_name, amount, created_at) VALUES (?, ?, ?, ?, ?, NULL, datetime('now', '-2 hours'))"
  ).run("act_3", bizId1, "stock", "Stock Updated", "Mobile Phone Cover (+50)");
  db.prepare(
    "INSERT INTO activities (id, business_id, type, title, entity_name, amount, created_at) VALUES (?, ?, ?, ?, ?, NULL, datetime('now', '-3 hours'))"
  ).run("act_4", bizId1, "customer", "New Customer", "Rahul Kumar");

  db.prepare(
    "INSERT INTO calendar_events (id, business_id, title, event_date, event_type) VALUES (?, ?, ?, ?, ?)"
  ).run("cal_1", bizId1, "GST Return Filing Reminder", fmt(-3), "tax");
  db.prepare(
    "INSERT INTO calendar_events (id, business_id, title, event_date, event_type) VALUES (?, ?, ?, ?, ?)"
  ).run("cal_2", bizId1, "Supplier Payment Due: Metro Tech", fmt(0), "payment");
}

import { recordDbOpInContext } from "./telemetry/context";

function classifySqlOp(sql: string): "READ" | "INSERT" | "UPDATE" | "DELETE" | "TX" | "OTHER" {
  const upper = sql.trimStart().slice(0, 12).toUpperCase();
  if (upper.startsWith("SELECT") || upper.startsWith("WITH") || upper.startsWith("PRAGMA")) return "READ";
  if (upper.startsWith("INSERT")) return "INSERT";
  if (upper.startsWith("UPDATE")) return "UPDATE";
  if (upper.startsWith("DELETE")) return "DELETE";
  if (upper.startsWith("BEGIN") || upper.startsWith("COMMIT") || upper.startsWith("ROLLBACK")) return "TX";
  return "OTHER";
}

function wrapDbForFirestoreSync(db: DatabaseSync): DatabaseSync {
  const origPrepare = db.prepare.bind(db);
  db.prepare = ((sql: string) => {
    const stmt = origPrepare(sql);
    const mutatedTable = extractMutatedTable(sql);
    const isMonitoringTable = /\bmon_[a-z_]+\b/i.test(sql);
    const op = classifySqlOp(sql);

    const origRun = stmt.run.bind(stmt);
    stmt.run = ((...args: unknown[]) => {
      const t0 = performance.now();
      let failed = false;
      let errMsg: string | undefined;
      try {
        const res = origRun(...(args as Parameters<typeof origRun>));
        if (mutatedTable && Number((res as { changes?: number } | undefined)?.changes ?? 0) > 0) {
          markTableDirty(mutatedTable, db);
        }
        return res;
      } catch (err) {
        failed = true;
        errMsg = err instanceof Error ? err.message : String(err);
        throw err;
      } finally {
        if (!isMonitoringTable) {
          recordDbOpInContext({
            operation: op,
            durationMs: performance.now() - t0,
            sqlPreview: sql,
            failed,
            errorMessage: errMsg,
          });
        }
      }
    }) as typeof stmt.run;

    if (!isMonitoringTable) {
      const origGet = stmt.get.bind(stmt);
      stmt.get = ((...args: unknown[]) => {
        const t0 = performance.now();
        let failed = false;
        let errMsg: string | undefined;
        try {
          return origGet(...(args as Parameters<typeof origGet>));
        } catch (err) {
          failed = true;
          errMsg = err instanceof Error ? err.message : String(err);
          throw err;
        } finally {
          recordDbOpInContext({
            operation: "READ",
            durationMs: performance.now() - t0,
            sqlPreview: sql,
            failed,
            errorMessage: errMsg,
          });
        }
      }) as typeof stmt.get;

      const origAll = stmt.all.bind(stmt);
      stmt.all = ((...args: unknown[]) => {
        const t0 = performance.now();
        let failed = false;
        let errMsg: string | undefined;
        try {
          return origAll(...(args as Parameters<typeof origAll>));
        } catch (err) {
          failed = true;
          errMsg = err instanceof Error ? err.message : String(err);
          throw err;
        } finally {
          recordDbOpInContext({
            operation: "READ",
            durationMs: performance.now() - t0,
            sqlPreview: sql,
            failed,
            errorMessage: errMsg,
          });
        }
      }) as typeof stmt.all;
    }

    return stmt;
  }) as typeof db.prepare;
  return db;
}

export function getDb(): DatabaseSync {
  if (!globalThis.__mvDb) {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const db = new DatabaseSync(DB_PATH);
    initSchema(db);
    seedDemoData(db);
    globalThis.__mvDb = wrapDbForFirestoreSync(db);
  }
  return globalThis.__mvDb;
}

export async function hydrateDbFromFirestore(): Promise<void> {
  const db = getDb();
  await ensureFirestoreHydrated(db);
}

export async function syncDbToFirestore(): Promise<number> {
  const db = getDb();
  return flushFirestoreSync(db);
}

export async function withFirestoreFlush<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } finally {
    try {
      await syncDbToFirestore();
    } catch (err) {
      console.warn(
        "[FirestoreSync] flush skipped:",
        err instanceof Error ? err.message : err
      );
    }
  }
}
