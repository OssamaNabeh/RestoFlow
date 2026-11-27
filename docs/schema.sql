-- ============================================================================
-- RestoFlow — Multi-Tenant Restaurant Management & Direct Ordering OS (Egypt/MENA)
-- Target Engine : PostgreSQL 16+
-- File          : docs/schema.sql
-- Architecture  : Shared Database, Shared Schema, Strict Row-Level Security (RLS)
-- Money Rule    : BIGINT minor units (Egyptian Piasters / قروش; 1 EGP = 100 minor)
-- Quantity Rule : NUMERIC(14, 4) / NUMERIC(14, 6) — NEVER FLOAT
-- Timestamps    : TIMESTAMPTZ NOT NULL DEFAULT NOW() (UTC storage, Africa/Cairo UI)
-- Session Context: SET LOCAL app.current_tenant_id = '<tenant-uuid>';
-- ============================================================================

BEGIN;

-- ============================================================================
-- 0. EXTENSIONS & CORE UTILITY FUNCTIONS
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Safely resolves current tenant UUID from PostgreSQL session GUC without failing on empty string
CREATE OR REPLACE FUNCTION app_current_tenant_id()
RETURNS UUID
LANGUAGE sql
STABLE
PARALLEL SAFE
AS $$
    SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid;
$$;

-- Automatically maintains updated_at on mutable tables
CREATE OR REPLACE FUNCTION trigger_set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

-- Enforces append-only immutability on financial/inventory/audit ledgers
CREATE OR REPLACE FUNCTION trigger_prevent_ledger_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'RestoFlow Security Policy: Table "%" is an immutable append-only ledger; % is prohibited.',
        TG_TABLE_NAME, TG_OP;
END;
$$;

-- ============================================================================
-- 1. ENUMERATED TYPES
-- ============================================================================

-- Domain 1: SaaS, Tenants, RBAC & Shifts
CREATE TYPE tenant_status_enum AS ENUM ('trial', 'active', 'past_due', 'suspended', 'cancelled');
CREATE TYPE subscription_status_enum AS ENUM ('trialing', 'active', 'past_due', 'suspended', 'cancelled', 'expired');
CREATE TYPE billing_cycle_enum AS ENUM ('monthly', 'quarterly', 'annual');
CREATE TYPE invoice_status_enum AS ENUM ('draft', 'open', 'paid', 'void', 'uncollectible');
CREATE TYPE user_status_enum AS ENUM ('invited', 'active', 'suspended', 'deactivated');
CREATE TYPE shift_status_enum AS ENUM ('open', 'closed', 'auto_closed');
CREATE TYPE drawer_session_status_enum AS ENUM ('open', 'closed_balanced', 'closed_variance', 'audited');

-- Domain 2: Menu, Stations & Channels
CREATE TYPE printer_connection_enum AS ENUM ('none', 'webusb', 'webserial', 'lan_bridge');
CREATE TYPE sales_channel_enum AS ENUM (
    'dine_in',
    'takeaway_pos',
    'call_center',
    'qr_table',
    'direct_web',
    'whatsapp_ai',
    'talabat',
    'elmenus',
    'mrsool',
    'other_aggregator'
);

-- Domain 3: Inventory, BOM, Sub-Recipes & Purchasing
CREATE TYPE unit_dimension_enum AS ENUM ('weight', 'volume', 'count', 'packaging');
CREATE TYPE recipe_type_enum AS ENUM ('menu_item', 'sub_recipe_prep');
CREATE TYPE modifier_stock_action_enum AS ENUM ('add', 'remove', 'multiply');
CREATE TYPE po_status_enum AS ENUM ('draft', 'auto_suggested', 'sent', 'partially_received', 'received', 'cancelled');
CREATE TYPE stock_transfer_status_enum AS ENUM ('draft', 'in_transit', 'received', 'cancelled');
CREATE TYPE stock_movement_type_enum AS ENUM (
    'opening_balance',
    'purchase_in',
    'sale_deduction',
    'sale_void_reversal',
    'prep_consumption_out',
    'prep_production_in',
    'transfer_out',
    'transfer_in',
    'waste_out',
    'count_adjustment'
);
CREATE TYPE waste_reason_enum AS ENUM ('expired', 'spoiled', 'kitchen_mistake', 'customer_return', 'spillage', 'other');
CREATE TYPE stock_count_status_enum AS ENUM ('in_progress', 'pending_approval', 'completed_adjusted', 'cancelled');

-- Domain 4: Floor, Anti-Spam QR, Customers, Coupons, Orders & Delivery
CREATE TYPE table_status_enum AS ENUM ('available', 'occupied', 'reserved', 'needs_cleaning', 'out_of_service');
CREATE TYPE table_session_status_enum AS ENUM ('pending_approval', 'active', 'bill_requested', 'closed', 'expired', 'rejected');
CREATE TYPE service_request_type_enum AS ENUM ('call_waiter', 'ask_bill', 'water_napkins', 'other');
CREATE TYPE service_request_status_enum AS ENUM ('pending', 'acknowledged', 'resolved', 'cancelled');
CREATE TYPE loyalty_tier_enum AS ENUM ('bronze', 'silver', 'gold', 'vip');
CREATE TYPE coupon_discount_type_enum AS ENUM ('percentage', 'fixed_minor', 'free_delivery');
CREATE TYPE order_type_enum AS ENUM ('dine_in', 'takeaway', 'delivery');
CREATE TYPE order_status_enum AS ENUM (
    'draft',
    'pending_approval',
    'confirmed',
    'in_kitchen',
    'ready',
    'out_for_delivery',
    'completed',
    'cancelled',
    'voided'
);
CREATE TYPE order_payment_status_enum AS ENUM ('unpaid', 'partially_paid', 'paid', 'refunded', 'partially_refunded');
CREATE TYPE ereceipt_status_enum AS ENUM ('not_applicable', 'pending', 'submitted', 'valid', 'invalid', 'cancelled');
CREATE TYPE kitchen_item_status_enum AS ENUM ('queued', 'preparing', 'ready', 'served', 'voided');
CREATE TYPE split_mode_enum AS ENUM ('equal', 'by_item', 'custom_amount');
CREATE TYPE split_payment_status_enum AS ENUM ('unpaid', 'partially_paid', 'paid', 'voided');
CREATE TYPE dispatch_provider_enum AS ENUM ('in_house', 'bosta', 'mylerz', 'halan', 'talabat_go', 'custom_webhook');
CREATE TYPE delivery_status_enum AS ENUM (
    'pending_assignment',
    'assigned',
    'picked_up',
    'en_route',
    'arrived',
    'delivered',
    'failed',
    'returned'
);
CREATE TYPE cod_status_enum AS ENUM ('not_applicable', 'pending_collection', 'collected_with_driver', 'settled_to_branch');

-- Domain 5: Payments, InstaPay OCR, Notifications & AI Suite
CREATE TYPE payment_env_mode_enum AS ENUM ('test', 'live');
CREATE TYPE payment_settlement_model_enum AS ENUM ('model_a_byo', 'model_c_submerchant');
CREATE TYPE payment_method_enum AS ENUM (
    'cash',
    'cod',
    'card_3ds',
    'meeza_card',
    'mobile_wallet',
    'fawry_ref_code',
    'instapay',
    'apple_pay',
    'google_pay',
    'bnpl_valu'
);
CREATE TYPE payment_status_enum AS ENUM (
    'pending',
    'awaiting_customer_action',
    'awaiting_ocr_verification',
    'authorized',
    'captured',
    'failed',
    'expired',
    'refunded',
    'partially_refunded'
);
CREATE TYPE reconciliation_status_enum AS ENUM ('unreconciled', 'matched', 'discrepancy', 'manual_resolved');
CREATE TYPE instapay_verification_status_enum AS ENUM (
    'pending_review',
    'auto_matched',
    'approved_manual',
    'rejected_mismatch',
    'rejected_duplicate'
);
CREATE TYPE webhook_processing_status_enum AS ENUM ('received', 'processed', 'ignored_duplicate', 'failed_signature', 'error');
CREATE TYPE refund_status_enum AS ENUM ('pending', 'processing', 'succeeded', 'failed', 'cancelled');
CREATE TYPE cash_settlement_type_enum AS ENUM ('driver_cod', 'cashier_drawer', 'safe_bank_deposit');
CREATE TYPE notification_channel_enum AS ENUM ('whatsapp', 'sms', 'pwa_push', 'email');
CREATE TYPE notification_status_enum AS ENUM ('queued', 'sent', 'delivered', 'read', 'failed');
CREATE TYPE ai_job_type_enum AS ENUM (
    'menu_ocr_onboarding',
    'supplier_invoice_ocr',
    'instapay_receipt_ocr',
    'whatsapp_text_cart',
    'whatsapp_voice_cart',
    'bi_assistant_query',
    'menu_engineering_matrix',
    'upsell_recommendation',
    'staffing_forecast',
    'review_sentiment',
    'fraud_anomaly_scan'
);
CREATE TYPE ai_job_status_enum AS ENUM ('queued', 'processing', 'needs_human_review', 'completed', 'failed', 'quota_exceeded');


-- ============================================================================
-- 2. DOMAIN 1: SAAS PLATFORM, TENANTS, SUBSCRIPTIONS, BRANCHES, RBAC & AUDIT
-- ============================================================================

-- 2.1 SaaS Plans (Platform-level global catalog: Basic / Pro / Enterprise)
CREATE TABLE plans (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code                    VARCHAR(40) NOT NULL CONSTRAINT uq_plans_code UNIQUE,
    name_ar                 VARCHAR(120) NOT NULL,
    name_en                 VARCHAR(120) NOT NULL,
    monthly_price_minor     BIGINT NOT NULL CHECK (monthly_price_minor >= 0),
    annual_price_minor      BIGINT NOT NULL CHECK (annual_price_minor >= 0),
    currency                CHAR(3) NOT NULL DEFAULT 'EGP',
    trial_days              INT NOT NULL DEFAULT 14 CHECK (trial_days >= 0),
    max_branches            INT NOT NULL DEFAULT 1 CHECK (max_branches >= 1),
    max_staff_users         INT NOT NULL DEFAULT 5 CHECK (max_staff_users >= 1),
    monthly_orders_limit    INT,
    monthly_ai_tokens_quota BIGINT NOT NULL DEFAULT 100000 CHECK (monthly_ai_tokens_quota >= 0),
    monthly_ai_jobs_quota   INT NOT NULL DEFAULT 50 CHECK (monthly_ai_jobs_quota >= 0),
    feature_flags           JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_public               BOOLEAN NOT NULL DEFAULT TRUE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.2 Tenants (Brands / Restaurant Chains)
CREATE TABLE tenants (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug                        VARCHAR(80) NOT NULL CONSTRAINT uq_tenants_slug UNIQUE,
    custom_domain               VARCHAR(160) CONSTRAINT uq_tenants_custom_domain UNIQUE,
    name_ar                     VARCHAR(160) NOT NULL,
    name_en                     VARCHAR(160) NOT NULL,
    legal_company_name          VARCHAR(200),
    tax_registration_number     VARCHAR(30),
    commercial_register_number  VARCHAR(40),
    status                      tenant_status_enum NOT NULL DEFAULT 'trial',
    default_locale              VARCHAR(5) NOT NULL DEFAULT 'ar' CHECK (default_locale IN ('ar', 'en')),
    supported_locales           JSONB NOT NULL DEFAULT '["ar", "en"]'::jsonb,
    timezone                    VARCHAR(60) NOT NULL DEFAULT 'Africa/Cairo',
    currency                    CHAR(3) NOT NULL DEFAULT 'EGP',
    logo_url                    TEXT,
    branding_theme              JSONB NOT NULL DEFAULT '{}'::jsonb,
    seo_metadata                JSONB NOT NULL DEFAULT '{}'::jsonb,
    settings                    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.3 Tenant Subscriptions & Feature Entitlements
CREATE TABLE tenant_subscriptions (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    plan_id                     UUID NOT NULL REFERENCES plans(id) ON DELETE RESTRICT,
    status                      subscription_status_enum NOT NULL DEFAULT 'trialing',
    billing_cycle               billing_cycle_enum NOT NULL DEFAULT 'monthly',
    price_snapshot_minor        BIGINT NOT NULL CHECK (price_snapshot_minor >= 0),
    currency                    CHAR(3) NOT NULL DEFAULT 'EGP',
    trial_ends_at               TIMESTAMPTZ,
    current_period_start        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    current_period_end          TIMESTAMPTZ NOT NULL,
    cancel_at_period_end        BOOLEAN NOT NULL DEFAULT FALSE,
    orders_used_in_period       INT NOT NULL DEFAULT 0 CHECK (orders_used_in_period >= 0),
    ai_tokens_used_in_period    BIGINT NOT NULL DEFAULT 0 CHECK (ai_tokens_used_in_period >= 0),
    ai_jobs_used_in_period      INT NOT NULL DEFAULT 0 CHECK (ai_jobs_used_in_period >= 0),
    feature_flags_override      JSONB NOT NULL DEFAULT '{}'::jsonb,
    dunning_retry_count         SMALLINT NOT NULL DEFAULT 0 CHECK (dunning_retry_count >= 0),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_subscription_period CHECK (current_period_end > current_period_start)
);

-- 2.4 SaaS Subscription Invoices (Platform Billing)
CREATE TABLE subscription_invoices (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    subscription_id     UUID NOT NULL REFERENCES tenant_subscriptions(id) ON DELETE RESTRICT,
    invoice_number      VARCHAR(60) NOT NULL CONSTRAINT uq_subscription_invoices_number UNIQUE,
    subtotal_minor      BIGINT NOT NULL CHECK (subtotal_minor >= 0),
    vat_minor           BIGINT NOT NULL DEFAULT 0 CHECK (vat_minor >= 0),
    total_minor         BIGINT NOT NULL CHECK (total_minor >= 0),
    currency            CHAR(3) NOT NULL DEFAULT 'EGP',
    status              invoice_status_enum NOT NULL DEFAULT 'open',
    due_at              TIMESTAMPTZ NOT NULL,
    paid_at             TIMESTAMPTZ,
    pdf_url             TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.5 Branches (Physical Locations & Cloud Kitchens)
CREATE TABLE branches (
    id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code                            VARCHAR(40) NOT NULL,
    name_ar                         VARCHAR(160) NOT NULL,
    name_en                         VARCHAR(160) NOT NULL,
    phone                           VARCHAR(30),
    whatsapp_number                 VARCHAR(30),
    city                            VARCHAR(80) NOT NULL DEFAULT 'Cairo',
    area                            VARCHAR(100),
    address_ar                      TEXT NOT NULL,
    address_en                      TEXT,
    latitude                        NUMERIC(10, 7),
    longitude                       NUMERIC(10, 7),
    qr_geofence_radius_meters       INT NOT NULL DEFAULT 150 CHECK (qr_geofence_radius_meters > 0),
    operating_hours                 JSONB NOT NULL DEFAULT '{}'::jsonb,
    -- Egyptian Tax & Service Waterfall defaults per branch
    vat_enabled                     BOOLEAN NOT NULL DEFAULT TRUE,
    dine_in_service_charge_pct      NUMERIC(5, 2) NOT NULL DEFAULT 12.00 CHECK (dine_in_service_charge_pct >= 0 AND dine_in_service_charge_pct <= 100),
    default_vat_rate_pct            NUMERIC(5, 2) NOT NULL DEFAULT 14.00 CHECK (default_vat_rate_pct >= 0 AND default_vat_rate_pct <= 100),
    vat_applies_to_service_charge   BOOLEAN NOT NULL DEFAULT TRUE,
    prices_tax_inclusive            BOOLEAN NOT NULL DEFAULT TRUE,
    eta_branch_code                 VARCHAR(30),
    -- Silent Thermal Printing & Print Bridge settings
    receipt_settings                JSONB NOT NULL DEFAULT '{"paper_width_mm": 80, "print_qr_coupon": true}'::jsonb,
    print_bridge_config             JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_main_branch                  BOOLEAN NOT NULL DEFAULT FALSE,
    accepts_online_orders           BOOLEAN NOT NULL DEFAULT TRUE,
    is_active                       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_branches_tenant_code UNIQUE (tenant_id, code)
);

-- 2.6 Staff Users (Owners, Managers, Cashiers, Waiters, Kitchen Staff, Drivers)
CREATE TABLE users (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    email               VARCHAR(160),
    phone               VARCHAR(30) NOT NULL,
    full_name_ar        VARCHAR(160) NOT NULL,
    full_name_en        VARCHAR(160),
    password_hash       TEXT,
    pos_pin_hash        TEXT,
    is_tenant_owner     BOOLEAN NOT NULL DEFAULT FALSE,
    is_driver           BOOLEAN NOT NULL DEFAULT FALSE,
    vehicle_info        VARCHAR(120),
    status              user_status_enum NOT NULL DEFAULT 'active',
    preferred_locale    VARCHAR(5) NOT NULL DEFAULT 'ar' CHECK (preferred_locale IN ('ar', 'en')),
    last_login_at       TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_users_tenant_phone UNIQUE (tenant_id, phone),
    CONSTRAINT uq_users_tenant_email UNIQUE (tenant_id, email)
);

-- 2.7 Roles (Tenant-scoped RBAC roles)
CREATE TABLE roles (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code            VARCHAR(50) NOT NULL,
    name_ar         VARCHAR(100) NOT NULL,
    name_en         VARCHAR(100) NOT NULL,
    description_ar  TEXT,
    is_system_role  BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_roles_tenant_code UNIQUE (tenant_id, code)
);

-- 2.8 Permissions (Platform canonical permission dictionary)
CREATE TABLE permissions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code            VARCHAR(80) NOT NULL CONSTRAINT uq_permissions_code UNIQUE,
    module          VARCHAR(50) NOT NULL,
    name_ar         VARCHAR(140) NOT NULL,
    name_en         VARCHAR(140) NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.9 Role -> Permission Mapping
CREATE TABLE role_permissions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    role_id         UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    permission_id   UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_role_permissions_pair UNIQUE (role_id, permission_id)
);

-- 2.10 User -> Branch -> Role Assignments
CREATE TABLE user_branch_roles (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    branch_id       UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    role_id         UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_user_branch_role_triple UNIQUE (user_id, branch_id, role_id)
);

-- 2.11 Staff Shifts & Attendance
CREATE TABLE shifts (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id       UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    status          shift_status_enum NOT NULL DEFAULT 'open',
    clock_in_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    clock_out_at    TIMESTAMPTZ,
    notes           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_shifts_clock_order CHECK (clock_out_at IS NULL OR clock_out_at >= clock_in_at)
);

-- 2.12 Cash Drawer Sessions & End-of-Day Z-Reports
CREATE TABLE cash_drawer_sessions (
    id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id                       UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    shift_id                        UUID REFERENCES shifts(id) ON DELETE SET NULL,
    terminal_code                   VARCHAR(64) NOT NULL DEFAULT 'POS-MAIN',
    opened_by_user_id               UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    closed_by_user_id               UUID REFERENCES users(id) ON DELETE RESTRICT,
    opening_cash_minor              BIGINT NOT NULL DEFAULT 0 CHECK (opening_cash_minor >= 0),
    cash_sales_minor                BIGINT NOT NULL DEFAULT 0 CHECK (cash_sales_minor >= 0),
    paid_in_minor                   BIGINT NOT NULL DEFAULT 0 CHECK (paid_in_minor >= 0),
    paid_out_minor                  BIGINT NOT NULL DEFAULT 0 CHECK (paid_out_minor >= 0),
    expected_closing_cash_minor     BIGINT NOT NULL DEFAULT 0,
    actual_closing_cash_minor       BIGINT CHECK (actual_closing_cash_minor IS NULL OR actual_closing_cash_minor >= 0),
    variance_minor                  BIGINT GENERATED ALWAYS AS (actual_closing_cash_minor - expected_closing_cash_minor) STORED,
    currency                        CHAR(3) NOT NULL DEFAULT 'EGP',
    z_report_number                 VARCHAR(50),
    z_report_snapshot               JSONB,
    status                          drawer_session_status_enum NOT NULL DEFAULT 'open',
    opened_at                       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_at                       TIMESTAMPTZ,
    notes                           TEXT,
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_z_report_branch_number UNIQUE (branch_id, z_report_number),
    CONSTRAINT chk_drawer_closed_order CHECK (closed_at IS NULL OR closed_at >= opened_at)
);

-- 2.13 Comprehensive Immutable Audit Log
CREATE TABLE audit_logs (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id               UUID REFERENCES branches(id) ON DELETE SET NULL,
    actor_user_id           UUID REFERENCES users(id) ON DELETE SET NULL,
    actor_role_snapshot     VARCHAR(80),
    action                  VARCHAR(100) NOT NULL,
    entity_type             VARCHAR(80) NOT NULL,
    entity_id               UUID,
    reason                  TEXT,
    old_values              JSONB,
    new_values              JSONB,
    ip_address              INET,
    user_agent              TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


-- ============================================================================
-- 3. DOMAIN 2: MENU, VARIANTS, MODIFIERS, COMBOS, STATIONS & MULTI-PRICE LISTS
-- ============================================================================

-- 3.1 Kitchen Stations & Thermal Printer Routing (KDS + ESC/POS LAN/WebUSB)
CREATE TABLE kitchen_stations (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id                   UUID REFERENCES branches(id) ON DELETE CASCADE,
    code                        VARCHAR(40) NOT NULL,
    name_ar                     VARCHAR(120) NOT NULL,
    name_en                     VARCHAR(120) NOT NULL,
    printer_connection_type     printer_connection_enum NOT NULL DEFAULT 'lan_bridge',
    printer_ip                  INET,
    printer_port                INT NOT NULL DEFAULT 9100 CHECK (printer_port BETWEEN 1 AND 65535),
    paper_width_mm              SMALLINT NOT NULL DEFAULT 80 CHECK (paper_width_mm IN (58, 80)),
    sla_warning_seconds         INT NOT NULL DEFAULT 420 CHECK (sla_warning_seconds > 0),
    sla_critical_seconds        INT NOT NULL DEFAULT 600 CHECK (sla_critical_seconds > sla_warning_seconds),
    is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3.2 Menu Categories (Bilingual + Daypart Meal-time Availability)
CREATE TABLE categories (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    parent_id           UUID REFERENCES categories(id) ON DELETE SET NULL,
    name_ar             VARCHAR(140) NOT NULL,
    name_en             VARCHAR(140) NOT NULL,
    description_ar      TEXT,
    description_en      TEXT,
    image_url           TEXT,
    sort_order          INT NOT NULL DEFAULT 0,
    -- Daypart schedule JSONB e.g. {"enabled": true, "windows": [{"days":[0,1,2,3,4,5,6], "start":"07:00", "end":"11:30"}]}
    daypart_schedule    JSONB NOT NULL DEFAULT '{"enabled": false, "windows": []}'::jsonb,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3.3 Products / Dishes (Single Items & Combos)
CREATE TABLE products (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    category_id             UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    station_id              UUID REFERENCES kitchen_stations(id) ON DELETE SET NULL,
    sku                     VARCHAR(80),
    barcode                 VARCHAR(80),
    name_ar                 VARCHAR(200) NOT NULL,
    name_en                 VARCHAR(200) NOT NULL,
    description_ar          TEXT,
    description_en          TEXT,
    image_url               TEXT,
    base_price_minor        BIGINT NOT NULL DEFAULT 0 CHECK (base_price_minor >= 0),
    currency                CHAR(3) NOT NULL DEFAULT 'EGP',
    calories                INT CHECK (calories IS NULL OR calories >= 0),
    prep_time_minutes       SMALLINT CHECK (prep_time_minutes IS NULL OR prep_time_minutes >= 0),
    tags                    JSONB NOT NULL DEFAULT '[]'::jsonb,
    allergens               JSONB NOT NULL DEFAULT '[]'::jsonb,
    has_variants            BOOLEAN NOT NULL DEFAULT FALSE,
    is_combo                BOOLEAN NOT NULL DEFAULT FALSE,
    is_available            BOOLEAN NOT NULL DEFAULT TRUE,
    auto_out_of_stock       BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order              INT NOT NULL DEFAULT 0,
    deleted_at              TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_products_tenant_sku UNIQUE (tenant_id, sku)
);

-- 3.4 Product Variants / Sizes (Small / Medium / Large, Single / Double)
CREATE TABLE product_variants (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    product_id          UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    sku                 VARCHAR(80),
    name_ar             VARCHAR(120) NOT NULL,
    name_en             VARCHAR(120) NOT NULL,
    price_minor         BIGINT NOT NULL CHECK (price_minor >= 0),
    currency            CHAR(3) NOT NULL DEFAULT 'EGP',
    calories            INT CHECK (calories IS NULL OR calories >= 0),
    is_default          BOOLEAN NOT NULL DEFAULT FALSE,
    is_available        BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order          INT NOT NULL DEFAULT 0,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3.5 Modifier Groups (Required/Optional with Min/Max Selection Rules)
CREATE TABLE modifier_groups (
    id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name_ar                         VARCHAR(140) NOT NULL,
    name_en                         VARCHAR(140) NOT NULL,
    min_select                      SMALLINT NOT NULL DEFAULT 0 CHECK (min_select >= 0),
    max_select                      SMALLINT NOT NULL DEFAULT 1 CHECK (max_select >= 1),
    is_required                     BOOLEAN NOT NULL DEFAULT FALSE,
    allow_multiple_same_modifier    BOOLEAN NOT NULL DEFAULT FALSE,
    is_active                       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_modifier_group_bounds CHECK (max_select >= min_select),
    CONSTRAINT chk_modifier_group_required CHECK ((NOT is_required) OR min_select >= 1)
);

-- 3.6 Individual Modifiers (Extra Cheese, No Onion, Spicy Sauce, Bread Choice)
CREATE TABLE modifiers (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    modifier_group_id   UUID NOT NULL REFERENCES modifier_groups(id) ON DELETE CASCADE,
    name_ar             VARCHAR(140) NOT NULL,
    name_en             VARCHAR(140) NOT NULL,
    price_minor         BIGINT NOT NULL DEFAULT 0 CHECK (price_minor >= 0),
    currency            CHAR(3) NOT NULL DEFAULT 'EGP',
    calories            INT CHECK (calories IS NULL OR calories >= 0),
    is_default          BOOLEAN NOT NULL DEFAULT FALSE,
    is_available        BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order          INT NOT NULL DEFAULT 0,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3.7 Product <-> Modifier Group Join Table
CREATE TABLE product_modifier_groups (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    product_id              UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    modifier_group_id       UUID NOT NULL REFERENCES modifier_groups(id) ON DELETE CASCADE,
    min_select_override     SMALLINT CHECK (min_select_override IS NULL OR min_select_override >= 0),
    max_select_override     SMALLINT CHECK (max_select_override IS NULL OR max_select_override >= 1),
    sort_order              INT NOT NULL DEFAULT 0,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_product_modifier_group UNIQUE (product_id, modifier_group_id),
    CONSTRAINT chk_pmg_override_bounds CHECK (
        min_select_override IS NULL OR max_select_override IS NULL OR max_select_override >= min_select_override
    )
);

-- 3.8 Combo Meal Definitions
CREATE TABLE combo_items (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    combo_product_id        UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    component_product_id    UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    component_variant_id    UUID REFERENCES product_variants(id) ON DELETE RESTRICT,
    slot_name_ar            VARCHAR(120) NOT NULL,
    slot_name_en            VARCHAR(120) NOT NULL,
    quantity                NUMERIC(14, 4) NOT NULL DEFAULT 1.0000 CHECK (quantity > 0),
    upcharge_minor          BIGINT NOT NULL DEFAULT 0 CHECK (upcharge_minor >= 0),
    currency                CHAR(3) NOT NULL DEFAULT 'EGP',
    is_default              BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order              INT NOT NULL DEFAULT 0,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_combo_no_self_ref CHECK (combo_product_id <> component_product_id)
);

-- 3.9 Channel-Based Multi-Price Lists (Dine-in, Direct Web, Talabat, Elmenus, etc.)
CREATE TABLE price_lists (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id               UUID REFERENCES branches(id) ON DELETE CASCADE,
    name_ar                 VARCHAR(140) NOT NULL,
    name_en                 VARCHAR(140) NOT NULL,
    channel                 sales_channel_enum NOT NULL,
    tax_inclusive           BOOLEAN NOT NULL DEFAULT TRUE,
    default_markup_pct      NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
    currency                CHAR(3) NOT NULL DEFAULT 'EGP',
    valid_from              TIMESTAMPTZ,
    valid_until             TIMESTAMPTZ,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_price_list_validity CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until > valid_from)
);

-- 3.10 Custom Channel Prices per Product / Variant / Modifier
CREATE TABLE price_list_items (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    price_list_id   UUID NOT NULL REFERENCES price_lists(id) ON DELETE CASCADE,
    product_id      UUID REFERENCES products(id) ON DELETE CASCADE,
    variant_id      UUID REFERENCES product_variants(id) ON DELETE CASCADE,
    modifier_id     UUID REFERENCES modifiers(id) ON DELETE CASCADE,
    price_minor     BIGINT NOT NULL CHECK (price_minor >= 0),
    currency        CHAR(3) NOT NULL DEFAULT 'EGP',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_price_list_item_single_target CHECK (num_nonnulls(product_id, variant_id, modifier_id) = 1)
);

-- 3.11 Branch-Specific Product Availability & Station Routing Overrides (Multi-Branch)
CREATE TABLE branch_product_settings (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id           UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    product_id          UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    station_override_id UUID REFERENCES kitchen_stations(id) ON DELETE SET NULL,
    is_available        BOOLEAN NOT NULL DEFAULT TRUE,
    auto_out_of_stock   BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_branch_product_setting UNIQUE (branch_id, product_id)
);


-- ============================================================================
-- 4. DOMAIN 3: INVENTORY, UNIT CONVERSIONS, RECIPES (BOM), SUB-RECIPES & PURCHASING
-- ============================================================================

-- 4.1 Measurement Units (Hybrid: tenant_id IS NULL for standard system units kg/g/L/ml/pcs)
CREATE TABLE measurement_units (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID REFERENCES tenants(id) ON DELETE CASCADE,
    code            VARCHAR(30) NOT NULL,
    name_ar         VARCHAR(80) NOT NULL,
    name_en         VARCHAR(80) NOT NULL,
    dimension       unit_dimension_enum NOT NULL,
    is_base_unit    BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4.2 Unit Conversions (Purchase -> Stock -> Recipe, optional tenant_id for custom conversions)
CREATE TABLE unit_conversions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID REFERENCES tenants(id) ON DELETE CASCADE,
    from_unit_id    UUID NOT NULL REFERENCES measurement_units(id) ON DELETE CASCADE,
    to_unit_id      UUID NOT NULL REFERENCES measurement_units(id) ON DELETE CASCADE,
    factor          NUMERIC(14, 6) NOT NULL CHECK (factor > 0),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_unit_conversion_distinct CHECK (from_unit_id <> to_unit_id)
);

-- 4.3 Inventory Items (Raw Materials AND Prepared Sub-Recipes via is_prep_item)
CREATE TABLE inventory_items (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    sku                         VARCHAR(80),
    name_ar                     VARCHAR(180) NOT NULL,
    name_en                     VARCHAR(180) NOT NULL,
    category_name               VARCHAR(100),
    is_prep_item                BOOLEAN NOT NULL DEFAULT FALSE,
    purchase_unit_id            UUID NOT NULL REFERENCES measurement_units(id) ON DELETE RESTRICT,
    stock_unit_id               UUID NOT NULL REFERENCES measurement_units(id) ON DELETE RESTRICT,
    recipe_unit_id              UUID NOT NULL REFERENCES measurement_units(id) ON DELETE RESTRICT,
    purchase_to_stock_factor    NUMERIC(14, 6) NOT NULL DEFAULT 1.000000 CHECK (purchase_to_stock_factor > 0),
    stock_to_recipe_factor      NUMERIC(14, 6) NOT NULL DEFAULT 1.000000 CHECK (stock_to_recipe_factor > 0),
    -- Moving weighted average cost per 1 stock_unit in Egyptian Piasters
    current_avg_cost_minor      BIGINT NOT NULL DEFAULT 0 CHECK (current_avg_cost_minor >= 0),
    last_purchase_cost_minor    BIGINT NOT NULL DEFAULT 0 CHECK (last_purchase_cost_minor >= 0),
    currency                    CHAR(3) NOT NULL DEFAULT 'EGP',
    cost_spike_alert_pct        NUMERIC(5, 2) NOT NULL DEFAULT 10.00 CHECK (cost_spike_alert_pct >= 0),
    reorder_level               NUMERIC(14, 4) NOT NULL DEFAULT 0.0000 CHECK (reorder_level >= 0),
    par_level                   NUMERIC(14, 4) CHECK (par_level IS NULL OR par_level >= reorder_level),
    shelf_life_hours            INT CHECK (shelf_life_hours IS NULL OR shelf_life_hours > 0),
    is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_inventory_items_tenant_sku UNIQUE (tenant_id, sku)
);

-- 4.4 Branch Stock Balances (Per-Branch On-Hand & Reserved Quantities in stock_unit)
CREATE TABLE branch_stock (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id               UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    inventory_item_id       UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
    qty_on_hand             NUMERIC(14, 4) NOT NULL DEFAULT 0.0000,
    reserved_qty            NUMERIC(14, 4) NOT NULL DEFAULT 0.0000 CHECK (reserved_qty >= 0),
    reorder_level_override  NUMERIC(14, 4) CHECK (reorder_level_override IS NULL OR reorder_level_override >= 0),
    last_counted_at         TIMESTAMPTZ,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_branch_stock_pair UNIQUE (branch_id, inventory_item_id)
);

-- 4.5 Recipes / Bill of Materials (Linked to Menu Product/Variant OR Prep Sub-Recipe Item)
CREATE TABLE recipes (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name_ar                     VARCHAR(180) NOT NULL,
    name_en                     VARCHAR(180),
    recipe_type                 recipe_type_enum NOT NULL,
    product_id                  UUID REFERENCES products(id) ON DELETE CASCADE,
    variant_id                  UUID REFERENCES product_variants(id) ON DELETE CASCADE,
    output_inventory_item_id    UUID REFERENCES inventory_items(id) ON DELETE CASCADE,
    yield_qty                   NUMERIC(14, 4) NOT NULL DEFAULT 1.0000 CHECK (yield_qty > 0),
    yield_unit_id               UUID NOT NULL REFERENCES measurement_units(id) ON DELETE RESTRICT,
    theoretical_cost_minor      BIGINT NOT NULL DEFAULT 0 CHECK (theoretical_cost_minor >= 0),
    currency                    CHAR(3) NOT NULL DEFAULT 'EGP',
    target_food_cost_pct        NUMERIC(5, 2) CHECK (target_food_cost_pct IS NULL OR (target_food_cost_pct > 0 AND target_food_cost_pct <= 100)),
    prep_instructions           TEXT,
    is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_recipe_target_exclusivity CHECK (
        (recipe_type = 'menu_item' AND product_id IS NOT NULL AND output_inventory_item_id IS NULL)
        OR
        (recipe_type = 'sub_recipe_prep' AND output_inventory_item_id IS NOT NULL AND product_id IS NULL AND variant_id IS NULL)
    )
);

-- 4.6 Recipe Ingredients (Consumes Raw Inventory Items OR Prepared Sub-Recipes!)
CREATE TABLE recipe_ingredients (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    recipe_id           UUID NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    inventory_item_id   UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
    quantity            NUMERIC(14, 6) NOT NULL CHECK (quantity > 0),
    unit_id             UUID NOT NULL REFERENCES measurement_units(id) ON DELETE RESTRICT,
    waste_pct           NUMERIC(5, 2) NOT NULL DEFAULT 0.00 CHECK (waste_pct >= 0 AND waste_pct < 100),
    notes               VARCHAR(200),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_recipe_ingredient_item UNIQUE (recipe_id, inventory_item_id)
);

-- 4.7 Modifier Inventory Rules ("Extra Cheese" -> add, "No Onion" -> remove, "Double Meat" -> multiply)
CREATE TABLE modifier_inventory_rules (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    modifier_id         UUID NOT NULL REFERENCES modifiers(id) ON DELETE CASCADE,
    product_id          UUID REFERENCES products(id) ON DELETE CASCADE,
    inventory_item_id   UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
    action_type         modifier_stock_action_enum NOT NULL,
    qty_delta           NUMERIC(14, 6) CHECK (qty_delta IS NULL OR qty_delta >= 0),
    multiplier_factor   NUMERIC(14, 6) CHECK (multiplier_factor IS NULL OR multiplier_factor >= 0),
    unit_id             UUID REFERENCES measurement_units(id) ON DELETE RESTRICT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_modifier_rule_params CHECK (
        (action_type IN ('add', 'remove') AND qty_delta IS NOT NULL AND unit_id IS NOT NULL)
        OR
        (action_type = 'multiply' AND multiplier_factor IS NOT NULL)
    )
);

-- 4.8 Prep Batches (Morning Kitchen Sub-Recipe Production Runs, e.g., 10L Signature Sauce)
CREATE TABLE prep_batches (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id                   UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    recipe_id                   UUID NOT NULL REFERENCES recipes(id) ON DELETE RESTRICT,
    output_inventory_item_id    UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
    batch_code                  VARCHAR(60) NOT NULL,
    planned_yield_qty           NUMERIC(14, 4) NOT NULL CHECK (planned_yield_qty > 0),
    actual_yield_qty            NUMERIC(14, 4) NOT NULL CHECK (actual_yield_qty > 0),
    unit_id                     UUID NOT NULL REFERENCES measurement_units(id) ON DELETE RESTRICT,
    total_batch_cost_minor      BIGINT NOT NULL DEFAULT 0 CHECK (total_batch_cost_minor >= 0),
    unit_cost_minor             BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost_minor >= 0),
    currency                    CHAR(3) NOT NULL DEFAULT 'EGP',
    prepared_by_user_id         UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    expires_at                  TIMESTAMPTZ,
    notes                       TEXT,
    prepared_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_prep_batches_branch_code UNIQUE (branch_id, batch_code)
);

-- 4.9 Suppliers Directory
CREATE TABLE suppliers (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code                        VARCHAR(40) NOT NULL,
    name_ar                     VARCHAR(160) NOT NULL,
    name_en                     VARCHAR(160),
    contact_person              VARCHAR(120),
    phone                       VARCHAR(30),
    email                       VARCHAR(160),
    tax_registration_number     VARCHAR(30),
    payment_terms_days          SMALLINT NOT NULL DEFAULT 0 CHECK (payment_terms_days >= 0),
    current_balance_minor       BIGINT NOT NULL DEFAULT 0,
    currency                    CHAR(3) NOT NULL DEFAULT 'EGP',
    is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_suppliers_tenant_code UNIQUE (tenant_id, code)
);

-- 4.10 Purchase Orders & Goods Receipts (Supports AI Supplier Invoice OCR Drafts)
CREATE TABLE purchase_orders (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id                   UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    supplier_id                 UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
    po_number                   VARCHAR(50) NOT NULL,
    status                      po_status_enum NOT NULL DEFAULT 'draft',
    supplier_invoice_number     VARCHAR(80),
    supplier_invoice_image_url  TEXT,
    subtotal_minor              BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_minor >= 0),
    discount_minor              BIGINT NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
    vat_minor                   BIGINT NOT NULL DEFAULT 0 CHECK (vat_minor >= 0),
    total_minor                 BIGINT NOT NULL DEFAULT 0 CHECK (total_minor >= 0),
    currency                    CHAR(3) NOT NULL DEFAULT 'EGP',
    created_by_user_id          UUID REFERENCES users(id) ON DELETE SET NULL,
    received_by_user_id         UUID REFERENCES users(id) ON DELETE SET NULL,
    expected_delivery_at        TIMESTAMPTZ,
    received_at                 TIMESTAMPTZ,
    notes                       TEXT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_purchase_orders_number UNIQUE (tenant_id, po_number)
);

-- 4.11 Purchase Order Line Items
CREATE TABLE purchase_order_items (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    purchase_order_id           UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    inventory_item_id           UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
    ordered_qty                 NUMERIC(14, 4) NOT NULL CHECK (ordered_qty > 0),
    received_qty                NUMERIC(14, 4) NOT NULL DEFAULT 0.0000 CHECK (received_qty >= 0),
    purchase_unit_id            UUID NOT NULL REFERENCES measurement_units(id) ON DELETE RESTRICT,
    conversion_to_stock_factor  NUMERIC(14, 6) NOT NULL DEFAULT 1.000000 CHECK (conversion_to_stock_factor > 0),
    unit_cost_minor             BIGINT NOT NULL CHECK (unit_cost_minor >= 0),
    line_total_minor            BIGINT NOT NULL CHECK (line_total_minor >= 0),
    currency                    CHAR(3) NOT NULL DEFAULT 'EGP',
    expiry_date                 DATE,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4.12 Inter-Branch Stock Transfers
CREATE TABLE stock_transfers (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    transfer_number         VARCHAR(50) NOT NULL,
    from_branch_id          UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    to_branch_id            UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    status                  stock_transfer_status_enum NOT NULL DEFAULT 'draft',
    requested_by_user_id    UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    dispatched_by_user_id   UUID REFERENCES users(id) ON DELETE SET NULL,
    received_by_user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
    dispatched_at           TIMESTAMPTZ,
    received_at             TIMESTAMPTZ,
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_stock_transfers_number UNIQUE (tenant_id, transfer_number),
    CONSTRAINT chk_stock_transfer_branches CHECK (from_branch_id <> to_branch_id)
);

-- 4.13 Inter-Branch Stock Transfer Items
CREATE TABLE stock_transfer_items (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    stock_transfer_id           UUID NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
    inventory_item_id           UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
    unit_id                     UUID NOT NULL REFERENCES measurement_units(id) ON DELETE RESTRICT,
    sent_qty                    NUMERIC(14, 4) NOT NULL CHECK (sent_qty > 0),
    received_qty                NUMERIC(14, 4) NOT NULL DEFAULT 0.0000 CHECK (received_qty >= 0),
    unit_cost_snapshot_minor    BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost_snapshot_minor >= 0),
    currency                    CHAR(3) NOT NULL DEFAULT 'EGP',
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4.14 Waste & Spoilage Logs
CREATE TABLE waste_logs (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id               UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    inventory_item_id       UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
    quantity                NUMERIC(14, 4) NOT NULL CHECK (quantity > 0),
    unit_id                 UUID NOT NULL REFERENCES measurement_units(id) ON DELETE RESTRICT,
    reason                  waste_reason_enum NOT NULL,
    cost_loss_minor         BIGINT NOT NULL DEFAULT 0 CHECK (cost_loss_minor >= 0),
    currency                CHAR(3) NOT NULL DEFAULT 'EGP',
    reported_by_user_id     UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    approved_by_user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
    notes                   TEXT,
    logged_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4.15 Periodic Stocktaking Sessions (Theoretical vs Actual Variance)
CREATE TABLE stock_counts (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id                   UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    count_number                VARCHAR(50) NOT NULL,
    status                      stock_count_status_enum NOT NULL DEFAULT 'in_progress',
    counted_by_user_id          UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    approved_by_user_id         UUID REFERENCES users(id) ON DELETE SET NULL,
    total_variance_cost_minor   BIGINT NOT NULL DEFAULT 0,
    currency                    CHAR(3) NOT NULL DEFAULT 'EGP',
    started_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at                TIMESTAMPTZ,
    notes                       TEXT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_stock_counts_number UNIQUE (tenant_id, count_number)
);

-- 4.16 Periodic Stocktaking Line Items
CREATE TABLE stock_count_items (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    stock_count_id              UUID NOT NULL REFERENCES stock_counts(id) ON DELETE CASCADE,
    inventory_item_id           UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
    unit_id                     UUID NOT NULL REFERENCES measurement_units(id) ON DELETE RESTRICT,
    theoretical_qty             NUMERIC(14, 4) NOT NULL,
    actual_qty                  NUMERIC(14, 4) NOT NULL CHECK (actual_qty >= 0),
    variance_qty                NUMERIC(14, 4) GENERATED ALWAYS AS (actual_qty - theoretical_qty) STORED,
    unit_cost_snapshot_minor    BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost_snapshot_minor >= 0),
    variance_cost_minor         BIGINT NOT NULL DEFAULT 0,
    currency                    CHAR(3) NOT NULL DEFAULT 'EGP',
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_stock_count_item_pair UNIQUE (stock_count_id, inventory_item_id)
);

-- 4.17 Immutable Stock Movements Ledger (Every Stock Change Appends Here)
CREATE TABLE stock_movements (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id           UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    inventory_item_id   UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
    movement_type       stock_movement_type_enum NOT NULL,
    qty_change          NUMERIC(14, 6) NOT NULL CHECK (qty_change <> 0),
    balance_after       NUMERIC(14, 4) NOT NULL,
    unit_id             UUID NOT NULL REFERENCES measurement_units(id) ON DELETE RESTRICT,
    unit_cost_minor     BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost_minor >= 0),
    total_cost_minor    BIGINT NOT NULL DEFAULT 0,
    currency            CHAR(3) NOT NULL DEFAULT 'EGP',
    reference_type      VARCHAR(50) NOT NULL,
    reference_id        UUID NOT NULL,
    actor_user_id       UUID REFERENCES users(id) ON DELETE SET NULL,
    notes               VARCHAR(255),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


-- ============================================================================
-- 5. DOMAIN 4: DINING FLOOR, ANTI-SPAM QR SESSIONS, CUSTOMERS, LOYALTY & ORDERS
-- ============================================================================

-- 5.1 Dining Floor Zones (Indoor, Outdoor, Rooftop, Family Section)
CREATE TABLE dining_zones (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id       UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    name_ar         VARCHAR(120) NOT NULL,
    name_en         VARCHAR(120) NOT NULL,
    is_smoking      BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order      INT NOT NULL DEFAULT 0,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5.2 Dining Tables (Interactive Floor Map + Static QR Entry Code + Merge Support)
CREATE TABLE dining_tables (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id               UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    zone_id                 UUID NOT NULL REFERENCES dining_zones(id) ON DELETE RESTRICT,
    table_number            VARCHAR(30) NOT NULL,
    capacity                SMALLINT NOT NULL DEFAULT 4 CHECK (capacity >= 1),
    qr_static_code          VARCHAR(80) NOT NULL CONSTRAINT uq_dining_tables_qr_code UNIQUE,
    status                  table_status_enum NOT NULL DEFAULT 'available',
    merged_into_table_id    UUID REFERENCES dining_tables(id) ON DELETE SET NULL,
    pos_x                   INT NOT NULL DEFAULT 0,
    pos_y                   INT NOT NULL DEFAULT 0,
    shape                   VARCHAR(20) NOT NULL DEFAULT 'rect' CHECK (shape IN ('rect', 'round', 'booth')),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_dining_tables_branch_number UNIQUE (branch_id, table_number),
    CONSTRAINT chk_table_no_self_merge CHECK (merged_into_table_id IS NULL OR merged_into_table_id <> id)
);

-- 5.3 Anti-Spam QR Table Sessions (Dynamic PIN/Token, Geofence, Staff Approval, Shared Cart)
CREATE TABLE table_sessions (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id                   UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    table_id                    UUID NOT NULL REFERENCES dining_tables(id) ON DELETE RESTRICT,
    session_pin                 VARCHAR(8) NOT NULL,
    dynamic_token               VARCHAR(128) NOT NULL CONSTRAINT uq_table_sessions_token UNIQUE,
    status                      table_session_status_enum NOT NULL DEFAULT 'pending_approval',
    requires_staff_approval     BOOLEAN NOT NULL DEFAULT TRUE,
    approved_by_user_id         UUID REFERENCES users(id) ON DELETE SET NULL,
    approved_at                 TIMESTAMPTZ,
    geofence_verified           BOOLEAN NOT NULL DEFAULT FALSE,
    client_latitude             NUMERIC(10, 7),
    client_longitude            NUMERIC(10, 7),
    guest_count                 SMALLINT NOT NULL DEFAULT 1 CHECK (guest_count >= 1),
    shared_participants         JSONB NOT NULL DEFAULT '[]'::jsonb,
    opened_at                   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at                  TIMESTAMPTZ,
    closed_at                   TIMESTAMPTZ,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_table_session_closed_order CHECK (closed_at IS NULL OR closed_at >= opened_at)
);

-- 5.4 Table Service Requests ("Call Waiter", "Ask for Bill")
CREATE TABLE table_service_requests (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id                   UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    table_id                    UUID NOT NULL REFERENCES dining_tables(id) ON DELETE CASCADE,
    table_session_id            UUID REFERENCES table_sessions(id) ON DELETE CASCADE,
    request_type                service_request_type_enum NOT NULL,
    status                      service_request_status_enum NOT NULL DEFAULT 'pending',
    acknowledged_by_user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
    acknowledged_at             TIMESTAMPTZ,
    resolved_at                 TIMESTAMPTZ,
    notes                       VARCHAR(255),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5.5 Delivery Zones (Polygon/Area Fees, Minimum Order, Estimated ETA)
CREATE TABLE delivery_zones (
    id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id                       UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    name_ar                         VARCHAR(120) NOT NULL,
    name_en                         VARCHAR(120) NOT NULL,
    polygon_geojson                 JSONB,
    delivery_fee_minor              BIGINT NOT NULL DEFAULT 0 CHECK (delivery_fee_minor >= 0),
    min_order_minor                 BIGINT NOT NULL DEFAULT 0 CHECK (min_order_minor >= 0),
    free_delivery_threshold_minor   BIGINT CHECK (free_delivery_threshold_minor IS NULL OR free_delivery_threshold_minor >= 0),
    currency                        CHAR(3) NOT NULL DEFAULT 'EGP',
    estimated_minutes               SMALLINT NOT NULL DEFAULT 45 CHECK (estimated_minutes > 0),
    is_active                       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5.6 Customers (Indexed by Phone per Tenant for Sub-50ms Call Center Lookup + Loyalty)
CREATE TABLE customers (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    phone                   VARCHAR(30) NOT NULL,
    full_name               VARCHAR(160),
    email                   VARCHAR(160),
    loyalty_points_balance  INT NOT NULL DEFAULT 0 CHECK (loyalty_points_balance >= 0),
    loyalty_tier            loyalty_tier_enum NOT NULL DEFAULT 'bronze',
    total_orders_count      INT NOT NULL DEFAULT 0 CHECK (total_orders_count >= 0),
    total_spent_minor       BIGINT NOT NULL DEFAULT 0 CHECK (total_spent_minor >= 0),
    currency                CHAR(3) NOT NULL DEFAULT 'EGP',
    preferred_locale        VARCHAR(5) NOT NULL DEFAULT 'ar' CHECK (preferred_locale IN ('ar', 'en')),
    marketing_opt_in        BOOLEAN NOT NULL DEFAULT TRUE,
    last_order_at           TIMESTAMPTZ,
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_customers_tenant_phone UNIQUE (tenant_id, phone)
);

-- 5.7 Customer Saved Addresses (For Call Center 1-Click Dispatch & Online Checkout)
CREATE TABLE customer_addresses (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id         UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    delivery_zone_id    UUID REFERENCES delivery_zones(id) ON DELETE SET NULL,
    label               VARCHAR(60) NOT NULL DEFAULT 'المنزل',
    city                VARCHAR(80) NOT NULL DEFAULT 'Cairo',
    area                VARCHAR(100),
    street              VARCHAR(200) NOT NULL,
    building            VARCHAR(60),
    floor               VARCHAR(30),
    apartment           VARCHAR(30),
    landmark            TEXT,
    latitude            NUMERIC(10, 7),
    longitude           NUMERIC(10, 7),
    is_default          BOOLEAN NOT NULL DEFAULT FALSE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5.8 Smart Coupons & Aggregator-to-Direct Conversion Engine
CREATE TABLE coupons (
    id                                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code                                VARCHAR(50) NOT NULL,
    name_ar                             VARCHAR(160) NOT NULL,
    name_en                             VARCHAR(160),
    discount_type                       coupon_discount_type_enum NOT NULL,
    discount_pct                        NUMERIC(5, 2) CHECK (discount_pct IS NULL OR (discount_pct > 0 AND discount_pct <= 100)),
    discount_amount_minor               BIGINT CHECK (discount_amount_minor IS NULL OR discount_amount_minor > 0),
    min_order_minor                     BIGINT NOT NULL DEFAULT 0 CHECK (min_order_minor >= 0),
    max_discount_minor                  BIGINT CHECK (max_discount_minor IS NULL OR max_discount_minor > 0),
    currency                            CHAR(3) NOT NULL DEFAULT 'EGP',
    -- Aggregator-to-Direct Conversion Engine (QR printed on Talabat/Elmenus receipts)
    is_aggregator_converter             BOOLEAN NOT NULL DEFAULT FALSE,
    source_aggregator                   sales_channel_enum,
    aggregator_commission_pct_saved     NUMERIC(5, 2) CHECK (
        aggregator_commission_pct_saved IS NULL
        OR (aggregator_commission_pct_saved >= 0 AND aggregator_commission_pct_saved <= 100)
    ),
    target_customer_id                  UUID REFERENCES customers(id) ON DELETE SET NULL,
    allowed_channels                    JSONB NOT NULL DEFAULT '["direct_web", "whatsapp_ai", "call_center"]'::jsonb,
    first_direct_order_only             BOOLEAN NOT NULL DEFAULT FALSE,
    usage_limit_total                   INT CHECK (usage_limit_total IS NULL OR usage_limit_total >= 1),
    usage_limit_per_customer            INT NOT NULL DEFAULT 1 CHECK (usage_limit_per_customer >= 1),
    used_count                          INT NOT NULL DEFAULT 0 CHECK (used_count >= 0),
    valid_from                          TIMESTAMPTZ,
    valid_until                         TIMESTAMPTZ,
    is_active                           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_coupons_tenant_code UNIQUE (tenant_id, code),
    CONSTRAINT chk_coupon_value_by_type CHECK (
        (discount_type = 'percentage' AND discount_pct IS NOT NULL)
        OR (discount_type = 'fixed_minor' AND discount_amount_minor IS NOT NULL)
        OR (discount_type = 'free_delivery')
    ),
    CONSTRAINT chk_coupon_aggregator_source CHECK (
        (NOT is_aggregator_converter) OR source_aggregator IS NOT NULL
    )
);

-- 5.9 Orders (Offline-First Sync Keys, Egyptian Tax Waterfall, ROI Tracking, ETA E-Receipt)
CREATE TABLE orders (
    id                                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id                           UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    order_number                        VARCHAR(40) NOT NULL,
    display_queue_number                INT,
    -- Offline-First Cashier PWA Outbox Sync & Deduplication
    pos_terminal_id                     VARCHAR(64),
    local_offline_seq                   BIGINT,
    client_idempotency_key              VARCHAR(128),
    created_offline                     BOOLEAN NOT NULL DEFAULT FALSE,
    offline_created_at                  TIMESTAMPTZ,
    synced_at                           TIMESTAMPTZ,
    -- Channel, Type & Context References
    channel                             sales_channel_enum NOT NULL,
    order_type                          order_type_enum NOT NULL,
    status                              order_status_enum NOT NULL DEFAULT 'confirmed',
    payment_status                      order_payment_status_enum NOT NULL DEFAULT 'unpaid',
    price_list_id                       UUID REFERENCES price_lists(id) ON DELETE SET NULL,
    customer_id                         UUID REFERENCES customers(id) ON DELETE SET NULL,
    delivery_address_id                 UUID REFERENCES customer_addresses(id) ON DELETE SET NULL,
    table_id                            UUID REFERENCES dining_tables(id) ON DELETE SET NULL,
    table_session_id                    UUID REFERENCES table_sessions(id) ON DELETE SET NULL,
    shift_id                            UUID REFERENCES shifts(id) ON DELETE SET NULL,
    cash_drawer_session_id              UUID REFERENCES cash_drawer_sessions(id) ON DELETE SET NULL,
    cashier_user_id                     UUID REFERENCES users(id) ON DELETE SET NULL,
    coupon_id                           UUID REFERENCES coupons(id) ON DELETE SET NULL,
    -- Financial Waterfall in Minor Units (Egyptian Piasters)
    subtotal_minor                      BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_minor >= 0),
    discount_minor                      BIGINT NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
    service_charge_rate_pct_snapshot    NUMERIC(5, 2) NOT NULL DEFAULT 0.00 CHECK (service_charge_rate_pct_snapshot >= 0),
    service_charge_minor                BIGINT NOT NULL DEFAULT 0 CHECK (service_charge_minor >= 0),
    vat_rate_pct_snapshot               NUMERIC(5, 2) NOT NULL DEFAULT 14.00 CHECK (vat_rate_pct_snapshot >= 0),
    vat_minor                           BIGINT NOT NULL DEFAULT 0 CHECK (vat_minor >= 0),
    tax_inclusive_snapshot              BOOLEAN NOT NULL DEFAULT TRUE,
    delivery_fee_minor                  BIGINT NOT NULL DEFAULT 0 CHECK (delivery_fee_minor >= 0),
    packaging_fee_minor                 BIGINT NOT NULL DEFAULT 0 CHECK (packaging_fee_minor >= 0),
    tip_minor                           BIGINT NOT NULL DEFAULT 0 CHECK (tip_minor >= 0),
    total_minor                         BIGINT NOT NULL DEFAULT 0 CHECK (total_minor >= 0),
    -- Aggregator-to-Direct ROI Counter ("RestoFlow saved you X EGP in commissions")
    estimated_commission_saved_minor    BIGINT NOT NULL DEFAULT 0 CHECK (estimated_commission_saved_minor >= 0),
    currency                            CHAR(3) NOT NULL DEFAULT 'EGP',
    -- Loyalty Hooks
    loyalty_points_earned               INT NOT NULL DEFAULT 0 CHECK (loyalty_points_earned >= 0),
    loyalty_points_redeemed             INT NOT NULL DEFAULT 0 CHECK (loyalty_points_redeemed >= 0),
    -- Egyptian Tax Authority (ETA) E-Receipt Readiness Hooks
    ereceipt_uuid                       VARCHAR(100),
    ereceipt_long_id                    VARCHAR(160),
    ereceipt_status                     ereceipt_status_enum NOT NULL DEFAULT 'not_applicable',
    ereceipt_submitted_at               TIMESTAMPTZ,
    ereceipt_response_payload           JSONB,
    -- Lifecycle Timestamps & Notes
    external_aggregator_order_ref       VARCHAR(100),
    customer_notes                      TEXT,
    kitchen_notes                       TEXT,
    cancel_reason                       TEXT,
    placed_at                           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    accepted_at                         TIMESTAMPTZ,
    ready_at                            TIMESTAMPTZ,
    completed_at                        TIMESTAMPTZ,
    cancelled_at                        TIMESTAMPTZ,
    created_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_orders_branch_order_number UNIQUE (branch_id, order_number),
    CONSTRAINT uq_orders_tenant_idempotency UNIQUE (tenant_id, client_idempotency_key)
);

-- 5.10 Order Items (Mandatory Snapshotting of Bilingual Names, Sale Price, BOM Cost & Modifiers)
CREATE TABLE order_items (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id                   UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    order_id                    UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id                  UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    variant_id                  UUID REFERENCES product_variants(id) ON DELETE RESTRICT,
    station_id                  UUID REFERENCES kitchen_stations(id) ON DELETE SET NULL,
    -- Frozen Historical Snapshots at Moment of Sale
    item_name_ar_snapshot       VARCHAR(200) NOT NULL,
    item_name_en_snapshot       VARCHAR(200) NOT NULL,
    variant_name_ar_snapshot    VARCHAR(120),
    variant_name_en_snapshot    VARCHAR(120),
    sku_snapshot                VARCHAR(80),
    quantity                    NUMERIC(14, 4) NOT NULL CHECK (quantity > 0),
    unit_price_minor            BIGINT NOT NULL CHECK (unit_price_minor >= 0),
    modifiers_unit_minor        BIGINT NOT NULL DEFAULT 0 CHECK (modifiers_unit_minor >= 0),
    discount_minor              BIGINT NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
    line_total_minor            BIGINT NOT NULL CHECK (line_total_minor >= 0),
    unit_cost_snapshot_minor    BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost_snapshot_minor >= 0),
    currency                    CHAR(3) NOT NULL DEFAULT 'EGP',
    modifiers_snapshot          JSONB NOT NULL DEFAULT '[]'::jsonb,
    combo_selections_snapshot   JSONB NOT NULL DEFAULT '[]'::jsonb,
    -- KDS Lifecycle & SLA Tracking
    kitchen_status              kitchen_item_status_enum NOT NULL DEFAULT 'queued',
    guest_seat_label            VARCHAR(60),
    special_instructions        TEXT,
    sent_to_kitchen_at          TIMESTAMPTZ,
    started_preparing_at        TIMESTAMPTZ,
    ready_at                    TIMESTAMPTZ,
    served_at                   TIMESTAMPTZ,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5.11 Order Splits (Split Bill Equally, By Item, or Custom Share)
CREATE TABLE order_splits (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id               UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    order_id                UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    table_session_id        UUID REFERENCES table_sessions(id) ON DELETE SET NULL,
    split_index             SMALLINT NOT NULL CHECK (split_index >= 1),
    split_mode              split_mode_enum NOT NULL,
    guest_label             VARCHAR(80),
    allocated_items         JSONB NOT NULL DEFAULT '[]'::jsonb,
    subtotal_minor          BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_minor >= 0),
    tax_and_service_minor   BIGINT NOT NULL DEFAULT 0 CHECK (tax_and_service_minor >= 0),
    tip_minor               BIGINT NOT NULL DEFAULT 0 CHECK (tip_minor >= 0),
    amount_due_minor        BIGINT NOT NULL CHECK (amount_due_minor >= 0),
    amount_paid_minor       BIGINT NOT NULL DEFAULT 0 CHECK (amount_paid_minor >= 0),
    currency                CHAR(3) NOT NULL DEFAULT 'EGP',
    status                  split_payment_status_enum NOT NULL DEFAULT 'unpaid',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_order_splits_index UNIQUE (order_id, split_index)
);

-- 5.12 Deliveries (Driver Mini-PWA, Click-to-Call/Maps, COD Custody & 3rd-Party Fleet Dispatch)
CREATE TABLE deliveries (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id                   UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    order_id                    UUID NOT NULL CONSTRAINT uq_deliveries_order UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    delivery_zone_id            UUID REFERENCES delivery_zones(id) ON DELETE SET NULL,
    dispatch_provider           dispatch_provider_enum NOT NULL DEFAULT 'in_house',
    external_dispatch_ref       VARCHAR(120),
    external_tracking_url       TEXT,
    dispatch_cost_minor         BIGINT NOT NULL DEFAULT 0 CHECK (dispatch_cost_minor >= 0),
    driver_user_id              UUID REFERENCES users(id) ON DELETE SET NULL,
    customer_address_snapshot   JSONB NOT NULL,
    google_maps_url             TEXT,
    status                      delivery_status_enum NOT NULL DEFAULT 'pending_assignment',
    is_cod                      BOOLEAN NOT NULL DEFAULT TRUE,
    cod_expected_minor          BIGINT NOT NULL DEFAULT 0 CHECK (cod_expected_minor >= 0),
    cod_collected_minor         BIGINT NOT NULL DEFAULT 0 CHECK (cod_collected_minor >= 0),
    cod_status                  cod_status_enum NOT NULL DEFAULT 'pending_collection',
    currency                    CHAR(3) NOT NULL DEFAULT 'EGP',
    assigned_at                 TIMESTAMPTZ,
    picked_up_at                TIMESTAMPTZ,
    delivered_at                TIMESTAMPTZ,
    failure_reason              TEXT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5.13 Customer Loyalty Points Ledger
CREATE TABLE loyalty_transactions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id     UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    order_id        UUID REFERENCES orders(id) ON DELETE SET NULL,
    points_delta    INT NOT NULL CHECK (points_delta <> 0),
    balance_after   INT NOT NULL CHECK (balance_after >= 0),
    reason          VARCHAR(100) NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5.14 Customer Reviews & AI Sentiment Analysis
CREATE TABLE customer_reviews (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id               UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    order_id                UUID NOT NULL CONSTRAINT uq_customer_reviews_order UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    customer_id             UUID REFERENCES customers(id) ON DELETE SET NULL,
    overall_rating          SMALLINT NOT NULL CHECK (overall_rating BETWEEN 1 AND 5),
    food_rating             SMALLINT CHECK (food_rating IS NULL OR food_rating BETWEEN 1 AND 5),
    service_rating          SMALLINT CHECK (service_rating IS NULL OR service_rating BETWEEN 1 AND 5),
    delivery_rating         SMALLINT CHECK (delivery_rating IS NULL OR delivery_rating BETWEEN 1 AND 5),
    comment                 TEXT,
    ai_sentiment_label      VARCHAR(20) CHECK (ai_sentiment_label IS NULL OR ai_sentiment_label IN ('positive', 'neutral', 'negative', 'mixed')),
    ai_sentiment_score      NUMERIC(4, 3) CHECK (ai_sentiment_score IS NULL OR (ai_sentiment_score >= -1 AND ai_sentiment_score <= 1)),
    public_reply            TEXT,
    replied_by_user_id      UUID REFERENCES users(id) ON DELETE SET NULL,
    replied_at              TIMESTAMPTZ,
    is_published            BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


-- ============================================================================
-- 6. DOMAIN 5: PAYMENTS, INSTAPAY OCR DEDUPLICATION, NOTIFICATIONS & AI JOBS
-- ============================================================================

-- 6.1 Payment Providers Registry (Platform Catalog: Paymob, FawryPay, Kashier, PayTabs, Geidea, InstaPay)
CREATE TABLE payment_providers (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code                VARCHAR(40) NOT NULL CONSTRAINT uq_payment_providers_code UNIQUE,
    name_ar             VARCHAR(100) NOT NULL,
    name_en             VARCHAR(100) NOT NULL,
    supported_methods   JSONB NOT NULL DEFAULT '[]'::jsonb,
    supports_webhooks   BOOLEAN NOT NULL DEFAULT TRUE,
    supports_refunds    BOOLEAN NOT NULL DEFAULT TRUE,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6.2 Tenant Payment Gateway Settings (Model A BYO Encrypted Merchant Keys -> Model C Sub-Merchant Hook)
CREATE TABLE tenant_payment_settings (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id                   UUID REFERENCES branches(id) ON DELETE CASCADE,
    provider_id                 UUID NOT NULL REFERENCES payment_providers(id) ON DELETE RESTRICT,
    settlement_model            payment_settlement_model_enum NOT NULL DEFAULT 'model_a_byo',
    mode                        payment_env_mode_enum NOT NULL DEFAULT 'test',
    -- AES-256-GCM / KMS Envelope Encrypted API Keys, Integration IDs & HMAC Secrets
    credentials_encrypted       BYTEA NOT NULL,
    encryption_key_version      VARCHAR(40) NOT NULL DEFAULT 'v1',
    webhook_hmac_encrypted      BYTEA,
    platform_submerchant_id     VARCHAR(120),
    instapay_ipa_address        VARCHAR(120),
    is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6.3 Payments (Idempotent Payment Attempts Across Cash, 3DS Cards, Meeza, Wallets, Fawry & InstaPay)
CREATE TABLE payments (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id               UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    order_id                UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    order_split_id          UUID REFERENCES order_splits(id) ON DELETE SET NULL,
    provider_id             UUID REFERENCES payment_providers(id) ON DELETE RESTRICT,
    cash_drawer_session_id  UUID REFERENCES cash_drawer_sessions(id) ON DELETE SET NULL,
    method                  payment_method_enum NOT NULL,
    amount_minor            BIGINT NOT NULL CHECK (amount_minor > 0),
    gateway_fee_minor       BIGINT NOT NULL DEFAULT 0 CHECK (gateway_fee_minor >= 0),
    currency                CHAR(3) NOT NULL DEFAULT 'EGP',
    status                  payment_status_enum NOT NULL DEFAULT 'pending',
    provider_ref            VARCHAR(160),
    fawry_reference_code    VARCHAR(64),
    idempotency_key         VARCHAR(128) NOT NULL CONSTRAINT uq_payments_idempotency_key UNIQUE,
    reconciliation_status   reconciliation_status_enum NOT NULL DEFAULT 'unreconciled',
    reconciled_at           TIMESTAMPTZ,
    expires_at              TIMESTAMPTZ,
    paid_at                 TIMESTAMPTZ,
    failure_code            VARCHAR(80),
    failure_message         TEXT,
    metadata                JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6.4 InstaPay OCR Verifications (Strict UNIQUE Reference Number Deduplication Against Screenshot Reuse!)
CREATE TABLE instapay_verifications (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id                   UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    payment_id                  UUID NOT NULL CONSTRAINT uq_instapay_payment UNIQUE REFERENCES payments(id) ON DELETE CASCADE,
    -- Global UNIQUE constraint prevents reusing the same InstaPay reference across ANY order, branch, or tenant
    reference_number            VARCHAR(64) NOT NULL CONSTRAINT uq_instapay_reference_number UNIQUE,
    sender_ipa_masked           VARCHAR(120),
    receiver_ipa_extracted      VARCHAR(120),
    expected_amount_minor       BIGINT NOT NULL CHECK (expected_amount_minor > 0),
    ocr_extracted_amount_minor  BIGINT CHECK (ocr_extracted_amount_minor IS NULL OR ocr_extracted_amount_minor >= 0),
    currency                    CHAR(3) NOT NULL DEFAULT 'EGP',
    ocr_extracted_tx_at         TIMESTAMPTZ,
    ocr_confidence              NUMERIC(5, 4) CHECK (ocr_confidence IS NULL OR (ocr_confidence >= 0 AND ocr_confidence <= 1)),
    ocr_raw_payload             JSONB,
    receipt_image_url           TEXT NOT NULL,
    receipt_image_sha256        CHAR(64),
    status                      instapay_verification_status_enum NOT NULL DEFAULT 'pending_review',
    verified_by                 UUID REFERENCES users(id) ON DELETE SET NULL,
    verified_at                 TIMESTAMPTZ,
    rejection_reason            TEXT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_instapay_ref_nonempty CHECK (length(btrim(reference_number)) >= 6)
);

-- 6.5 Payment Webhook Events (HMAC Signature Verification & Event Idempotency Log)
CREATE TABLE payment_events (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    payment_id              UUID REFERENCES payments(id) ON DELETE SET NULL,
    provider_id             UUID NOT NULL REFERENCES payment_providers(id) ON DELETE RESTRICT,
    event_type              VARCHAR(100) NOT NULL,
    event_idempotency_key   VARCHAR(160) NOT NULL CONSTRAINT uq_payment_events_idempotency UNIQUE,
    signature_valid         BOOLEAN NOT NULL,
    signature_header        VARCHAR(512),
    payload                 JSONB NOT NULL,
    processing_status       webhook_processing_status_enum NOT NULL DEFAULT 'received',
    processed_at            TIMESTAMPTZ,
    error_message           TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6.6 Payment Refunds (Full & Partial Refunds with Approval Trail)
CREATE TABLE refunds (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id               UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    payment_id              UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
    order_id                UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    amount_minor            BIGINT NOT NULL CHECK (amount_minor > 0),
    currency                CHAR(3) NOT NULL DEFAULT 'EGP',
    reason                  VARCHAR(255) NOT NULL,
    status                  refund_status_enum NOT NULL DEFAULT 'pending',
    provider_refund_ref     VARCHAR(160),
    idempotency_key         VARCHAR(128) NOT NULL CONSTRAINT uq_refunds_idempotency_key UNIQUE,
    requested_by_user_id    UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    approved_by_user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
    processed_at            TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6.7 Cash Settlements (Driver COD Handover & Cashier Drawer / Safe Settlements)
CREATE TABLE cash_settlements (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id               UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    settlement_number       VARCHAR(50) NOT NULL,
    settlement_type         cash_settlement_type_enum NOT NULL,
    driver_user_id          UUID REFERENCES users(id) ON DELETE RESTRICT,
    cash_drawer_session_id  UUID REFERENCES cash_drawer_sessions(id) ON DELETE SET NULL,
    expected_amount_minor   BIGINT NOT NULL CHECK (expected_amount_minor >= 0),
    actual_amount_minor     BIGINT NOT NULL CHECK (actual_amount_minor >= 0),
    variance_minor          BIGINT GENERATED ALWAYS AS (actual_amount_minor - expected_amount_minor) STORED,
    currency                CHAR(3) NOT NULL DEFAULT 'EGP',
    orders_count            INT NOT NULL DEFAULT 0 CHECK (orders_count >= 0),
    received_by_user_id     UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    notes                   TEXT,
    settled_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_cash_settlements_branch_num UNIQUE (branch_id, settlement_number),
    CONSTRAINT chk_driver_cod_requires_driver CHECK (
        settlement_type <> 'driver_cod' OR driver_user_id IS NOT NULL
    )
);

-- 6.8 Cash Settlement Order Breakdown (Links Each Driver COD Delivery to Its Settlement Batch)
CREATE TABLE cash_settlement_orders (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    settlement_id       UUID NOT NULL REFERENCES cash_settlements(id) ON DELETE CASCADE,
    order_id            UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    delivery_id         UUID CONSTRAINT uq_settlement_delivery UNIQUE REFERENCES deliveries(id) ON DELETE RESTRICT,
    amount_minor        BIGINT NOT NULL CHECK (amount_minor >= 0),
    currency            CHAR(3) NOT NULL DEFAULT 'EGP',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_settlement_order_pair UNIQUE (settlement_id, order_id)
);

-- 6.9 Multi-Channel Notification Logs (WhatsApp Business API, SMS OTP, PWA Push, Email)
CREATE TABLE notification_logs (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id               UUID REFERENCES branches(id) ON DELETE SET NULL,
    customer_id             UUID REFERENCES customers(id) ON DELETE SET NULL,
    order_id                UUID REFERENCES orders(id) ON DELETE SET NULL,
    channel                 notification_channel_enum NOT NULL,
    template_code           VARCHAR(100) NOT NULL,
    recipient               VARCHAR(160) NOT NULL,
    payload                 JSONB NOT NULL DEFAULT '{}'::jsonb,
    cost_minor              BIGINT NOT NULL DEFAULT 0 CHECK (cost_minor >= 0),
    currency                CHAR(3) NOT NULL DEFAULT 'EGP',
    provider_message_id     VARCHAR(160),
    status                  notification_status_enum NOT NULL DEFAULT 'queued',
    sent_at                 TIMESTAMPTZ,
    delivered_at            TIMESTAMPTZ,
    error_message           TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6.10 AI Suite Jobs & Token Quota Ledger (Menu OCR, Supplier Invoice OCR, WhatsApp Agent, BI Assistant)
CREATE TABLE ai_jobs (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id               UUID REFERENCES branches(id) ON DELETE SET NULL,
    requested_by_user_id    UUID REFERENCES users(id) ON DELETE SET NULL,
    customer_id             UUID REFERENCES customers(id) ON DELETE SET NULL,
    job_type                ai_job_type_enum NOT NULL,
    status                  ai_job_status_enum NOT NULL DEFAULT 'queued',
    model_provider          VARCHAR(50) NOT NULL DEFAULT 'google',
    model_name              VARCHAR(80) NOT NULL DEFAULT 'gemini-2.5-flash',
    input_media_url         TEXT,
    input_payload           JSONB NOT NULL DEFAULT '{}'::jsonb,
    structured_output       JSONB,
    prompt_tokens           INT NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
    completion_tokens       INT NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
    total_tokens            INT GENERATED ALWAYS AS (prompt_tokens + completion_tokens) STORED,
    estimated_cost_minor    BIGINT NOT NULL DEFAULT 0 CHECK (estimated_cost_minor >= 0),
    currency                CHAR(3) NOT NULL DEFAULT 'EGP',
    pii_masked              BOOLEAN NOT NULL DEFAULT TRUE,
    latency_ms              INT CHECK (latency_ms IS NULL OR latency_ms >= 0),
    target_entity_type      VARCHAR(60),
    target_entity_id        UUID,
    completed_at            TIMESTAMPTZ,
    error_message           TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


-- ============================================================================
-- 7. PERFORMANCE INDEXES & PARTIAL UNIQUE CONSTRAINTS
-- ============================================================================

-- Domain 1 Indexes
CREATE INDEX idx_tenant_subscriptions_tenant_status ON tenant_subscriptions (tenant_id, status);
CREATE INDEX idx_subscription_invoices_tenant_status ON subscription_invoices (tenant_id, status, due_at);
CREATE INDEX idx_branches_tenant_active ON branches (tenant_id, is_active);
CREATE INDEX idx_users_tenant_status ON users (tenant_id, status);
CREATE INDEX idx_users_tenant_drivers ON users (tenant_id, is_driver) WHERE is_driver = TRUE;
CREATE INDEX idx_user_branch_roles_lookup ON user_branch_roles (tenant_id, user_id, branch_id);
CREATE INDEX idx_shifts_branch_open ON shifts (tenant_id, branch_id, status) WHERE status = 'open';
CREATE INDEX idx_cash_drawer_branch_status ON cash_drawer_sessions (tenant_id, branch_id, status);
CREATE INDEX idx_audit_logs_tenant_created ON audit_logs (tenant_id, created_at DESC);
CREATE INDEX idx_audit_logs_entity_lookup ON audit_logs (tenant_id, entity_type, entity_id);

-- Domain 2 Indexes
CREATE INDEX idx_kitchen_stations_branch ON kitchen_stations (tenant_id, branch_id, is_active);
CREATE INDEX idx_categories_tenant_sort ON categories (tenant_id, is_active, sort_order);
CREATE INDEX idx_products_tenant_category ON products (tenant_id, category_id, is_available) WHERE deleted_at IS NULL;
CREATE INDEX idx_products_name_ar_trgm ON products USING gin (name_ar gin_trgm_ops);
CREATE INDEX idx_products_name_en_trgm ON products USING gin (name_en gin_trgm_ops);
CREATE INDEX idx_product_variants_product ON product_variants (tenant_id, product_id, sort_order);
CREATE INDEX idx_modifiers_group ON modifiers (tenant_id, modifier_group_id, sort_order);
CREATE INDEX idx_price_lists_channel ON price_lists (tenant_id, branch_id, channel, is_active);
CREATE UNIQUE INDEX uq_pli_list_product ON price_list_items (price_list_id, product_id) WHERE product_id IS NOT NULL;
CREATE UNIQUE INDEX uq_pli_list_variant ON price_list_items (price_list_id, variant_id) WHERE variant_id IS NOT NULL;
CREATE UNIQUE INDEX uq_pli_list_modifier ON price_list_items (price_list_id, modifier_id) WHERE modifier_id IS NOT NULL;

-- Domain 3 Indexes
CREATE UNIQUE INDEX uq_units_system_code ON measurement_units (LOWER(code)) WHERE tenant_id IS NULL;
CREATE UNIQUE INDEX uq_units_tenant_code ON measurement_units (tenant_id, LOWER(code)) WHERE tenant_id IS NOT NULL;
CREATE INDEX idx_unit_conversions_lookup ON unit_conversions (from_unit_id, to_unit_id, tenant_id);
CREATE INDEX idx_inventory_items_tenant_prep ON inventory_items (tenant_id, is_prep_item, is_active);
CREATE INDEX idx_branch_stock_low_alert ON branch_stock (tenant_id, branch_id, inventory_item_id);
CREATE UNIQUE INDEX uq_recipes_menu_product_default ON recipes (tenant_id, product_id)
    WHERE recipe_type = 'menu_item' AND variant_id IS NULL AND is_active = TRUE;
CREATE UNIQUE INDEX uq_recipes_menu_variant_active ON recipes (tenant_id, variant_id)
    WHERE recipe_type = 'menu_item' AND variant_id IS NOT NULL AND is_active = TRUE;
CREATE UNIQUE INDEX uq_recipes_prep_output_active ON recipes (tenant_id, output_inventory_item_id)
    WHERE recipe_type = 'sub_recipe_prep' AND is_active = TRUE;
CREATE INDEX idx_recipe_ingredients_recipe ON recipe_ingredients (tenant_id, recipe_id);
CREATE INDEX idx_modifier_inv_rules_modifier ON modifier_inventory_rules (tenant_id, modifier_id);
CREATE INDEX idx_prep_batches_branch_date ON prep_batches (tenant_id, branch_id, prepared_at DESC);
CREATE INDEX idx_purchase_orders_branch_status ON purchase_orders (tenant_id, branch_id, status, created_at DESC);
CREATE INDEX idx_stock_transfers_branches ON stock_transfers (tenant_id, from_branch_id, to_branch_id, status);
CREATE INDEX idx_waste_logs_branch_date ON waste_logs (tenant_id, branch_id, logged_at DESC);
CREATE INDEX idx_stock_movements_item_ledger ON stock_movements (tenant_id, branch_id, inventory_item_id, created_at DESC);
CREATE INDEX idx_stock_movements_ref ON stock_movements (tenant_id, reference_type, reference_id);

-- Domain 4 Indexes
CREATE INDEX idx_dining_tables_branch_status ON dining_tables (tenant_id, branch_id, status);
CREATE INDEX idx_table_sessions_active_lookup ON table_sessions (tenant_id, branch_id, table_id, status)
    WHERE status IN ('pending_approval', 'active', 'bill_requested');
CREATE INDEX idx_table_service_requests_pending ON table_service_requests (tenant_id, branch_id, status, created_at)
    WHERE status IN ('pending', 'acknowledged');
-- Instant Call Center Phone Lookup & Name Trigram Search
CREATE INDEX idx_customers_phone_prefix ON customers (tenant_id, phone varchar_pattern_ops);
CREATE INDEX idx_customers_name_trgm ON customers USING gin (full_name gin_trgm_ops);
CREATE INDEX idx_customer_addresses_customer ON customer_addresses (tenant_id, customer_id, is_default DESC);
CREATE INDEX idx_coupons_aggregator_roi ON coupons (tenant_id, is_aggregator_converter, source_aggregator)
    WHERE is_aggregator_converter = TRUE;
-- High-Concurrency Order, Repeat-Last-Order & KDS Indexes
CREATE INDEX idx_orders_branch_placed ON orders (tenant_id, branch_id, placed_at DESC);
CREATE INDEX idx_orders_branch_active_status ON orders (tenant_id, branch_id, status)
    WHERE status NOT IN ('completed', 'cancelled', 'voided');
CREATE INDEX idx_orders_customer_repeat_last ON orders (tenant_id, customer_id, placed_at DESC)
    WHERE customer_id IS NOT NULL AND status = 'completed';
CREATE INDEX idx_orders_aggregator_saved_roi ON orders (tenant_id, branch_id, placed_at DESC)
    WHERE estimated_commission_saved_minor > 0;
CREATE INDEX idx_order_items_order ON order_items (tenant_id, order_id);
CREATE INDEX idx_order_items_kds_queue ON order_items (tenant_id, branch_id, station_id, kitchen_status, sent_to_kitchen_at)
    WHERE kitchen_status IN ('queued', 'preparing', 'ready');
CREATE INDEX idx_deliveries_driver_pwa ON deliveries (tenant_id, driver_user_id, status)
    WHERE status NOT IN ('delivered', 'failed', 'returned');
CREATE INDEX idx_deliveries_cod_unsettled ON deliveries (tenant_id, branch_id, driver_user_id, cod_status)
    WHERE is_cod = TRUE AND cod_status = 'collected_with_driver';

-- Domain 5 Indexes
CREATE UNIQUE INDEX uq_tenant_payment_settings_scope ON tenant_payment_settings (
    tenant_id,
    provider_id,
    mode,
    COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid)
);
CREATE INDEX idx_payments_order_status ON payments (tenant_id, order_id, status);
CREATE INDEX idx_payments_reconciliation ON payments (tenant_id, reconciliation_status, created_at)
    WHERE reconciliation_status <> 'matched';
-- Case-insensitive normalized uniqueness on InstaPay Reference Number + Image Hash lookup
CREATE UNIQUE INDEX uq_instapay_ref_normalized ON instapay_verifications (UPPER(BTRIM(reference_number)));
CREATE INDEX idx_instapay_image_hash ON instapay_verifications (receipt_image_sha256)
    WHERE receipt_image_sha256 IS NOT NULL;
CREATE INDEX idx_payment_events_provider_created ON payment_events (tenant_id, provider_id, created_at DESC);
CREATE INDEX idx_cash_settlements_branch_date ON cash_settlements (tenant_id, branch_id, settled_at DESC);
CREATE INDEX idx_notification_logs_tenant_status ON notification_logs (tenant_id, status, created_at DESC);
CREATE INDEX idx_ai_jobs_tenant_quota ON ai_jobs (tenant_id, job_type, created_at DESC);


-- ============================================================================
-- 8. IMMUTABILITY & UPDATED_AT TRIGGERS
-- ============================================================================

-- Append-Only Ledger Protection
CREATE TRIGGER trg_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION trigger_prevent_ledger_mutation();

CREATE TRIGGER trg_stock_movements_immutable
    BEFORE UPDATE OR DELETE ON stock_movements
    FOR EACH ROW EXECUTE FUNCTION trigger_prevent_ledger_mutation();

-- Automatic updated_at Maintenance on Mutable Tables
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'plans', 'tenants', 'tenant_subscriptions', 'subscription_invoices',
        'branches', 'users', 'roles', 'shifts', 'cash_drawer_sessions',
        'kitchen_stations', 'categories', 'products', 'product_variants',
        'modifier_groups', 'modifiers', 'price_lists', 'price_list_items',
        'branch_product_settings', 'inventory_items', 'branch_stock',
        'recipes', 'suppliers', 'purchase_orders', 'stock_transfers',
        'stock_counts', 'dining_zones', 'dining_tables', 'table_sessions',
        'delivery_zones', 'customers', 'customer_addresses', 'coupons',
        'orders', 'order_items', 'order_splits', 'deliveries',
        'customer_reviews', 'tenant_payment_settings', 'payments',
        'instapay_verifications', 'refunds', 'ai_jobs'
    ]
    LOOP
        EXECUTE format(
            'CREATE TRIGGER trg_%I_set_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();',
            tbl, tbl
        );
    END LOOP;
END;
$$;


-- ============================================================================
-- 9. POSTGRESQL ROW-LEVEL SECURITY (RLS) — STRICT MULTI-TENANT ISOLATION
-- ============================================================================

-- 9.1 Root Tenants Table Isolation (A tenant session can only view/update its own tenant record)
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;

CREATE POLICY rls_tenants_self_isolation ON tenants
    FOR ALL
    USING (id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 9.2 Hybrid Catalog Tables (System global defaults have tenant_id IS NULL; writes restricted to own tenant)
ALTER TABLE measurement_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE measurement_units FORCE ROW LEVEL SECURITY;

CREATE POLICY rls_measurement_units_read ON measurement_units
    FOR SELECT
    USING (
        tenant_id IS NULL
        OR tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    );

CREATE POLICY rls_measurement_units_write ON measurement_units
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE unit_conversions ENABLE ROW LEVEL SECURITY;
ALTER TABLE unit_conversions FORCE ROW LEVEL SECURITY;

CREATE POLICY rls_unit_conversions_read ON unit_conversions
    FOR SELECT
    USING (
        tenant_id IS NULL
        OR tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    );

CREATE POLICY rls_unit_conversions_write ON unit_conversions
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 9.3 Strict Tenant-Owned Tables (Every table carries tenant_id UUID NOT NULL + ENABLE & FORCE RLS)
-- Domain 1 Tenant-Owned Tables
ALTER TABLE tenant_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_tenant_subscriptions ON tenant_subscriptions
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE subscription_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_subscription_invoices ON subscription_invoices
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE branches FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_branches ON branches
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_users ON users
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_roles ON roles
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_role_permissions ON role_permissions
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE user_branch_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_branch_roles FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_user_branch_roles ON user_branch_roles
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE shifts FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_shifts ON shifts
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE cash_drawer_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_drawer_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_cash_drawer_sessions ON cash_drawer_sessions
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_audit_logs ON audit_logs
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- Domain 2 Tenant-Owned Tables
ALTER TABLE kitchen_stations ENABLE ROW LEVEL SECURITY;
ALTER TABLE kitchen_stations FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_kitchen_stations ON kitchen_stations
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_categories ON categories
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE products FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_products ON products
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_variants FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_product_variants ON product_variants
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE modifier_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE modifier_groups FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_modifier_groups ON modifier_groups
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE modifiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE modifiers FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_modifiers ON modifiers
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE product_modifier_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_modifier_groups FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_product_modifier_groups ON product_modifier_groups
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE combo_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE combo_items FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_combo_items ON combo_items
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE price_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_lists FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_price_lists ON price_lists
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE price_list_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_list_items FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_price_list_items ON price_list_items
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE branch_product_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE branch_product_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_branch_product_settings ON branch_product_settings
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- Domain 3 Tenant-Owned Tables
ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_items FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_inventory_items ON inventory_items
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE branch_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE branch_stock FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_branch_stock ON branch_stock
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipes FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_recipes ON recipes
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE recipe_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipe_ingredients FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_recipe_ingredients ON recipe_ingredients
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE modifier_inventory_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE modifier_inventory_rules FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_modifier_inventory_rules ON modifier_inventory_rules
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE prep_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE prep_batches FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_prep_batches ON prep_batches
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_suppliers ON suppliers
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_purchase_orders ON purchase_orders
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE purchase_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_order_items FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_purchase_order_items ON purchase_order_items
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE stock_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_transfers FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_stock_transfers ON stock_transfers
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE stock_transfer_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_transfer_items FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_stock_transfer_items ON stock_transfer_items
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE waste_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE waste_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_waste_logs ON waste_logs
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE stock_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_counts FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_stock_counts ON stock_counts
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE stock_count_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_count_items FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_stock_count_items ON stock_count_items
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_stock_movements ON stock_movements
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- Domain 4 Tenant-Owned Tables
ALTER TABLE dining_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE dining_zones FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_dining_zones ON dining_zones
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE dining_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE dining_tables FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_dining_tables ON dining_tables
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE table_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE table_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_table_sessions ON table_sessions
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE table_service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE table_service_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_table_service_requests ON table_service_requests
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE delivery_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_zones FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_delivery_zones ON delivery_zones
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_customers ON customers
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE customer_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_addresses FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_customer_addresses ON customer_addresses
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE coupons FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_coupons ON coupons
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_orders ON orders
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_order_items ON order_items
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE order_splits ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_splits FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_order_splits ON order_splits
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE deliveries FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_deliveries ON deliveries
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE loyalty_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_transactions FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_loyalty_transactions ON loyalty_transactions
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE customer_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_customer_reviews ON customer_reviews
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- Domain 5 Tenant-Owned Tables
ALTER TABLE tenant_payment_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_payment_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_tenant_payment_settings ON tenant_payment_settings
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_payments ON payments
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE instapay_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE instapay_verifications FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_instapay_verifications ON instapay_verifications
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_events FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_payment_events ON payment_events
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE refunds FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_refunds ON refunds
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE cash_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_settlements FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_cash_settlements ON cash_settlements
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE cash_settlement_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_settlement_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_cash_settlement_orders ON cash_settlement_orders
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE notification_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_notification_logs ON notification_logs
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE ai_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_isolation_ai_jobs ON ai_jobs
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

COMMIT;
