-- Mera Vyapar — 0002_rls_policies.sql
-- Transaction-scoped Row-Level Security using SET LOCAL app.current_business_id

BEGIN;

ALTER TABLE "business_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "business_members" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_business_members" ON "business_members"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "inventory_units" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_units" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_inventory_units" ON "inventory_units"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "stock_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_groups" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_stock_groups" ON "stock_groups"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "stock_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_categories" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_stock_categories" ON "stock_categories"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "products" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_products" ON "products"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "unit_conversions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "unit_conversions" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_unit_conversions" ON "unit_conversions"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "business_template_applications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "business_template_applications" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_business_template_applications" ON "business_template_applications"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "customers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customers" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_customers" ON "customers"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "suppliers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "suppliers" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_suppliers" ON "suppliers"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "supplier_products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "supplier_products" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_supplier_products" ON "supplier_products"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "account_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "account_groups" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_account_groups" ON "account_groups"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "account_ledgers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "account_ledgers" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_account_ledgers" ON "account_ledgers"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "cash_bank_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cash_bank_accounts" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_cash_bank_accounts" ON "cash_bank_accounts"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "cost_centres" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cost_centres" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_cost_centres" ON "cost_centres"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "income_expense_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "income_expense_categories" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_income_expense_categories" ON "income_expense_categories"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "sales_invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_invoices" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_sales_invoices" ON "sales_invoices"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "sales_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_sales_items" ON "sales_items"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "invoice_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invoice_payments" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_invoice_payments" ON "invoice_payments"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "sales_returns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_returns" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_sales_returns" ON "sales_returns"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "customer_ledger" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customer_ledger" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_customer_ledger" ON "customer_ledger"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "customer_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customer_payments" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_customer_payments" ON "customer_payments"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "purchase_invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "purchase_invoices" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_purchase_invoices" ON "purchase_invoices"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "purchase_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "purchase_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_purchase_items" ON "purchase_items"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "purchase_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "purchase_payments" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_purchase_payments" ON "purchase_payments"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "purchase_returns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "purchase_returns" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_purchase_returns" ON "purchase_returns"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "purchase_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "purchase_orders" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_purchase_orders" ON "purchase_orders"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "purchase_order_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "purchase_order_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_purchase_order_items" ON "purchase_order_items"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "supplier_ledger" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "supplier_ledger" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_supplier_ledger" ON "supplier_ledger"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "supplier_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "supplier_payments" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_supplier_payments" ON "supplier_payments"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "expenses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "expenses" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_expenses" ON "expenses"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "accounting_vouchers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "accounting_vouchers" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_accounting_vouchers" ON "accounting_vouchers"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "accounting_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "accounting_entries" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_accounting_entries" ON "accounting_entries"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "bank_reconciliations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bank_reconciliations" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_bank_reconciliations" ON "bank_reconciliations"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "activities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "activities" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_activities" ON "activities"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_audit_logs" ON "audit_logs"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "business_backups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "business_backups" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_business_backups" ON "business_backups"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "business_preferences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "business_preferences" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_business_preferences" ON "business_preferences"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "calendar_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "calendar_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_calendar_events" ON "calendar_events"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "gst_business_configs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gst_business_configs" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_gst_business_configs" ON "gst_business_configs"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "gst_einvoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gst_einvoices" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_gst_einvoices" ON "gst_einvoices"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "gst_eway_bills" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gst_eway_bills" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_gst_eway_bills" ON "gst_eway_bills"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "gst_itc_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gst_itc_records" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_gst_itc_records" ON "gst_itc_records"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "gst_reconciliation_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gst_reconciliation_records" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_gst_reconciliation_records" ON "gst_reconciliation_records"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "gst_tax_rules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gst_tax_rules" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_gst_tax_rules" ON "gst_tax_rules"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "hsn_sac_master" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "hsn_sac_master" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_hsn_sac_master" ON "hsn_sac_master"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "invoice_verification_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invoice_verification_tokens" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_invoice_verification_tokens" ON "invoice_verification_tokens"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "invoice_otp_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invoice_otp_sessions" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_invoice_otp_sessions" ON "invoice_otp_sessions"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notifications" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_notifications" ON "notifications"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "party_credit_configs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "party_credit_configs" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_party_credit_configs" ON "party_credit_configs"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "party_documents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "party_documents" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_party_documents" ON "party_documents"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "party_notes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "party_notes" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_party_notes" ON "party_notes"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "payment_follow_ups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_follow_ups" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_payment_follow_ups" ON "payment_follow_ups"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "saas_coupon_redemptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "saas_coupon_redemptions" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_saas_coupon_redemptions" ON "saas_coupon_redemptions"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "saas_platform_audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "saas_platform_audit_logs" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_saas_platform_audit_logs" ON "saas_platform_audit_logs"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "saas_support_tickets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "saas_support_tickets" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_saas_support_tickets" ON "saas_support_tickets"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "saas_usage_overrides" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "saas_usage_overrides" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_saas_usage_overrides" ON "saas_usage_overrides"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "sales_quotations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_quotations" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_sales_quotations" ON "sales_quotations"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "sales_quotation_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_quotation_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_sales_quotation_items" ON "sales_quotation_items"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "saved_custom_reports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "saved_custom_reports" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_saved_custom_reports" ON "saved_custom_reports"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "stock_alerts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_alerts" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_stock_alerts" ON "stock_alerts"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "stock_movements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_movements" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_stock_movements" ON "stock_movements"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

ALTER TABLE "subscription_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription_payments" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_subscription_payments" ON "subscription_payments"
  USING ("business_id" = current_setting('app.current_business_id', true))
  WITH CHECK ("business_id" = current_setting('app.current_business_id', true));

COMMIT;
