-- Mera Vyapar — 0001_initial_schema.sql
-- Generated from 87 SQLite tables in .data/mera-vyapar.db
-- Target: Neon PostgreSQL

BEGIN;

CREATE TABLE IF NOT EXISTS "users" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "password_hash" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "status" TEXT NOT NULL DEFAULT 'active',
  "phone" TEXT,
  "last_active_at" TIMESTAMPTZ,
  "primary_business_nature" TEXT,
  "secondary_business_natures_json" TEXT NOT NULL DEFAULT '[]',
  "trade_mode" TEXT NOT NULL DEFAULT 'retail',
  "setup_completed" INTEGER NOT NULL DEFAULT 0,
  "applied_templates_json" TEXT NOT NULL DEFAULT '[]'
);
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_users_2" ON "users" ("email");

CREATE TABLE IF NOT EXISTS "businesses" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "gstin" TEXT,
  "plan" TEXT NOT NULL DEFAULT 'free',
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "allow_negative_stock" INTEGER NOT NULL DEFAULT 0,
  "invoice_prefix" TEXT NOT NULL DEFAULT 'INV',
  "next_invoice_seq" INTEGER NOT NULL DEFAULT 1008,
  "address" TEXT,
  "phone" TEXT,
  "email" TEXT,
  "enabled_payment_methods" TEXT NOT NULL DEFAULT '["cash","upi","card","bank_transfer"]',
  "round_off_enabled" INTEGER NOT NULL DEFAULT 1,
  "purchase_prefix" TEXT NOT NULL DEFAULT 'PUR',
  "next_purchase_seq" INTEGER NOT NULL DEFAULT 503,
  "customer_prefix" TEXT NOT NULL DEFAULT 'CUST',
  "next_customer_seq" INTEGER NOT NULL DEFAULT 103,
  "block_on_credit_limit" INTEGER NOT NULL DEFAULT 0,
  "supplier_prefix" TEXT NOT NULL DEFAULT 'SUP',
  "next_supplier_seq" INTEGER NOT NULL DEFAULT 102,
  "po_prefix" TEXT NOT NULL DEFAULT 'PO',
  "next_po_seq" INTEGER NOT NULL DEFAULT 201,
  "logo_url" TEXT,
  "business_type" TEXT NOT NULL DEFAULT 'retail',
  "owner_name" TEXT,
  "alt_phone" TEXT,
  "city" TEXT,
  "state" TEXT,
  "pincode" TEXT,
  "country" TEXT NOT NULL DEFAULT 'India',
  "financial_year" TEXT NOT NULL DEFAULT '2026-27',
  "description" TEXT,
  "website" TEXT,
  "updated_by" TEXT,
  "updated_at" TIMESTAMPTZ,
  "account_model" TEXT NOT NULL DEFAULT 'independent',
  "company_code" TEXT,
  "parent_company_id" TEXT,
  "gst_enabled" INTEGER NOT NULL DEFAULT 1,
  "subscription_plan" TEXT NOT NULL DEFAULT 'none',
  "subscription_status" TEXT NOT NULL DEFAULT 'pending',
  "trial_started_at" TIMESTAMPTZ,
  "trial_ends_at" TIMESTAMPTZ,
  "plan_expires_at" TIMESTAMPTZ,
  "razorpay_customer_id" TEXT,
  "razorpay_subscription_id" TEXT,
  "verification_status" TEXT NOT NULL DEFAULT 'verified',
  "suspension_reason" TEXT,
  "suspended_at" TIMESTAMPTZ,
  "last_active_at" TIMESTAMPTZ,
  "favorite_payment_methods" TEXT,
  "primary_business_nature" TEXT,
  "secondary_business_natures_json" TEXT NOT NULL DEFAULT '[]',
  "trade_mode" TEXT NOT NULL DEFAULT 'retail',
  "setup_completed" INTEGER NOT NULL DEFAULT 0,
  "applied_templates_json" TEXT NOT NULL DEFAULT '[]',
  "signature_url" TEXT
);

CREATE TABLE IF NOT EXISTS "business_members" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "invited_by" TEXT,
  "updated_at" TIMESTAMPTZ,
  FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_business_members_2" ON "business_members" ("business_id", "user_id");

CREATE TABLE IF NOT EXISTS "sessions" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL,
  "active_business_id" TEXT NOT NULL,
  "expires_at" TIMESTAMPTZ NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("active_business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "warehouses" (
  "id" TEXT PRIMARY KEY,
  "company_business_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "address" TEXT,
  "city" TEXT,
  "state" TEXT,
  "is_primary" BOOLEAN NOT NULL DEFAULT FALSE,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("company_business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_wh_biz_code" ON "warehouses" ("company_business_id", "code");

CREATE TABLE IF NOT EXISTS "company_branches" (
  "id" TEXT PRIMARY KEY,
  "company_business_id" TEXT NOT NULL,
  "shop_business_id" TEXT NOT NULL,
  "shop_code" TEXT NOT NULL,
  "shop_name" TEXT NOT NULL,
  "shop_type" TEXT NOT NULL DEFAULT 'retail',
  "branch_manager" TEXT,
  "phone" TEXT,
  "email" TEXT,
  "address" TEXT,
  "city" TEXT,
  "state" TEXT,
  "pincode" TEXT,
  "opening_date" DATE,
  "assigned_warehouse_id" TEXT,
  "status" TEXT NOT NULL DEFAULT 'active',
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("assigned_warehouse_id") REFERENCES "warehouses" ("id") ON DELETE SET NULL,
  FOREIGN KEY ("shop_business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("company_business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_branch_shop" ON "company_branches" ("shop_business_id");
CREATE UNIQUE INDEX IF NOT EXISTS "idx_branch_comp_code" ON "company_branches" ("company_business_id", "shop_code");

CREATE TABLE IF NOT EXISTS "company_shop_credentials" (
  "id" TEXT PRIMARY KEY,
  "company_business_id" TEXT NOT NULL,
  "branch_id" TEXT NOT NULL,
  "shop_business_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "company_code" TEXT NOT NULL,
  "shop_code" TEXT NOT NULL,
  "employee_id" TEXT NOT NULL,
  "password_hash" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'manager',
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "last_login_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("shop_business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("branch_id") REFERENCES "company_branches" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("company_business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_shop_cred_lookup" ON "company_shop_credentials" ("company_code", "employee_id");

CREATE TABLE IF NOT EXISTS "inventory_units" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "short_name" TEXT NOT NULL,
  "decimal_places" INTEGER NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "measurement_type" TEXT NOT NULL DEFAULT 'count',
  "base_unit_code" TEXT,
  "conversion_factor" NUMERIC(14, 2) NOT NULL DEFAULT 1,
  "rounding_mode" TEXT NOT NULL DEFAULT 'round',
  "is_configurable" BOOLEAN NOT NULL DEFAULT TRUE,
  "template_code" TEXT,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_inv_units_biz" ON "inventory_units" ("business_id", "short_name");

CREATE TABLE IF NOT EXISTS "stock_groups" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "parent_group_id" TEXT,
  "template_code" TEXT,
  "source_template_version" TEXT,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_stock_groups_biz" ON "stock_groups" ("business_id", "name");

CREATE TABLE IF NOT EXISTS "stock_categories" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "classification_type" TEXT NOT NULL DEFAULT 'general',
  "template_code" TEXT,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_stock_categories_biz" ON "stock_categories" ("business_id", "name");

CREATE TABLE IF NOT EXISTS "products" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "sku" TEXT NOT NULL,
  "unit" TEXT NOT NULL DEFAULT 'pcs',
  "sale_price" NUMERIC(14, 2) NOT NULL,
  "cost_price" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "gst_rate" NUMERIC(6, 2) NOT NULL DEFAULT 18,
  "stock_qty" NUMERIC(12, 3) NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "description" TEXT,
  "product_type" TEXT NOT NULL DEFAULT 'goods',
  "category" TEXT NOT NULL DEFAULT 'General',
  "brand" TEXT,
  "model" TEXT,
  "barcode" TEXT,
  "hsn_code" TEXT,
  "tax_inclusive" INTEGER NOT NULL DEFAULT 0,
  "low_stock_threshold" INTEGER NOT NULL DEFAULT 10,
  "image_url" TEXT,
  "status" TEXT NOT NULL DEFAULT 'active',
  "updated_at" TIMESTAMPTZ,
  "base_unit" TEXT,
  "purchase_unit" TEXT,
  "sales_unit" TEXT,
  "purchase_conversion_factor" NUMERIC(14, 2) NOT NULL DEFAULT 1,
  "sales_conversion_factor" NUMERIC(14, 2) NOT NULL DEFAULT 1,
  "attributes_json" TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_products_biz_barcode" ON "products" ("business_id", "barcode");
CREATE UNIQUE INDEX IF NOT EXISTS "idx_products_biz_sku" ON "products" ("business_id", "sku");
CREATE INDEX IF NOT EXISTS "idx_products_biz" ON "products" ("business_id", "is_active");

CREATE TABLE IF NOT EXISTS "unit_conversions" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "product_id" TEXT,
  "from_unit" TEXT NOT NULL,
  "to_unit" TEXT NOT NULL,
  "factor" NUMERIC(14, 2) NOT NULL,
  "measurement_type" TEXT NOT NULL DEFAULT 'count',
  "rounding_mode" TEXT NOT NULL DEFAULT 'round',
  "is_configurable" BOOLEAN NOT NULL DEFAULT TRUE,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_unit_conv_unique" ON "unit_conversions" ("business_id", "from_unit", "to_unit");

CREATE TABLE IF NOT EXISTS "business_template_applications" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "template_code" TEXT NOT NULL,
  "template_version" TEXT NOT NULL,
  "is_primary" BOOLEAN NOT NULL DEFAULT FALSE,
  "conflict_policy" TEXT NOT NULL DEFAULT 'skip',
  "summary_json" TEXT,
  "applied_by" TEXT,
  "applied_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_bta_biz" ON "business_template_applications" ("business_id", "template_code");

CREATE TABLE IF NOT EXISTS "warehouse_stock" (
  "id" TEXT PRIMARY KEY,
  "company_business_id" TEXT NOT NULL,
  "warehouse_id" TEXT NOT NULL,
  "product_id" TEXT NOT NULL,
  "quantity" NUMERIC(12, 3) NOT NULL DEFAULT 0,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("warehouse_id") REFERENCES "warehouses" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("company_business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_wh_stock_uniq" ON "warehouse_stock" ("warehouse_id", "product_id");

CREATE TABLE IF NOT EXISTS "customers" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "phone" TEXT,
  "email" TEXT,
  "gstin" TEXT,
  "balance" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "customer_code" TEXT,
  "customer_type" TEXT NOT NULL DEFAULT 'retail',
  "alt_phone" TEXT,
  "whatsapp" TEXT,
  "business_name" TEXT,
  "gst_type" TEXT NOT NULL DEFAULT 'unregistered',
  "pan" TEXT,
  "category" TEXT NOT NULL DEFAULT 'General',
  "billing_address" TEXT,
  "shipping_address" TEXT,
  "city" TEXT,
  "district" TEXT,
  "state" TEXT,
  "pincode" TEXT,
  "country" TEXT NOT NULL DEFAULT 'India',
  "opening_balance" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "opening_balance_type" TEXT NOT NULL DEFAULT 'receivable',
  "credit_limit" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "credit_period_days" INTEGER NOT NULL DEFAULT 30,
  "payment_terms" TEXT,
  "notes" TEXT,
  "tags" TEXT,
  "status" TEXT NOT NULL DEFAULT 'active',
  "advance_balance" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "updated_at" TIMESTAMPTZ,
  "party_code" TEXT,
  "contact_person" TEXT,
  "pin_code" TEXT,
  "business_category" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_cust_biz_code" ON "customers" ("business_id", "customer_code");
CREATE INDEX IF NOT EXISTS "idx_customers_biz" ON "customers" ("business_id");

CREATE TABLE IF NOT EXISTS "suppliers" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "phone" TEXT,
  "email" TEXT,
  "gstin" TEXT,
  "balance" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "address" TEXT,
  "state" TEXT,
  "supplier_code" TEXT,
  "supplier_type" TEXT NOT NULL DEFAULT 'distributor',
  "category" TEXT NOT NULL DEFAULT 'General',
  "contact_person" TEXT,
  "alt_phone" TEXT,
  "whatsapp" TEXT,
  "website" TEXT,
  "business_name" TEXT,
  "gst_type" TEXT NOT NULL DEFAULT 'unregistered',
  "pan" TEXT,
  "tax_treatment" TEXT,
  "billing_address" TEXT,
  "shipping_address" TEXT,
  "city" TEXT,
  "district" TEXT,
  "pincode" TEXT,
  "country" TEXT NOT NULL DEFAULT 'India',
  "opening_balance" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "opening_balance_type" TEXT NOT NULL DEFAULT 'payable',
  "credit_limit" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "credit_period_days" INTEGER NOT NULL DEFAULT 30,
  "payment_terms" TEXT,
  "preferred_payment_method" TEXT DEFAULT 'bank_transfer',
  "bank_account_holder" TEXT,
  "bank_name" TEXT,
  "bank_account_number" TEXT,
  "bank_ifsc" TEXT,
  "bank_branch" TEXT,
  "notes" TEXT,
  "internal_remarks" TEXT,
  "tags" TEXT,
  "status" TEXT NOT NULL DEFAULT 'active',
  "updated_at" TIMESTAMPTZ,
  "party_code" TEXT,
  "pin_code" TEXT,
  "business_category" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_sup_biz_code" ON "suppliers" ("business_id", "supplier_code");
CREATE INDEX IF NOT EXISTS "idx_suppliers_biz" ON "suppliers" ("business_id");

CREATE TABLE IF NOT EXISTS "supplier_products" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "supplier_id" TEXT NOT NULL,
  "product_id" TEXT NOT NULL,
  "supplier_sku" TEXT,
  "last_purchase_rate" NUMERIC(6, 2) NOT NULL DEFAULT 0,
  "min_order_qty" NUMERIC(12, 3) NOT NULL DEFAULT 1,
  "is_preferred" BOOLEAN NOT NULL DEFAULT FALSE,
  "last_purchase_date" DATE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("supplier_id") REFERENCES "suppliers" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_sup_prod_biz" ON "supplier_products" ("business_id", "supplier_id");
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_supplier_products_2" ON "supplier_products" ("business_id", "supplier_id", "product_id");

CREATE TABLE IF NOT EXISTS "account_groups" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "parent_id" TEXT,
  "primary_group" TEXT NOT NULL,
  "nature" TEXT NOT NULL,
  "description" TEXT,
  "is_system" BOOLEAN NOT NULL DEFAULT FALSE,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("parent_id") REFERENCES "account_groups" ("id") ON DELETE SET NULL,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_acc_groups_biz_code" ON "account_groups" ("business_id", "code");

CREATE TABLE IF NOT EXISTS "account_ledgers" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "group_id" TEXT NOT NULL,
  "opening_balance" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "opening_type" TEXT NOT NULL DEFAULT 'debit',
  "opening_date" DATE,
  "system_key" TEXT,
  "gstin" TEXT,
  "address" TEXT,
  "phone" TEXT,
  "email" TEXT,
  "bank_name" TEXT,
  "account_number" TEXT,
  "ifsc" TEXT,
  "branch" TEXT,
  "credit_limit" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "credit_period" INTEGER NOT NULL DEFAULT 0,
  "notes" TEXT,
  "is_system" BOOLEAN NOT NULL DEFAULT FALSE,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("group_id") REFERENCES "account_groups" ("id") ON DELETE RESTRICT,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_acc_ledgers_sys" ON "account_ledgers" ("business_id", "system_key");
CREATE UNIQUE INDEX IF NOT EXISTS "idx_acc_ledgers_biz_code" ON "account_ledgers" ("business_id", "code");

CREATE TABLE IF NOT EXISTS "cash_bank_accounts" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "ledger_id" TEXT NOT NULL,
  "account_kind" TEXT NOT NULL,
  "account_name" TEXT NOT NULL,
  "bank_name" TEXT,
  "account_holder" TEXT,
  "account_number" TEXT,
  "ifsc" TEXT,
  "branch" TEXT,
  "account_type" TEXT NOT NULL DEFAULT 'current',
  "opening_balance" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "opening_date" DATE,
  "is_default" BOOLEAN NOT NULL DEFAULT FALSE,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("ledger_id") REFERENCES "account_ledgers" ("id") ON DELETE RESTRICT,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_cb_biz" ON "cash_bank_accounts" ("business_id", "account_kind", "is_active");

CREATE TABLE IF NOT EXISTS "cost_centres" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'Department',
  "description" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_cost_centres_biz" ON "cost_centres" ("business_id", "code");

CREATE TABLE IF NOT EXISTS "income_expense_categories" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "parent_id" TEXT,
  "ledger_id" TEXT,
  "is_system" BOOLEAN NOT NULL DEFAULT FALSE,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("ledger_id") REFERENCES "account_ledgers" ("id") ON DELETE SET NULL,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_ie_cat_biz" ON "income_expense_categories" ("business_id", "kind", "is_active");

CREATE TABLE IF NOT EXISTS "sales_invoices" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "invoice_no" TEXT NOT NULL,
  "customer_id" TEXT,
  "customer_name" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "subtotal" NUMERIC(14, 2) NOT NULL,
  "tax_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "return_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "total_amount" NUMERIC(14, 2) NOT NULL,
  "invoice_date" DATE NOT NULL,
  "due_date" DATE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "customer_phone" TEXT,
  "customer_gstin" TEXT,
  "customer_address" TEXT,
  "discount_type" TEXT NOT NULL DEFAULT 'fixed',
  "discount_value" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "discount_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "shipping_charges" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "cgst_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "sgst_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "igst_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "round_off" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "paid_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "balance_due" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "payment_status" TEXT NOT NULL DEFAULT 'paid',
  "is_interstate" BOOLEAN NOT NULL DEFAULT FALSE,
  "idempotency_key" TEXT,
  "created_by" TEXT,
  "created_by_name" TEXT,
  "cess_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "document_type" TEXT NOT NULL DEFAULT 'tax_invoice',
  "place_of_supply" TEXT,
  "reverse_charge" INTEGER NOT NULL DEFAULT 0,
  "gst_treatment" TEXT NOT NULL DEFAULT 'regular',
  FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE SET NULL,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_sales_biz_invno" ON "sales_invoices" ("business_id", "invoice_no");
CREATE UNIQUE INDEX IF NOT EXISTS "idx_sales_biz_idempotency" ON "sales_invoices" ("business_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "idx_sales_biz_date" ON "sales_invoices" ("business_id", "invoice_date", "status");

CREATE TABLE IF NOT EXISTS "sales_items" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "invoice_id" TEXT NOT NULL,
  "product_id" TEXT,
  "product_name" TEXT NOT NULL,
  "quantity" NUMERIC(12, 3) NOT NULL,
  "unit_price" NUMERIC(14, 2) NOT NULL,
  "cost_price" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "line_total" NUMERIC(14, 2) NOT NULL,
  "description" TEXT,
  "sku" TEXT,
  "hsn_code" TEXT,
  "unit" TEXT NOT NULL DEFAULT 'pcs',
  "gst_rate" NUMERIC(6, 2) NOT NULL DEFAULT 18,
  "tax_inclusive" INTEGER NOT NULL DEFAULT 0,
  "tax_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "discount_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "is_custom" BOOLEAN NOT NULL DEFAULT FALSE,
  "returned_qty" NUMERIC(12, 3) NOT NULL DEFAULT 0,
  "cess_rate" NUMERIC(6, 2) NOT NULL DEFAULT 0,
  "cess_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "supply_type" TEXT NOT NULL DEFAULT 'taxable',
  FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE SET NULL,
  FOREIGN KEY ("invoice_id") REFERENCES "sales_invoices" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_sales_items_biz" ON "sales_items" ("business_id", "invoice_id");

CREATE TABLE IF NOT EXISTS "invoice_payments" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "invoice_id" TEXT NOT NULL,
  "amount" NUMERIC(14, 2) NOT NULL,
  "payment_method" TEXT NOT NULL,
  "reference_no" TEXT,
  "account_name" TEXT,
  "status" TEXT NOT NULL DEFAULT 'confirmed',
  "recorded_by" TEXT,
  "recorded_by_name" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("invoice_id") REFERENCES "sales_invoices" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_payments_biz_inv" ON "invoice_payments" ("business_id", "invoice_id");

CREATE TABLE IF NOT EXISTS "sales_returns" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "invoice_id" TEXT NOT NULL,
  "product_id" TEXT,
  "product_name" TEXT NOT NULL,
  "quantity" NUMERIC(12, 3) NOT NULL,
  "condition" TEXT NOT NULL DEFAULT 'sellable',
  "refund_amount" NUMERIC(14, 2) NOT NULL,
  "reason" TEXT,
  "created_by" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE SET NULL,
  FOREIGN KEY ("invoice_id") REFERENCES "sales_invoices" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_returns_biz_inv" ON "sales_returns" ("business_id", "invoice_id");

CREATE TABLE IF NOT EXISTS "customer_ledger" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "customer_id" TEXT NOT NULL,
  "invoice_id" TEXT,
  "payment_id" TEXT,
  "reference_no" TEXT,
  "entry_type" TEXT NOT NULL,
  "debit" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "credit" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "balance_after" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("invoice_id") REFERENCES "sales_invoices" ("id") ON DELETE SET NULL,
  FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_cust_ledger_biz" ON "customer_ledger" ("business_id", "customer_id", "created_at");

CREATE TABLE IF NOT EXISTS "customer_payments" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "customer_id" TEXT NOT NULL,
  "amount" NUMERIC(14, 2) NOT NULL,
  "unallocated_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "payment_method" TEXT NOT NULL,
  "deposit_account" TEXT,
  "reference_no" TEXT,
  "payment_date" DATE NOT NULL,
  "notes" TEXT,
  "recorded_by" TEXT,
  "recorded_by_name" TEXT,
  "idempotency_key" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_cust_pay_idem" ON "customer_payments" ("business_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "idx_cust_pay_biz" ON "customer_payments" ("business_id", "customer_id", "created_at");

CREATE TABLE IF NOT EXISTS "purchase_invoices" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "bill_no" TEXT NOT NULL,
  "supplier_id" TEXT,
  "supplier_name" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "return_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "total_amount" NUMERIC(14, 2) NOT NULL,
  "bill_date" DATE NOT NULL,
  "due_date" DATE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "supplier_phone" TEXT,
  "supplier_gstin" TEXT,
  "supplier_address" TEXT,
  "supplier_state" TEXT,
  "supplier_invoice_no" TEXT,
  "reference_no" TEXT,
  "subtotal" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "discount_type" TEXT NOT NULL DEFAULT 'fixed',
  "discount_value" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "discount_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "shipping_charges" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "cgst_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "sgst_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "igst_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "tax_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "round_off" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "paid_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "balance_due" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "payment_status" TEXT NOT NULL DEFAULT 'paid',
  "is_interstate" BOOLEAN NOT NULL DEFAULT FALSE,
  "idempotency_key" TEXT,
  "created_by" TEXT,
  "created_by_name" TEXT,
  "updated_at" TIMESTAMPTZ,
  "cess_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "document_type" TEXT NOT NULL DEFAULT 'tax_invoice',
  "place_of_supply" TEXT,
  "reverse_charge" INTEGER NOT NULL DEFAULT 0,
  "gst_treatment" TEXT NOT NULL DEFAULT 'regular',
  FOREIGN KEY ("supplier_id") REFERENCES "suppliers" ("id") ON DELETE SET NULL,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_pur_biz_billno" ON "purchase_invoices" ("business_id", "bill_no");
CREATE UNIQUE INDEX IF NOT EXISTS "idx_pur_biz_idempotency" ON "purchase_invoices" ("business_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "idx_purchase_biz_date" ON "purchase_invoices" ("business_id", "bill_date", "status");

CREATE TABLE IF NOT EXISTS "purchase_items" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "purchase_id" TEXT NOT NULL,
  "product_id" TEXT,
  "product_name" TEXT NOT NULL,
  "sku" TEXT,
  "hsn_code" TEXT,
  "unit" TEXT NOT NULL DEFAULT 'pcs',
  "quantity" NUMERIC(12, 3) NOT NULL,
  "unit_rate" NUMERIC(6, 2) NOT NULL,
  "discount_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "gst_rate" NUMERIC(6, 2) NOT NULL DEFAULT 18,
  "tax_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "line_total" NUMERIC(14, 2) NOT NULL,
  "returned_qty" NUMERIC(12, 3) NOT NULL DEFAULT 0,
  "cess_rate" NUMERIC(6, 2) NOT NULL DEFAULT 0,
  "cess_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "supply_type" TEXT NOT NULL DEFAULT 'taxable',
  FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE SET NULL,
  FOREIGN KEY ("purchase_id") REFERENCES "purchase_invoices" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_purchase_items_biz" ON "purchase_items" ("business_id", "purchase_id");

CREATE TABLE IF NOT EXISTS "purchase_payments" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "purchase_id" TEXT NOT NULL,
  "amount" NUMERIC(14, 2) NOT NULL,
  "payment_method" TEXT NOT NULL,
  "reference_no" TEXT,
  "account_name" TEXT,
  "status" TEXT NOT NULL DEFAULT 'confirmed',
  "recorded_by" TEXT,
  "recorded_by_name" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("purchase_id") REFERENCES "purchase_invoices" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_pur_pay_biz" ON "purchase_payments" ("business_id", "purchase_id");

CREATE TABLE IF NOT EXISTS "purchase_returns" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "purchase_id" TEXT NOT NULL,
  "product_id" TEXT,
  "product_name" TEXT NOT NULL,
  "quantity" NUMERIC(12, 3) NOT NULL,
  "refund_amount" NUMERIC(14, 2) NOT NULL,
  "reason" TEXT,
  "created_by" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE SET NULL,
  FOREIGN KEY ("purchase_id") REFERENCES "purchase_invoices" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_pur_ret_biz" ON "purchase_returns" ("business_id", "purchase_id");

CREATE TABLE IF NOT EXISTS "purchase_orders" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "po_no" TEXT NOT NULL,
  "supplier_id" TEXT NOT NULL,
  "supplier_name" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "order_date" DATE NOT NULL,
  "expected_date" DATE,
  "subtotal" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "tax_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "total_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "terms" TEXT,
  "notes" TEXT,
  "approved_by" TEXT,
  "created_by" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ,
  FOREIGN KEY ("supplier_id") REFERENCES "suppliers" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_po_biz" ON "purchase_orders" ("business_id", "supplier_id", "status");

CREATE TABLE IF NOT EXISTS "purchase_order_items" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "po_id" TEXT NOT NULL,
  "product_id" TEXT,
  "product_name" TEXT NOT NULL,
  "unit" TEXT NOT NULL DEFAULT 'pcs',
  "ordered_qty" NUMERIC(12, 3) NOT NULL,
  "received_qty" NUMERIC(12, 3) NOT NULL DEFAULT 0,
  "unit_rate" NUMERIC(6, 2) NOT NULL,
  "gst_rate" NUMERIC(6, 2) NOT NULL DEFAULT 18,
  "line_total" NUMERIC(14, 2) NOT NULL,
  FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE SET NULL,
  FOREIGN KEY ("po_id") REFERENCES "purchase_orders" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "supplier_ledger" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "supplier_id" TEXT NOT NULL,
  "purchase_id" TEXT,
  "reference_no" TEXT,
  "entry_type" TEXT NOT NULL,
  "debit" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "credit" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "balance_after" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("purchase_id") REFERENCES "purchase_invoices" ("id") ON DELETE SET NULL,
  FOREIGN KEY ("supplier_id") REFERENCES "suppliers" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_sup_ledger_biz" ON "supplier_ledger" ("business_id", "supplier_id", "created_at");

CREATE TABLE IF NOT EXISTS "supplier_payments" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "supplier_id" TEXT NOT NULL,
  "amount" NUMERIC(14, 2) NOT NULL,
  "unallocated_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "payment_method" TEXT NOT NULL,
  "source_account" TEXT,
  "reference_no" TEXT,
  "payment_date" DATE NOT NULL,
  "notes" TEXT,
  "recorded_by" TEXT,
  "recorded_by_name" TEXT,
  "idempotency_key" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("supplier_id") REFERENCES "suppliers" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_sup_pay_idem" ON "supplier_payments" ("business_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "idx_sup_pay_biz" ON "supplier_payments" ("business_id", "supplier_id", "created_at");

CREATE TABLE IF NOT EXISTS "expenses" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "amount" NUMERIC(14, 2) NOT NULL,
  "expense_date" DATE NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "category" TEXT NOT NULL DEFAULT 'Other Expenses',
  "ledger_id" TEXT,
  "payment_account_id" TEXT,
  "payment_method" TEXT NOT NULL DEFAULT 'cash',
  "vendor_name" TEXT,
  "reference_no" TEXT,
  "gst_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "itc_eligible" INTEGER NOT NULL DEFAULT 0,
  "cost_centre_id" TEXT,
  "voucher_id" TEXT,
  "status" TEXT NOT NULL DEFAULT 'posted',
  "notes" TEXT,
  "created_by" TEXT,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_expenses_biz_date" ON "expenses" ("business_id", "expense_date");

CREATE TABLE IF NOT EXISTS "accounting_vouchers" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "voucher_no" TEXT NOT NULL,
  "voucher_type" TEXT NOT NULL,
  "voucher_date" DATE NOT NULL,
  "total_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "narration" TEXT,
  "reference_no" TEXT,
  "source_type" TEXT,
  "source_id" TEXT,
  "status" TEXT NOT NULL DEFAULT 'posted',
  "reversed_voucher_id" TEXT,
  "reversal_reason" TEXT,
  "idempotency_key" TEXT,
  "created_by" TEXT,
  "created_by_name" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_vouchers_biz_date" ON "accounting_vouchers" ("business_id", "voucher_date", "voucher_type");
CREATE UNIQUE INDEX IF NOT EXISTS "idx_vouchers_idem" ON "accounting_vouchers" ("business_id", "idempotency_key");
CREATE UNIQUE INDEX IF NOT EXISTS "idx_vouchers_biz_no" ON "accounting_vouchers" ("business_id", "voucher_no");

CREATE TABLE IF NOT EXISTS "accounting_entries" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "voucher_id" TEXT NOT NULL,
  "ledger_id" TEXT NOT NULL,
  "cost_centre_id" TEXT,
  "entry_date" DATE NOT NULL,
  "debit" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "credit" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "debit_paise" INTEGER NOT NULL DEFAULT 0,
  "credit_paise" INTEGER NOT NULL DEFAULT 0,
  "narration" TEXT,
  "reconciled" INTEGER NOT NULL DEFAULT 0,
  "reconciliation_date" DATE,
  "reconciliation_ref" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("cost_centre_id") REFERENCES "cost_centres" ("id") ON DELETE SET NULL,
  FOREIGN KEY ("ledger_id") REFERENCES "account_ledgers" ("id") ON DELETE RESTRICT,
  FOREIGN KEY ("voucher_id") REFERENCES "accounting_vouchers" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_entries_voucher" ON "accounting_entries" ("voucher_id");
CREATE INDEX IF NOT EXISTS "idx_entries_biz_ledger" ON "accounting_entries" ("business_id", "ledger_id", "entry_date");

CREATE TABLE IF NOT EXISTS "bank_reconciliations" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "bank_account_id" TEXT NOT NULL,
  "recon_date" DATE NOT NULL,
  "statement_opening" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "statement_closing" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "book_closing" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "difference" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "matched_count" INTEGER NOT NULL DEFAULT 0,
  "unmatched_count" INTEGER NOT NULL DEFAULT 0,
  "notes" TEXT,
  "created_by" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("bank_account_id") REFERENCES "cash_bank_accounts" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_bank_recon_biz" ON "bank_reconciliations" ("business_id", "bank_account_id", "recon_date");

CREATE TABLE IF NOT EXISTS "activities" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "entity_name" TEXT NOT NULL,
  "amount" NUMERIC(14, 2),
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_activities_biz" ON "activities" ("business_id", "created_at");

CREATE TABLE IF NOT EXISTS "audit_logs" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "user_id" TEXT,
  "user_name" TEXT,
  "user_role" TEXT,
  "module" TEXT NOT NULL,
  "action_type" TEXT NOT NULL,
  "entity_type" TEXT,
  "entity_id" TEXT,
  "transaction_ref" TEXT,
  "description" TEXT NOT NULL,
  "before_state" TEXT,
  "after_state" TEXT,
  "metadata" TEXT,
  "status" TEXT NOT NULL DEFAULT 'success',
  "idempotency_key" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_audit_idem" ON "audit_logs" ("business_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "idx_audit_biz_mod" ON "audit_logs" ("business_id", "module", "action_type");
CREATE INDEX IF NOT EXISTS "idx_audit_biz_date" ON "audit_logs" ("business_id", "created_at");

CREATE TABLE IF NOT EXISTS "business_backups" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "export_type" TEXT NOT NULL DEFAULT 'full_json',
  "record_count" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'completed',
  "created_by" TEXT,
  "created_by_name" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_backups_biz" ON "business_backups" ("business_id", "created_at");

CREATE TABLE IF NOT EXISTS "business_preferences" (
  "business_id" TEXT PRIMARY KEY,
  "invoice_number_format" TEXT NOT NULL DEFAULT '{PREFIX}-{FY}-{SEQ}',
  "auto_invoice_numbering" INTEGER NOT NULL DEFAULT 1,
  "default_due_days" INTEGER NOT NULL DEFAULT 15,
  "default_invoice_notes" TEXT NOT NULL DEFAULT 'Thank you for your business!',
  "default_terms" TEXT NOT NULL DEFAULT 'Goods once sold will not be taken back without original bill.',
  "date_format" TEXT NOT NULL DEFAULT 'DD/MM/YYYY',
  "decimal_precision" INTEGER NOT NULL DEFAULT 2,
  "show_logo" INTEGER NOT NULL DEFAULT 1,
  "show_hsn" INTEGER NOT NULL DEFAULT 1,
  "show_tax_breakdown" INTEGER NOT NULL DEFAULT 1,
  "show_bank_details" INTEGER NOT NULL DEFAULT 0,
  "show_upi_qr" INTEGER NOT NULL DEFAULT 0,
  "show_signature" INTEGER NOT NULL DEFAULT 1,
  "invoice_footer" TEXT NOT NULL DEFAULT 'This is a computer-generated invoice.',
  "default_sales_doc_type" TEXT NOT NULL DEFAULT 'tax_invoice',
  "default_purchase_doc_type" TEXT NOT NULL DEFAULT 'tax_invoice',
  "default_payment_terms" TEXT NOT NULL DEFAULT 'Due on Receipt',
  "default_sales_discount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "default_purchase_discount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "default_price_type" TEXT NOT NULL DEFAULT 'exclusive',
  "require_customer_for_sales" INTEGER NOT NULL DEFAULT 0,
  "require_supplier_for_purchases" INTEGER NOT NULL DEFAULT 1,
  "auto_stock_update" INTEGER NOT NULL DEFAULT 1,
  "stock_valuation_method" TEXT NOT NULL DEFAULT 'weighted_average',
  "default_low_stock_threshold" INTEGER NOT NULL DEFAULT 10,
  "default_unit" TEXT NOT NULL DEFAULT 'pcs',
  "batch_tracking" INTEGER NOT NULL DEFAULT 0,
  "expiry_tracking" INTEGER NOT NULL DEFAULT 0,
  "serial_tracking" INTEGER NOT NULL DEFAULT 0,
  "warehouse_enabled" INTEGER NOT NULL DEFAULT 0,
  "default_payment_method" TEXT NOT NULL DEFAULT 'cash',
  "upi_id" TEXT,
  "bank_name" TEXT,
  "account_holder" TEXT,
  "account_number" TEXT,
  "ifsc" TEXT,
  "branch_name" TEXT,
  "payment_reminders_enabled" INTEGER NOT NULL DEFAULT 1,
  "notify_invoice" INTEGER NOT NULL DEFAULT 1,
  "notify_payment_received" INTEGER NOT NULL DEFAULT 1,
  "notify_payment_due" INTEGER NOT NULL DEFAULT 1,
  "notify_low_stock" INTEGER NOT NULL DEFAULT 1,
  "notify_purchase" INTEGER NOT NULL DEFAULT 1,
  "notify_daily_summary" INTEGER NOT NULL DEFAULT 0,
  "channel_in_app" INTEGER NOT NULL DEFAULT 1,
  "channel_email" INTEGER NOT NULL DEFAULT 0,
  "channel_whatsapp" INTEGER NOT NULL DEFAULT 0,
  "updated_by" TEXT,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "invoice_template_id" TEXT NOT NULL DEFAULT 'classic_business',
  "invoice_primary_color" TEXT NOT NULL DEFAULT '#172033',
  "invoice_secondary_color" TEXT NOT NULL DEFAULT '#3478F6',
  "invoice_paper_size" TEXT NOT NULL DEFAULT 'A4',
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "calendar_events" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "event_date" DATE NOT NULL,
  "event_type" TEXT NOT NULL DEFAULT 'reminder',
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_calendar_biz_date" ON "calendar_events" ("business_id", "event_date");

CREATE TABLE IF NOT EXISTS "gst_business_configs" (
  "business_id" TEXT PRIMARY KEY,
  "legal_name" TEXT NOT NULL DEFAULT '',
  "trade_name" TEXT NOT NULL DEFAULT '',
  "gstin" TEXT,
  "registration_type" TEXT NOT NULL DEFAULT 'regular',
  "state" TEXT,
  "state_code" TEXT,
  "principal_address" TEXT,
  "additional_locations" TEXT,
  "registration_date" DATE,
  "financial_year" TEXT NOT NULL DEFAULT '2026-27',
  "filing_frequency" TEXT NOT NULL DEFAULT 'monthly',
  "composition_scheme" INTEGER NOT NULL DEFAULT 0,
  "composition_rate" NUMERIC(6, 2) NOT NULL DEFAULT 1,
  "gst_enabled" INTEGER NOT NULL DEFAULT 1,
  "default_tax_inclusive" INTEGER NOT NULL DEFAULT 0,
  "default_place_of_supply" TEXT,
  "default_invoice_type" TEXT NOT NULL DEFAULT 'tax_invoice',
  "hsn_required" INTEGER NOT NULL DEFAULT 1,
  "rounding_rule" TEXT NOT NULL DEFAULT 'nearest',
  "einvoice_enabled" INTEGER NOT NULL DEFAULT 0,
  "einvoice_threshold" NUMERIC(14, 2) NOT NULL DEFAULT 50000000,
  "eway_bill_enabled" INTEGER NOT NULL DEFAULT 0,
  "eway_bill_threshold" NUMERIC(14, 2) NOT NULL DEFAULT 50000,
  "verification_status" TEXT NOT NULL DEFAULT 'unverified',
  "verification_provider" TEXT,
  "verified_at" TIMESTAMPTZ,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "gst_einvoices" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "sales_invoice_id" TEXT NOT NULL,
  "invoice_number" TEXT NOT NULL,
  "irn" TEXT,
  "ack_no" TEXT,
  "ack_date" DATE,
  "signed_qr_data" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "error_message" TEXT,
  "payload_json" TEXT,
  "response_json" TEXT,
  "idempotency_key" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("sales_invoice_id") REFERENCES "sales_invoices" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_einv_idem" ON "gst_einvoices" ("business_id", "idempotency_key");
CREATE UNIQUE INDEX IF NOT EXISTS "idx_einv_invoice" ON "gst_einvoices" ("business_id", "sales_invoice_id");

CREATE TABLE IF NOT EXISTS "gst_eway_bills" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "document_type" TEXT NOT NULL DEFAULT 'tax_invoice',
  "document_id" TEXT NOT NULL,
  "document_number" TEXT NOT NULL,
  "ewb_no" TEXT,
  "valid_from" TEXT,
  "valid_until" TEXT,
  "transporter_name" TEXT,
  "transporter_id" TEXT,
  "vehicle_number" TEXT,
  "transport_mode" TEXT NOT NULL DEFAULT 'road',
  "distance_km" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "dispatch_from" TEXT,
  "ship_to" TEXT,
  "consignment_value" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "error_message" TEXT,
  "payload_json" TEXT,
  "response_json" TEXT,
  "idempotency_key" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_ewb_idem" ON "gst_eway_bills" ("business_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "idx_ewb_biz_doc" ON "gst_eway_bills" ("business_id", "document_id");

CREATE TABLE IF NOT EXISTS "gst_itc_records" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "purchase_invoice_id" TEXT NOT NULL,
  "supplier_gstin" TEXT,
  "supplier_invoice_no" TEXT,
  "invoice_date" DATE NOT NULL,
  "taxable_value" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "cgst" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "sgst" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "igst" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "cess" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "eligibility" TEXT NOT NULL DEFAULT 'pending_review',
  "reconciliation_status" TEXT NOT NULL DEFAULT 'pending',
  "reversal_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "reason" TEXT,
  "updated_by" TEXT,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("purchase_invoice_id") REFERENCES "purchase_invoices" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_itc_purchase" ON "gst_itc_records" ("business_id", "purchase_invoice_id");

CREATE TABLE IF NOT EXISTS "gst_reconciliation_records" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "recon_type" TEXT NOT NULL,
  "return_period" TEXT NOT NULL,
  "external_ref" TEXT,
  "external_gstin" TEXT,
  "external_date" DATE,
  "external_taxable" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "external_tax" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "internal_invoice_id" TEXT,
  "internal_taxable" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "internal_tax" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "match_status" TEXT NOT NULL,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_recon_biz_period" ON "gst_reconciliation_records" ("business_id", "recon_type", "return_period");

CREATE TABLE IF NOT EXISTS "gst_tax_rules" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "tax_category" TEXT NOT NULL,
  "rate" NUMERIC(6, 2) NOT NULL,
  "cess_rate" NUMERIC(6, 2) NOT NULL DEFAULT 0,
  "effective_from" TEXT NOT NULL,
  "effective_until" TEXT,
  "supply_type" TEXT NOT NULL DEFAULT 'all',
  "hsn_sac_code" TEXT,
  "business_category" TEXT NOT NULL DEFAULT 'regular',
  "notification_ref" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "last_verified_date" DATE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_gst_rules_biz" ON "gst_tax_rules" ("business_id", "is_active", "effective_from");

CREATE TABLE IF NOT EXISTS "hsn_sac_master" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "code_type" TEXT NOT NULL DEFAULT 'HSN',
  "description" TEXT NOT NULL,
  "gst_rate" NUMERIC(6, 2) NOT NULL DEFAULT 18,
  "cess_rate" NUMERIC(6, 2) NOT NULL DEFAULT 0,
  "unit" TEXT NOT NULL DEFAULT 'pcs',
  "status" TEXT NOT NULL DEFAULT 'active',
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_hsn_biz_code" ON "hsn_sac_master" ("business_id", "code");

CREATE TABLE IF NOT EXISTS "invoice_verification_tokens" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "invoice_id" TEXT NOT NULL,
  "token" TEXT NOT NULL,
  "is_revoked" BOOLEAN NOT NULL DEFAULT FALSE,
  "revoked_reason" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "revoked_at" TIMESTAMPTZ,
  FOREIGN KEY ("invoice_id") REFERENCES "sales_invoices" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_ivt_token" ON "invoice_verification_tokens" ("token");
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_invoice_verification_tokens_3" ON "invoice_verification_tokens" ("business_id", "invoice_id");
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_invoice_verification_tokens_2" ON "invoice_verification_tokens" ("token");

CREATE TABLE IF NOT EXISTS "invoice_otp_sessions" (
  "id" TEXT PRIMARY KEY,
  "token_id" TEXT NOT NULL,
  "business_id" TEXT NOT NULL,
  "invoice_id" TEXT NOT NULL,
  "phone_hash" TEXT NOT NULL,
  "otp_hash" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "verified" INTEGER NOT NULL DEFAULT 0,
  "access_token" TEXT,
  "otp_expires_at" TIMESTAMPTZ NOT NULL,
  "access_expires_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("invoice_id") REFERENCES "sales_invoices" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("token_id") REFERENCES "invoice_verification_tokens" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_ios_access" ON "invoice_otp_sessions" ("access_token");

CREATE TABLE IF NOT EXISTS "notifications" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'info',
  "is_read" BOOLEAN NOT NULL DEFAULT FALSE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_notifications_biz" ON "notifications" ("business_id", "is_read");

CREATE TABLE IF NOT EXISTS "party_credit_configs" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "party_type" TEXT NOT NULL,
  "party_id" TEXT NOT NULL,
  "credit_limit" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "max_credit_days" INTEGER NOT NULL DEFAULT 30,
  "warning_threshold_pct" NUMERIC(6, 2) NOT NULL DEFAULT 80,
  "block_credit_sales" INTEGER NOT NULL DEFAULT 0,
  "payment_terms" TEXT DEFAULT 'Net 30',
  "updated_by" TEXT,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_party_credit_configs_2" ON "party_credit_configs" ("business_id", "party_type", "party_id");

CREATE TABLE IF NOT EXISTS "party_documents" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "party_type" TEXT NOT NULL,
  "party_id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "doc_type" TEXT NOT NULL DEFAULT 'general',
  "file_name" TEXT NOT NULL,
  "mime_type" TEXT,
  "file_size" INTEGER NOT NULL DEFAULT 0,
  "data_url" TEXT,
  "uploaded_by" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_party_docs_lookup" ON "party_documents" ("business_id", "party_type", "party_id", "created_at");

CREATE TABLE IF NOT EXISTS "party_notes" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "party_type" TEXT NOT NULL,
  "party_id" TEXT NOT NULL,
  "note_type" TEXT NOT NULL DEFAULT 'note',
  "content" TEXT NOT NULL,
  "follow_up_date" DATE,
  "status" TEXT NOT NULL DEFAULT 'open',
  "created_by" TEXT,
  "created_by_name" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_party_notes_lookup" ON "party_notes" ("business_id", "party_type", "party_id", "created_at");

CREATE TABLE IF NOT EXISTS "payment_follow_ups" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "customer_id" TEXT NOT NULL,
  "invoice_id" TEXT,
  "follow_up_type" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "follow_up_date" DATE NOT NULL,
  "next_follow_up_date" DATE,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "whatsapp_status" TEXT,
  "reminder_completed" INTEGER NOT NULL DEFAULT 0,
  "completed_at" TIMESTAMPTZ,
  "idempotency_key" TEXT,
  "created_by" TEXT,
  "created_by_name" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("invoice_id") REFERENCES "sales_invoices" ("id") ON DELETE SET NULL,
  FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_pfu_idem" ON "payment_follow_ups" ("business_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "idx_pfu_biz_next" ON "payment_follow_ups" ("business_id", "next_follow_up_date", "reminder_completed");
CREATE INDEX IF NOT EXISTS "idx_pfu_biz_cust" ON "payment_follow_ups" ("business_id", "customer_id", "created_at");

CREATE TABLE IF NOT EXISTS "platform_settings" (
  "key" TEXT PRIMARY KEY,
  "value" TEXT NOT NULL,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "public_support_queries" (
  "id" TEXT PRIMARY KEY,
  "query_no" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "phone" TEXT,
  "subject" TEXT NOT NULL DEFAULT 'Website Support Inquiry',
  "message" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "admin_note" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_public_support_queries_2" ON "public_support_queries" ("query_no");

CREATE TABLE IF NOT EXISTS "saas_addons" (
  "id" TEXT PRIMARY KEY,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "price" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "billing_cycle" TEXT NOT NULL DEFAULT 'monthly',
  "feature_code" TEXT,
  "quota_increment" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_saas_addons_2" ON "saas_addons" ("code");

CREATE TABLE IF NOT EXISTS "saas_announcements" (
  "id" TEXT PRIMARY KEY,
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "type" TEXT NOT NULL DEFAULT 'info',
  "target_audience" TEXT NOT NULL DEFAULT 'all',
  "target_plan" TEXT,
  "priority" TEXT NOT NULL DEFAULT 'normal',
  "start_date" DATE,
  "end_date" DATE,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "placement" TEXT NOT NULL DEFAULT 'ticker',
  "template_key" TEXT,
  "cta_label" TEXT,
  "cta_href" TEXT
);

CREATE TABLE IF NOT EXISTS "saas_coupons" (
  "id" TEXT PRIMARY KEY,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "campaign_name" TEXT,
  "discount_type" TEXT NOT NULL DEFAULT 'percentage',
  "discount_value" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "max_discount_cap" NUMERIC(14, 2),
  "min_order_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "max_redemptions" INTEGER,
  "max_per_business" INTEGER NOT NULL DEFAULT 1,
  "redeemed_count" INTEGER NOT NULL DEFAULT 0,
  "applicable_plans_json" TEXT NOT NULL DEFAULT '[]',
  "applicable_cycles_json" TEXT NOT NULL DEFAULT '[]',
  "new_customers_only" INTEGER NOT NULL DEFAULT 0,
  "stackable" INTEGER NOT NULL DEFAULT 0,
  "start_date" DATE,
  "expiry_date" DATE,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_saas_coupons_2" ON "saas_coupons" ("code");

CREATE TABLE IF NOT EXISTS "saas_coupon_redemptions" (
  "id" TEXT PRIMARY KEY,
  "coupon_id" TEXT NOT NULL,
  "business_id" TEXT NOT NULL,
  "subscription_payment_id" TEXT,
  "discount_paise" INTEGER NOT NULL DEFAULT 0,
  "redeemed_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("coupon_id") REFERENCES "saas_coupons" ("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "saas_features" (
  "id" TEXT PRIMARY KEY,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "category" TEXT NOT NULL,
  "feature_type" TEXT NOT NULL DEFAULT 'boolean',
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_saas_features_2" ON "saas_features" ("code");

CREATE TABLE IF NOT EXISTS "saas_plans" (
  "id" TEXT PRIMARY KEY,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "short_description" TEXT,
  "description" TEXT,
  "badge" TEXT,
  "display_order" INTEGER NOT NULL DEFAULT 0,
  "is_recommended" BOOLEAN NOT NULL DEFAULT FALSE,
  "is_popular" BOOLEAN NOT NULL DEFAULT FALSE,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "is_visible" BOOLEAN NOT NULL DEFAULT TRUE,
  "monthly_price" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "quarterly_price" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "half_yearly_price" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "annual_price" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "setup_fee" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "trial_days" INTEGER NOT NULL DEFAULT 0,
  "grace_days" INTEGER NOT NULL DEFAULT 3,
  "tax_rate" NUMERIC(6, 2) NOT NULL DEFAULT 18,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "gst_enabled" INTEGER NOT NULL DEFAULT 0,
  "gst_rate" NUMERIC(6, 2) NOT NULL DEFAULT 18
);
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_saas_plans_2" ON "saas_plans" ("slug");

CREATE TABLE IF NOT EXISTS "saas_plan_entitlements" (
  "id" TEXT PRIMARY KEY,
  "plan_id" TEXT NOT NULL,
  "feature_code" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT TRUE,
  "limit_value" NUMERIC(14, 2),
  FOREIGN KEY ("plan_id") REFERENCES "saas_plans" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_saas_plan_entitlements_2" ON "saas_plan_entitlements" ("plan_id", "feature_code");

CREATE TABLE IF NOT EXISTS "saas_plan_versions" (
  "id" TEXT PRIMARY KEY,
  "plan_id" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "pricing_snapshot_json" TEXT NOT NULL,
  "changed_by" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("plan_id") REFERENCES "saas_plans" ("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "saas_platform_audit_logs" (
  "id" TEXT PRIMARY KEY,
  "actor_email" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "target_type" TEXT NOT NULL,
  "target_id" TEXT,
  "business_id" TEXT,
  "before_json" TEXT,
  "after_json" TEXT,
  "reason" TEXT,
  "correlation_id" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "saas_rate_limit_policies" (
  "id" TEXT PRIMARY KEY,
  "endpoint_group" TEXT NOT NULL,
  "max_requests" INTEGER NOT NULL DEFAULT 60,
  "window_seconds" INTEGER NOT NULL DEFAULT 60,
  "burst_limit" INTEGER NOT NULL DEFAULT 10,
  "scope" TEXT NOT NULL DEFAULT 'ip',
  "enforcement_mode" TEXT NOT NULL DEFAULT 'block',
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_saas_rate_limit_policies_2" ON "saas_rate_limit_policies" ("endpoint_group");

CREATE TABLE IF NOT EXISTS "saas_support_tickets" (
  "id" TEXT PRIMARY KEY,
  "ticket_no" TEXT NOT NULL,
  "business_id" TEXT NOT NULL,
  "user_id" TEXT,
  "subject" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'general',
  "priority" TEXT NOT NULL DEFAULT 'medium',
  "status" TEXT NOT NULL DEFAULT 'open',
  "assigned_admin" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_saas_support_tickets_2" ON "saas_support_tickets" ("ticket_no");

CREATE TABLE IF NOT EXISTS "saas_support_replies" (
  "id" TEXT PRIMARY KEY,
  "ticket_id" TEXT NOT NULL,
  "author_type" TEXT NOT NULL DEFAULT 'admin',
  "author_name" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "is_internal_note" BOOLEAN NOT NULL DEFAULT FALSE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("ticket_id") REFERENCES "saas_support_tickets" ("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "saas_usage_overrides" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "feature_code" TEXT NOT NULL,
  "limit_value" NUMERIC(14, 2),
  "reason" TEXT,
  "updated_by" TEXT,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_saas_usage_overrides_2" ON "saas_usage_overrides" ("business_id", "feature_code");

CREATE TABLE IF NOT EXISTS "sales_quotations" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "quotation_no" TEXT NOT NULL,
  "quotation_date" DATE NOT NULL,
  "valid_until" TEXT,
  "customer_id" TEXT,
  "customer_name" TEXT NOT NULL,
  "customer_phone" TEXT,
  "customer_gstin" TEXT,
  "customer_address" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "subtotal" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "discount_type" TEXT NOT NULL DEFAULT 'fixed',
  "discount_value" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "discount_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "tax_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "shipping_charges" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "total_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "terms" TEXT,
  "notes" TEXT,
  "converted_invoice_id" TEXT,
  "converted_invoice_no" TEXT,
  "converted_at" TIMESTAMPTZ,
  "created_by" TEXT,
  "created_by_name" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "is_interstate" BOOLEAN NOT NULL DEFAULT FALSE,
  "cgst_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "sgst_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "igst_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "round_off" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "round_off_enabled" INTEGER NOT NULL DEFAULT 1,
  "amount_in_words" TEXT,
  FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE SET NULL,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_quotations_biz" ON "sales_quotations" ("business_id", "quotation_date", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_sales_quotations_2" ON "sales_quotations" ("business_id", "quotation_no");

CREATE TABLE IF NOT EXISTS "sales_quotation_items" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "quotation_id" TEXT NOT NULL,
  "product_id" TEXT,
  "product_name" TEXT NOT NULL,
  "sku" TEXT,
  "hsn_code" TEXT,
  "unit" TEXT NOT NULL DEFAULT 'pcs',
  "quantity" NUMERIC(12, 3) NOT NULL DEFAULT 1,
  "unit_price" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "discount_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "gst_rate" NUMERIC(6, 2) NOT NULL DEFAULT 0,
  "tax_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "line_total" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "discount_type" TEXT NOT NULL DEFAULT 'fixed',
  "discount_value" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "tax_inclusive" INTEGER NOT NULL DEFAULT 0,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE SET NULL,
  FOREIGN KEY ("quotation_id") REFERENCES "sales_quotations" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_qitems_qid" ON "sales_quotation_items" ("quotation_id");

CREATE TABLE IF NOT EXISTS "saved_custom_reports" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "module" TEXT NOT NULL,
  "report_type" TEXT NOT NULL DEFAULT 'summary',
  "columns_json" TEXT NOT NULL DEFAULT '[]',
  "filters_json" TEXT NOT NULL DEFAULT '{}',
  "group_by" TEXT,
  "sort_by" TEXT,
  "sort_dir" TEXT NOT NULL DEFAULT 'desc',
  "schedule_cron" TEXT,
  "created_by" TEXT,
  "created_by_name" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_scr_biz" ON "saved_custom_reports" ("business_id", "updated_at");

CREATE TABLE IF NOT EXISTS "seo_blog_posts" (
  "id" TEXT PRIMARY KEY,
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "excerpt" TEXT NOT NULL,
  "content_md" TEXT NOT NULL,
  "featured_image" TEXT,
  "author_name" TEXT NOT NULL DEFAULT 'Mera Vyapar Editorial Team',
  "category" TEXT NOT NULL DEFAULT 'Billing Software Guides',
  "tags_json" TEXT NOT NULL DEFAULT '[]',
  "seo_title" TEXT,
  "seo_description" TEXT,
  "canonical_url" TEXT,
  "og_image" TEXT,
  "status" TEXT NOT NULL DEFAULT 'published',
  "published_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_seo_blog_posts_2" ON "seo_blog_posts" ("slug");

CREATE TABLE IF NOT EXISTS "seo_keyword_map" (
  "id" TEXT PRIMARY KEY,
  "cluster_name" TEXT NOT NULL,
  "intent" TEXT NOT NULL DEFAULT 'commercial',
  "primary_keyword" TEXT NOT NULL,
  "secondary_keywords" TEXT NOT NULL DEFAULT '',
  "target_url" TEXT NOT NULL,
  "notes" TEXT,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "seo_pages" (
  "id" TEXT PRIMARY KEY,
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "canonical_url" TEXT,
  "robots_index" INTEGER NOT NULL DEFAULT 1,
  "robots_follow" INTEGER NOT NULL DEFAULT 1,
  "og_title" TEXT,
  "og_description" TEXT,
  "og_image" TEXT,
  "focus_keyword" TEXT,
  "secondary_keywords" TEXT,
  "schema_type" TEXT NOT NULL DEFAULT 'SoftwareApplication',
  "content_status" TEXT NOT NULL DEFAULT 'published',
  "h1_text" TEXT,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_seo_pages_2" ON "seo_pages" ("slug");

CREATE TABLE IF NOT EXISTS "seo_redirects" (
  "id" TEXT PRIMARY KEY,
  "source_path" TEXT NOT NULL,
  "target_path" TEXT NOT NULL,
  "status_code" INTEGER NOT NULL DEFAULT 301,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "hits" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS "sqlite_autoindex_seo_redirects_2" ON "seo_redirects" ("source_path");

CREATE TABLE IF NOT EXISTS "stock_alerts" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "product_id" TEXT NOT NULL,
  "product_name" TEXT NOT NULL,
  "alert_type" TEXT NOT NULL,
  "quantity" NUMERIC(12, 3) NOT NULL,
  "message" TEXT NOT NULL,
  "is_read" BOOLEAN NOT NULL DEFAULT FALSE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_stock_alerts_biz" ON "stock_alerts" ("business_id", "is_read", "created_at");

CREATE TABLE IF NOT EXISTS "stock_movements" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "product_id" TEXT NOT NULL,
  "movement_type" TEXT NOT NULL,
  "quantity" NUMERIC(12, 3) NOT NULL,
  "unit" TEXT NOT NULL DEFAULT 'pcs',
  "reference_id" TEXT,
  "reference_no" TEXT,
  "previous_qty" NUMERIC(12, 3) NOT NULL,
  "resulting_qty" NUMERIC(12, 3) NOT NULL,
  "user_id" TEXT,
  "user_name" TEXT,
  "reason" TEXT,
  "notes" TEXT,
  "idempotency_key" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE CASCADE,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_movements_idempotency" ON "stock_movements" ("business_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "idx_movements_biz_prod" ON "stock_movements" ("business_id", "product_id", "created_at");

CREATE TABLE IF NOT EXISTS "stock_transfers" (
  "id" TEXT PRIMARY KEY,
  "company_business_id" TEXT NOT NULL,
  "transfer_no" TEXT NOT NULL,
  "source_type" TEXT NOT NULL,
  "source_id" TEXT NOT NULL,
  "source_name" TEXT NOT NULL,
  "destination_type" TEXT NOT NULL,
  "destination_id" TEXT NOT NULL,
  "destination_name" TEXT NOT NULL,
  "transfer_date" DATE NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending_approval',
  "notes" TEXT,
  "authorized_by" TEXT,
  "idempotency_key" TEXT,
  "created_by" TEXT,
  "created_by_name" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ,
  FOREIGN KEY ("company_business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_transfers_idem" ON "stock_transfers" ("company_business_id", "idempotency_key");
CREATE UNIQUE INDEX IF NOT EXISTS "idx_transfers_no" ON "stock_transfers" ("company_business_id", "transfer_no");

CREATE TABLE IF NOT EXISTS "stock_transfer_items" (
  "id" TEXT PRIMARY KEY,
  "transfer_id" TEXT NOT NULL,
  "product_id" TEXT NOT NULL,
  "product_name" TEXT NOT NULL,
  "sku" TEXT NOT NULL,
  "requested_qty" NUMERIC(12, 3) NOT NULL,
  "dispatched_qty" NUMERIC(12, 3) NOT NULL DEFAULT 0,
  "accepted_qty" NUMERIC(12, 3) NOT NULL DEFAULT 0,
  "damaged_qty" NUMERIC(12, 3) NOT NULL DEFAULT 0,
  "rejected_qty" NUMERIC(12, 3) NOT NULL DEFAULT 0,
  "in_transit_qty" NUMERIC(12, 3) NOT NULL DEFAULT 0,
  FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE RESTRICT,
  FOREIGN KEY ("transfer_id") REFERENCES "stock_transfers" ("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "subscription_payments" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "user_id" TEXT,
  "plan_id" TEXT NOT NULL,
  "amount_paise" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "razorpay_order_id" TEXT,
  "razorpay_payment_id" TEXT,
  "razorpay_signature" TEXT,
  "status" TEXT NOT NULL DEFAULT 'created',
  "period_start" TEXT,
  "period_end" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "billing_cycle" TEXT NOT NULL DEFAULT 'monthly',
  "coupon_code" TEXT,
  "discount_paise" INTEGER NOT NULL DEFAULT 0,
  "refunded_paise" INTEGER NOT NULL DEFAULT 0,
  "gateway" TEXT NOT NULL DEFAULT 'razorpay',
  "notes" TEXT,
  FOREIGN KEY ("business_id") REFERENCES "businesses" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_sub_payments_biz" ON "subscription_payments" ("business_id", "created_at");

CREATE TABLE IF NOT EXISTS "user_preferences" (
  "user_id" TEXT PRIMARY KEY,
  "theme" TEXT NOT NULL DEFAULT 'light',
  "language" TEXT NOT NULL DEFAULT 'en-IN',
  "date_format" TEXT NOT NULL DEFAULT 'DD/MM/YYYY',
  "number_format" TEXT NOT NULL DEFAULT 'en-IN',
  "currency_format" TEXT NOT NULL DEFAULT 'INR',
  "sidebar_collapsed" INTEGER NOT NULL DEFAULT 0,
  "default_dashboard" TEXT NOT NULL DEFAULT '/dashboard',
  "table_density" TEXT NOT NULL DEFAULT 'comfortable',
  "notification_toast" INTEGER NOT NULL DEFAULT 1,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE
);

COMMIT;
