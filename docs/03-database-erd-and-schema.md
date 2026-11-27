# 03 — المعمارية الهندسية لقاعدة البيانات ومخططات العلاقات (Database Architecture, ERD & RLS Guide)

> [!IMPORTANT]
> تُمثل هذه الوثيقة المرجع الهندسي الرسمي لمعمارية البيانات في نظام **RestoFlow** (نظام تشغيل المطاعم والطلب المباشر متعدد المستأجرين لمصر والشرق الأوسط)، وهي متطابقة بنسبة 100% مع السكربت التنفيذي الكامل لمحرك **PostgreSQL 16** الموجود في ملف [schema.sql](./schema.sql).

---

## 1. الفلسفة الهندسية والقواعد التصميمية الصارمة (Core Database Design Rules)

صُممت قاعدة بيانات **RestoFlow** وفق نموذج **قاعدة بيانات مشتركة ومخطط مشترك مع عزل صارم على مستوى الصفوف (Shared Database, Shared Schema + Strict PostgreSQL Row-Level Security)** لتحقيق التوازن المثالي بين الكفاءة التشغيلية، سهولة الترحيل عبر `Alembic`، والعزل الأمني التام بين العلامات التجارية:

| القاعدة المعمارية | التطبيق الفعلي في `PostgreSQL 16` | الهدف التشغيلي والمحاسبي |
| :--- | :--- | :--- |
| **1. الهرمية وعزل المستأجرين (`RLS`)** | التسلسل `Platform -> tenants -> branches`. كل جدول مملوك للمستأجر يحمل `tenant_id UUID NOT NULL REFERENCES tenants(id)` مع تفعيل `ENABLE ROW LEVEL SECURITY` و`FORCE ROW LEVEL SECURITY` مقترناً بـ `current_setting('app.current_tenant_id', true)::uuid`. | منع أي تسريب للبيانات بين المطاعم حتى في حال وجود خطأ برمجي بنسيان شرط `WHERE tenant_id = ...` في الكود أو في استعلامات الذكاء الاصطناعي. |
| **2. الأموال بالوحدات الصغرى (`Minor Units`)** | تُخزن جميع المبالغ المالية والأسعار والتكاليف والضرائب بنوع `BIGINT` بلاحقة `_minor` تمثل **القروش المصرية الصحيحة (Piasters)** حيث `100 قرش = 1.00 ج.م`، مع عمود `currency CHAR(3) NOT NULL DEFAULT 'EGP'`. يُحظر استخدام `FLOAT` أو `REAL` نهائياً. | القضاء الجذري على أخطاء التقريب العشري (`IEEE 754 Floating-Point Drift`) في شلال الضرائب والخدمة وتقسيم الفواتير وتسويات الكاشير والطيارين. |
| **3. دقة الكميات ومعاملات الوصفات** | تُخزن أرصدة المخزون وكميات الطلبات بنوع `NUMERIC(14, 4)`، ومعاملات تحويل الوحدات ومقادير الوصفات (`BOM`) بنوع `NUMERIC(14, 6)`. | دعم التحويل الدقيق من وحدات الشراء الكبيرة (شوال/كرتونة) إلى وحدات التخزين (كجم/لتر) ثم وحدات الوصفة الدقيقة (جرام/ملليلتر) دون فقدان كسور مؤثرة في التكلفة. |
| **4. التجميد اللحظي (`Snapshotting`)** | تجميد الاسم بالعربية والإنجليزية، سعر البيع، تكلفة الوصفة النظرية (`unit_cost_snapshot_minor`)، وتفاصيل الإضافات (`modifiers_snapshot JSONB`) ونسب الضريبة والخدمة في `orders` و`order_items` لحظة البيع. | ضمان عدم تشوه تقارير الأرباح التاريخية (`Food Cost %` و`Gross Margin`) عند تغيير أسعار المنيو أو ارتفاع أسعار توريد الخامات لاحقاً. |
| **5. السجلات غير القابلة للتعديل (`Immutable Ledgers`)** | حماية جدولي حركات المخزون (`stock_movements`) وسجل المراجعة الأمني (`audit_logs`) عبر مشغلات (`BEFORE UPDATE OR DELETE Triggers`) ترفض التعديل أو الحذف على مستوى المحرك. | توفير أثر تدقيقي جنائي ومالي موثوق (`Audit Trail`) يكشف الهدر والتلاعب وإلغاء الطلبات بعد الطباعة. |
| **6. المفاتيح والطوابع الزمنية** | جميع المفاتيح الأساسية `UUID` تُولَّد عبر `gen_random_uuid()`، وجميع الأزمنة `TIMESTAMPTZ NOT NULL DEFAULT NOW()` بترميز `UTC` مع العرض بتوقيت `Africa/Cairo`. | تمكين توليد المعرفات محلياً في وضع عدم الاتصال (`Offline-First POS`) دون تصادم المفاتيح المتسلسلة (`BIGSERIAL`) عند عودة الإنترنت. |

---

## 2. مصفوفة التغطية مقابل خارطة الطريق المرحلية (MVP 1 → MVP 5 Alignment)

تغطي بنية الجداول (65 جدولاً مقسمة إلى 5 نطاقات وظيفية) كافة متطلبات مراحل الإطلاق الخمس دون الحاجة لإعادة هيكلة كاسرة (`Breaking Schema Refactoring`) مستقبلاً:

| المرحلة | نطاق الإطلاق الوظيفي | الجداول الأساسية الداعمة في `schema.sql` |
| :--- | :--- | :--- |
| **MVP 1** | التأسيس متعدد المستأجرين، المنيو `RTL`، قوائم الأسعار حسب القناة، كاشير البيع السريع والهاتف (`Call Center`)، الطباعة الحرارية الصامتة، المتجر المباشر (نقدي)، كوبون التحويل من تطبيقات التوصيل، والورديات الأساسية (`Z-Report`). | `tenants`, `branches`, `users`, `roles`, `shifts`, `cash_drawer_sessions`, `kitchen_stations`, `categories`, `products`, `product_variants`, `modifier_groups`, `modifiers`, `product_modifier_groups`, `combo_items`, `price_lists`, `price_list_items`, `delivery_zones`, `customers`, `customer_addresses`, `coupons`, `orders`, `order_items` |
| **MVP 2** | خريطة الصالة والطاولات، طلب `QR` المحمي من التلاعب (`Anti-Spam`)، تقسيم الفاتورة، شاشة المطبخ اللحظية (`KDS`)، صلاحيات `RBAC` وسجل المراجعة، الكاشير أوفلاين (`Offline PWA`)، وتطبيق الطيارين وتسوياتهم النقدية. | `dining_zones`, `dining_tables`, `table_sessions`, `table_service_requests`, `order_splits`, `permissions`, `role_permissions`, `user_branch_roles`, `audit_logs`, `deliveries`, `cash_settlements`, `cash_settlement_orders` |
| **MVP 3** | المخزون الذكي، محرك تحويل الوحدات، الوصفات (`BOM`) والتحضيرات المسبقة (`Sub-Recipes`)، قواعد مخزون الإضافات، الهدر والجرد الدوري، المدفوعات الإلكترونية المصرية، تحقق **InstaPay OCR**، والإشعارات (`WhatsApp/SMS`). | `measurement_units`, `unit_conversions`, `inventory_items`, `branch_stock`, `recipes`, `recipe_ingredients`, `modifier_inventory_rules`, `prep_batches`, `waste_logs`, `stock_counts`, `stock_count_items`, `stock_movements`, `payment_providers`, `tenant_payment_settings`, `payments`, `instapay_verifications`, `payment_events`, `refunds`, `notification_logs` |
| **MVP 4** | إدارة السلاسل وتعدد الفروع، التحويلات المخزنية بين الفروع، فوترة واشتراكات المنصة (`SaaS Billing`)، الموردون وأوامر الشراء، نظام نقاط الولاء، وتقييمات العملاء. | `plans`, `tenant_subscriptions`, `subscription_invoices`, `branch_product_settings`, `stock_transfers`, `stock_transfer_items`, `suppliers`, `purchase_orders`, `purchase_order_items`, `loyalty_transactions`, `customer_reviews` |
| **MVP 5** | جناح الذكاء الاصطناعي (`AI Menu Onboarding OCR`, `Supplier Invoice OCR`, وكيل الطلب الصوتي والنصي عبر واتساب باللهجة المصرية، هندسة المنيو، ومساعد الأعمال `BI Assistant` المعزول للقراءة فقط) والربط مع أساطيل التوصيل الخارجية. | `ai_jobs` + حقول الحصص (`monthly_ai_tokens_quota`, `ai_tokens_used_in_period`) في `plans` و`tenant_subscriptions` + حقول `dispatch_provider` في `deliveries` و`ai_sentiment_label` في `customer_reviews` |

---

## 3. النطاق الأول (Domain 1): المنصة، المستأجرون، الاشتراكات، الفروع، الصلاحيات (`RBAC`)، الورديات وسجل المراجعة

### 3.1 مخطط العلاقات للنطاق الأول (`Domain 1 ERD`)

```mermaid
erDiagram
    PLANS ||--o{ TENANT_SUBSCRIPTIONS : "defines_limits"
    TENANTS ||--o{ TENANT_SUBSCRIPTIONS : "subscribes"
    TENANT_SUBSCRIPTIONS ||--o{ SUBSCRIPTION_INVOICES : "bills"
    TENANTS ||--|{ BRANCHES : "operates"
    TENANTS ||--|{ USERS : "employs"
    TENANTS ||--|{ ROLES : "defines"
    ROLES ||--o{ ROLE_PERMISSIONS : "grants"
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : "included_in"
    USERS ||--o{ USER_BRANCH_ROLES : "assigned"
    BRANCHES ||--o{ USER_BRANCH_ROLES : "scopes"
    ROLES ||--o{ USER_BRANCH_ROLES : "applies"
    BRANCHES ||--o{ SHIFTS : "hosts"
    USERS ||--o{ SHIFTS : "clocks_in"
    SHIFTS |o--o{ CASH_DRAWER_SESSIONS : "tracks_drawer"
    BRANCHES ||--o{ CASH_DRAWER_SESSIONS : "reconciles"
    TENANTS ||--o{ AUDIT_LOGS : "records"
    USERS |o--o{ AUDIT_LOGS : "performs"

    PLANS {
        uuid id PK
        varchar code UK "basic | pro | enterprise"
        bigint monthly_price_minor "in EGP piasters"
        int max_branches
        bigint monthly_ai_tokens_quota
        jsonb feature_flags
    }
    TENANTS {
        uuid id PK
        varchar slug UK "slug.restoflow.com"
        varchar custom_domain UK
        varchar name_ar
        varchar name_en
        enum status
        char currency "EGP"
    }
    TENANT_SUBSCRIPTIONS {
        uuid id PK
        uuid tenant_id FK
        uuid plan_id FK
        enum status
        bigint price_snapshot_minor
        bigint ai_tokens_used_in_period
        timestamptz current_period_end
    }
    SUBSCRIPTION_INVOICES {
        uuid id PK
        uuid tenant_id FK
        uuid subscription_id FK
        varchar invoice_number UK
        bigint total_minor
        enum status
    }
    BRANCHES {
        uuid id PK
        uuid tenant_id FK
        varchar code
        varchar name_ar
        numeric dine_in_service_charge_pct "Default 12.00"
        numeric default_vat_rate_pct "Default 14.00"
        boolean prices_tax_inclusive
        varchar eta_branch_code "Tax Authority code"
        jsonb print_bridge_config
    }
    USERS {
        uuid id PK
        uuid tenant_id FK
        varchar phone
        varchar full_name_ar
        text pos_pin_hash "Fast cashier PIN"
        boolean is_driver
        enum status
    }
    ROLES {
        uuid id PK
        uuid tenant_id FK
        varchar code
        varchar name_ar
        boolean is_system_role
    }
    PERMISSIONS {
        uuid id PK
        varchar code UK "orders.void | discounts.apply"
        varchar module
    }
    ROLE_PERMISSIONS {
        uuid id PK
        uuid tenant_id FK
        uuid role_id FK
        uuid permission_id FK
    }
    USER_BRANCH_ROLES {
        uuid id PK
        uuid tenant_id FK
        uuid user_id FK
        uuid branch_id FK
        uuid role_id FK
    }
    SHIFTS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        uuid user_id FK
        enum status
        timestamptz clock_in_at
        timestamptz clock_out_at
    }
    CASH_DRAWER_SESSIONS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        uuid shift_id FK
        bigint opening_cash_minor
        bigint expected_closing_cash_minor
        bigint actual_closing_cash_minor
        bigint variance_minor "Generated column"
        varchar z_report_number
    }
    AUDIT_LOGS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        uuid actor_user_id FK
        varchar action
        varchar entity_type
        uuid entity_id
        jsonb old_values
        jsonb new_values
        inet ip_address
    }
```

### 3.2 تفاصيل الجداول والضوابط الهندسية في النطاق الأول

- **باقات المنصة والاشتراكات (`plans`, `tenant_subscriptions`, `subscription_invoices`)**:
  - جدول `plans` هو جدول كتالوج عام على مستوى المنصة يحدد الحدود القصوى (`max_branches`, `max_staff_users`, `monthly_orders_limit`, `monthly_ai_tokens_quota`) ومصفوفة الميزات (`feature_flags JSONB`).
  - جدول `tenant_subscriptions` يحتفظ بلقطة سعر الاشتراك (`price_snapshot_minor`) واستهلاك الفترة الحالية من الطلبات ووحدات الذكاء الاصطناعي (`ai_tokens_used_in_period`) لمنع تجاوز الحصة المسموحة.
- **الفروع وإعدادات الضرائب والطباعة (`branches`)**:
  - يخزن إعدادات الضريبة والخدمة المصرية لكل فرع (`dine_in_service_charge_pct` افتراضياً `12.00%`، `default_vat_rate_pct` افتراضياً `14.00%`، `vat_applies_to_service_charge`، و`prices_tax_inclusive`) بالإضافة إلى كود الفرع لدى مصلحة الضرائب المصرية (`eta_branch_code`) وإعدادات وكيل الطباعة الحرارية المحلي (`print_bridge_config`).
- **الصلاحيات الدقيقة متعددة الفروع (`users`, `roles`, `permissions`, `role_permissions`, `user_branch_roles`)**:
  - يتيح `user_branch_roles` تعيين الموظف بدور مختلف في كل فرع (مثال: مدير فرع في مدينة نصر، ومشرف عرض فقط في فرع المعادي)، مع دعم رمز دخول سريع مشفر (`pos_pin_hash`) للتبديل اللحظي على شاشة الكاشير أو اعتماد الخصومات والإلغاءات من المدير.
- **درج النقدية وتقرير إغلاق اليومية (`cash_drawer_sessions`)**:
  - يستخدم عموداً محسوباً تلقائياً في PostgreSQL 16 (`variance_minor GENERATED ALWAYS AS (actual_closing_cash_minor - expected_closing_cash_minor) STORED`) لضمان دقة كشف العجز أو الزيادة عند إصدار تقرير الإغلاق اليومي (`Z-Report`).

---

## 4. النطاق الثاني (Domain 2): المنيو ثنائي اللغة، الأحجام، الإضافات، الكومبو، أقسام المطبخ وقوائم الأسعار

### 4.1 مخطط العلاقات للنطاق الثاني (`Domain 2 ERD`)

```mermaid
erDiagram
    BRANCHES |o--o{ KITCHEN_STATIONS : "routes_tickets"
    CATEGORIES |o--o{ CATEGORIES : "subcategories"
    CATEGORIES ||--o{ PRODUCTS : "classifies"
    KITCHEN_STATIONS |o--o{ PRODUCTS : "prepares"
    PRODUCTS ||--o{ PRODUCT_VARIANTS : "sized_as"
    PRODUCTS ||--o{ PRODUCT_MODIFIER_GROUPS : "allows_groups"
    MODIFIER_GROUPS ||--o{ PRODUCT_MODIFIER_GROUPS : "attached_to"
    MODIFIER_GROUPS ||--|{ MODIFIERS : "contains"
    PRODUCTS ||--o{ COMBO_ITEMS : "bundles_combo"
    PRODUCTS ||--o{ COMBO_ITEMS : "included_as_component"
    PRODUCT_VARIANTS |o--o{ COMBO_ITEMS : "specific_size"
    BRANCHES |o--o{ PRICE_LISTS : "overrides_channel"
    PRICE_LISTS ||--|{ PRICE_LIST_ITEMS : "prices"
    PRODUCTS |o--o{ PRICE_LIST_ITEMS : "custom_product_price"
    PRODUCT_VARIANTS |o--o{ PRICE_LIST_ITEMS : "custom_variant_price"
    MODIFIERS |o--o{ PRICE_LIST_ITEMS : "custom_modifier_price"
    BRANCHES ||--o{ BRANCH_PRODUCT_SETTINGS : "controls_availability"
    PRODUCTS ||--o{ BRANCH_PRODUCT_SETTINGS : "branch_override"

    KITCHEN_STATIONS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        varchar code "grill | cold | drinks"
        enum printer_connection_type "webusb | lan_bridge"
        inet printer_ip
        int printer_port "Default 9100"
        smallint paper_width_mm "58 or 80"
        int sla_critical_seconds
    }
    CATEGORIES {
        uuid id PK
        uuid tenant_id FK
        uuid parent_id FK
        varchar name_ar
        varchar name_en
        jsonb daypart_schedule "Breakfast/Lunch/Dinner"
        int sort_order
    }
    PRODUCTS {
        uuid id PK
        uuid tenant_id FK
        uuid category_id FK
        uuid station_id FK
        varchar name_ar
        varchar name_en
        bigint base_price_minor
        jsonb tags
        jsonb allergens
        int calories
        boolean is_combo
        boolean is_available
    }
    PRODUCT_VARIANTS {
        uuid id PK
        uuid tenant_id FK
        uuid product_id FK
        varchar name_ar
        varchar name_en
        bigint price_minor
        boolean is_default
    }
    MODIFIER_GROUPS {
        uuid id PK
        uuid tenant_id FK
        varchar name_ar
        smallint min_select
        smallint max_select
        boolean is_required
    }
    MODIFIERS {
        uuid id PK
        uuid tenant_id FK
        uuid modifier_group_id FK
        varchar name_ar
        bigint price_minor
        boolean is_available
    }
    PRODUCT_MODIFIER_GROUPS {
        uuid id PK
        uuid tenant_id FK
        uuid product_id FK
        uuid modifier_group_id FK
        smallint min_select_override
        smallint max_select_override
    }
    COMBO_ITEMS {
        uuid id PK
        uuid tenant_id FK
        uuid combo_product_id FK
        uuid component_product_id FK
        uuid component_variant_id FK
        numeric quantity "NUMERIC(14,4)"
        bigint upcharge_minor
    }
    PRICE_LISTS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        varchar name_ar
        enum channel "dine_in | direct_web | talabat | elmenus"
        boolean tax_inclusive
        boolean is_active
    }
    PRICE_LIST_ITEMS {
        uuid id PK
        uuid tenant_id FK
        uuid price_list_id FK
        uuid product_id FK
        uuid variant_id FK
        uuid modifier_id FK
        bigint price_minor
    }
    BRANCH_PRODUCT_SETTINGS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        uuid product_id FK
        uuid station_override_id FK
        boolean is_available
    }
```

### 4.2 النقاط التصميمية الحرجة في النطاق الثاني

- **محرك قوائم الأسعار متعددة القنوات (`price_lists` & `price_list_items`)**:
  - تبيع المطاعم المصرية نفس الصنف بسعر مختلف على `Talabat` و`Elmenus` لتعويض عمولة المنصات (20%–30%)، بينما تقدم سعراً تنافسياً على موقعها المباشر (`direct_web`) وسعراً غير شامل للخدمة في الصالة (`dine_in`).
  - يفرض جدول `price_list_items` القيد `CHECK (num_nonnulls(product_id, variant_id, modifier_id) = 1)` مع فهارس فريدة جزئية (`Partial Unique Indexes`) لضمان ربط كل سطر تسعير إما بمنتج أساسي أو حجم محدد أو إضافة بعينها دون أي التباس.
- **الطباعة الحرارية الصامتة وتوجيه محطات المطبخ (`kitchen_stations`)**:
  - يخزن الجدول نوع الاتصال بالطابعة الحرارية (`webusb`، `webserial`، أو `lan_bridge` عبر المنفذ `TCP 9100`) وعرض الورق (`58mm` أو `80mm`) بالإضافة إلى عتبات زمن التحضير (`sla_warning_seconds` و`sla_critical_seconds`) لتلوين بطاقات شاشة المطبخ `KDS` تلقائياً.

---

## 5. النطاق الثالث (Domain 3): المخزون، تحويل الوحدات، الوصفات (`BOM`)، التحضيرات المسبقة والمشتريات

### 5.1 مخطط العلاقات للنطاق الثالث (`Domain 3 ERD`)

```mermaid
erDiagram
    MEASUREMENT_UNITS ||--o{ UNIT_CONVERSIONS : "converts_from"
    MEASUREMENT_UNITS ||--o{ UNIT_CONVERSIONS : "converts_to"
    MEASUREMENT_UNITS ||--o{ INVENTORY_ITEMS : "purchase_stock_recipe_units"
    INVENTORY_ITEMS ||--o{ BRANCH_STOCK : "stored_in_branch"
    PRODUCTS |o--o{ RECIPES : "menu_bom"
    PRODUCT_VARIANTS |o--o{ RECIPES : "variant_bom"
    INVENTORY_ITEMS |o--o{ RECIPES : "sub_recipe_output"
    RECIPES ||--|{ RECIPE_INGREDIENTS : "consumes"
    INVENTORY_ITEMS ||--o{ RECIPE_INGREDIENTS : "raw_or_prep_input"
    MODIFIERS ||--o{ MODIFIER_INVENTORY_RULES : "adjusts_consumption"
    INVENTORY_ITEMS ||--o{ MODIFIER_INVENTORY_RULES : "target_stock_item"
    RECIPES ||--o{ PREP_BATCHES : "produced_via"
    INVENTORY_ITEMS ||--o{ PREP_BATCHES : "adds_prep_stock"
    SUPPLIERS ||--o{ PURCHASE_ORDERS : "supplies"
    PURCHASE_ORDERS ||--|{ PURCHASE_ORDER_ITEMS : "lines"
    INVENTORY_ITEMS ||--o{ PURCHASE_ORDER_ITEMS : "purchased_item"
    STOCK_TRANSFERS ||--|{ STOCK_TRANSFER_ITEMS : "moves_between_branches"
    STOCK_COUNTS ||--|{ STOCK_COUNT_ITEMS : "audits_variance"
    INVENTORY_ITEMS ||--o{ WASTE_LOGS : "logged_waste"
    INVENTORY_ITEMS ||--o{ STOCK_MOVEMENTS : "immutable_ledger"

    MEASUREMENT_UNITS {
        uuid id PK
        uuid tenant_id FK "Nullable for global units"
        varchar code "kg | g | L | ml | carton"
        enum dimension
    }
    UNIT_CONVERSIONS {
        uuid id PK
        uuid tenant_id FK "Nullable for global rules"
        uuid from_unit_id FK
        uuid to_unit_id FK
        numeric factor "NUMERIC(14,6)"
    }
    INVENTORY_ITEMS {
        uuid id PK
        uuid tenant_id FK
        varchar name_ar
        boolean is_prep_item "TRUE for Sub-Recipes"
        uuid purchase_unit_id FK
        uuid stock_unit_id FK
        uuid recipe_unit_id FK
        numeric purchase_to_stock_factor "NUMERIC(14,6)"
        numeric stock_to_recipe_factor "NUMERIC(14,6)"
        bigint current_avg_cost_minor
        numeric reorder_level "NUMERIC(14,4)"
    }
    BRANCH_STOCK {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        uuid inventory_item_id FK
        numeric qty_on_hand "NUMERIC(14,4)"
        numeric reserved_qty "NUMERIC(14,4)"
    }
    RECIPES {
        uuid id PK
        uuid tenant_id FK
        enum recipe_type "menu_item | sub_recipe_prep"
        uuid product_id FK
        uuid variant_id FK
        uuid output_inventory_item_id FK
        numeric yield_qty "NUMERIC(14,4)"
        bigint theoretical_cost_minor
    }
    RECIPE_INGREDIENTS {
        uuid id PK
        uuid tenant_id FK
        uuid recipe_id FK
        uuid inventory_item_id FK "Raw OR Sub-Recipe!"
        numeric quantity "NUMERIC(14,6)"
        numeric waste_pct "Prep trim loss %"
    }
    MODIFIER_INVENTORY_RULES {
        uuid id PK
        uuid tenant_id FK
        uuid modifier_id FK
        uuid product_id FK
        uuid inventory_item_id FK
        enum action_type "add | remove | multiply"
        numeric qty_delta "NUMERIC(14,6)"
        numeric multiplier_factor "NUMERIC(14,6)"
    }
    PREP_BATCHES {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        uuid recipe_id FK
        uuid output_inventory_item_id FK
        numeric actual_yield_qty
        bigint total_batch_cost_minor
    }
    SUPPLIERS {
        uuid id PK
        uuid tenant_id FK
        varchar name_ar
        bigint current_balance_minor
    }
    PURCHASE_ORDERS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        uuid supplier_id FK
        varchar po_number
        enum status
        bigint total_minor
    }
    PURCHASE_ORDER_ITEMS {
        uuid id PK
        uuid tenant_id FK
        uuid purchase_order_id FK
        uuid inventory_item_id FK
        numeric ordered_qty
        numeric received_qty
        bigint unit_cost_minor
    }
    STOCK_TRANSFERS {
        uuid id PK
        uuid tenant_id FK
        uuid from_branch_id FK
        uuid to_branch_id FK
        enum status
    }
    STOCK_TRANSFER_ITEMS {
        uuid id PK
        uuid tenant_id FK
        uuid stock_transfer_id FK
        uuid inventory_item_id FK
        numeric sent_qty
        numeric received_qty
    }
    WASTE_LOGS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        uuid inventory_item_id FK
        numeric quantity
        enum reason
        bigint cost_loss_minor
    }
    STOCK_COUNTS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        enum status
        bigint total_variance_cost_minor
    }
    STOCK_COUNT_ITEMS {
        uuid id PK
        uuid tenant_id FK
        uuid stock_count_id FK
        uuid inventory_item_id FK
        numeric theoretical_qty
        numeric actual_qty
        numeric variance_qty "Generated column"
    }
    STOCK_MOVEMENTS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        uuid inventory_item_id FK
        enum movement_type
        numeric qty_change "NUMERIC(14,6)"
        numeric balance_after "NUMERIC(14,4)"
        bigint total_cost_minor
        varchar reference_type
        uuid reference_id
    }
```

### 5.2 كيف يعمل محرك الوحدات والوصفات المتداخلة (`Sub-Recipes`) وقواعد الإضافات؟

1. **سلسلة تحويل الوحدات الثلاثية (`Purchase -> Stock -> Recipe`)**:
   - مثال عملي: يشتري المطعم **"زيت قلي"** بالـ **صفيحة 18 لتر** (`purchase_unit_id`)، ويخزنه ويجرده بالـ **لتر** (`stock_unit_id`، حيث `purchase_to_stock_factor = 18.000000`)، ويستهلكه في الوصفات بالـ **ملليلتر** (`recipe_unit_id`، حيث `stock_to_recipe_factor = 1000.000000`).
   - عند استلام فاتورة مورد بسعر `180,000 قرش` (1,800 ج.م) للصفيحة، يُحدَّث متوسط التكلفة المرجح (`current_avg_cost_minor`) ليصبح `10,000 قرش` لكل لتر مخزني، وفي حال قفز سعر التوريد بأكثر من `cost_spike_alert_pct` يصدر تنبيه فوري بتآكل هامش الربح (`Margin Erosion Alert`).
2. **التحضيرات المسبقة (`Sub-Recipes / Prep Batches`)**:
   - الصنف المخزني الذي يحمل `is_prep_item = TRUE` (مثل **"صوص الرانش الخاص"** أو **"عجينة بيتزا مخمرة"**) يمتلك وصفة في جدول `recipes` من نوع `recipe_type = 'sub_recipe_prep'` تشير إليه عبر `output_inventory_item_id` (بقيد `chk_recipe_target_exclusivity`).
   - صباحاً، يسجل الشيف تشغيلة تحضير في `prep_batches` لإنتاج `10 لتر` من الصوص؛ فتُقيد في `stock_movements` حركات خصم (`prep_consumption_out`) للخامات الأولية (مايونيز، ثوم، أعشاب) وحركة إضافة (`prep_production_in`) لرصيد الصوص الجاهز، وعند بيع ساندويتش يُخصم `30 مل` مباشرة من رصيد الصوص الجاهز.
3. **قواعد مخزون الإضافات (`modifier_inventory_rules`)**:
   - اختيار العميل **"إضافة شيدر"** (`action_type = 'add'`) يضيف `25g` جبن شيدر للاستهلاك والتكلفة؛ واختيار **"بدون بصل"** (`action_type = 'remove'`) يلغي خصم البصل من الوصفة الأساسية؛ واختيار **"دبل لحم"** (`action_type = 'multiply'`) يضاعف كمية شريحة البرجر بمعامل `2.000000`.

---

## 6. النطاق الرابع (Domain 4): الصالة، جلسات `QR` المحمية، العملاء، الكوبونات الذكية، الطلبات وشلال الضرائب

### 6.1 مخطط العلاقات للنطاق الرابع (`Domain 4 ERD`)

```mermaid
erDiagram
    DINING_ZONES ||--|{ DINING_TABLES : "organizes"
    DINING_TABLES |o--o{ DINING_TABLES : "merged_into"
    DINING_TABLES ||--o{ TABLE_SESSIONS : "opens_qr_session"
    TABLE_SESSIONS ||--o{ TABLE_SERVICE_REQUESTS : "triggers_waiter_call"
    CUSTOMERS ||--o{ CUSTOMER_ADDRESSES : "saves_addresses"
    DELIVERY_ZONES |o--o{ CUSTOMER_ADDRESSES : "prices_zone"
    CUSTOMERS |o--o{ COUPONS : "personalized_for"
    CUSTOMERS |o--o{ ORDERS : "places"
    TABLE_SESSIONS |o--o{ ORDERS : "groups_table_orders"
    COUPONS |o--o{ ORDERS : "discounts_and_converts"
    ORDERS ||--|{ ORDER_ITEMS : "snapshots_lines"
    ORDERS ||--o{ ORDER_SPLITS : "splits_bill"
    ORDERS ||--o| DELIVERIES : "dispatches"
    CUSTOMERS ||--o{ LOYALTY_TRANSACTIONS : "earns_redeems"
    ORDERS ||--o| CUSTOMER_REVIEWS : "rated_by_guest"

    DINING_ZONES {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        varchar name_ar
        boolean is_smoking
    }
    DINING_TABLES {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        uuid zone_id FK
        varchar table_number
        varchar qr_static_code UK
        enum status
        uuid merged_into_table_id FK
    }
    TABLE_SESSIONS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        uuid table_id FK
        varchar session_pin "Rotating 4-6 digit PIN"
        varchar dynamic_token UK
        enum status "pending_approval | active | closed"
        boolean requires_staff_approval
        boolean geofence_verified
        jsonb shared_participants
    }
    TABLE_SERVICE_REQUESTS {
        uuid id PK
        uuid tenant_id FK
        uuid table_id FK
        uuid table_session_id FK
        enum request_type "call_waiter | ask_bill"
        enum status
    }
    DELIVERY_ZONES {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        varchar name_ar
        jsonb polygon_geojson
        bigint delivery_fee_minor
        bigint min_order_minor
    }
    CUSTOMERS {
        uuid id PK
        uuid tenant_id FK
        varchar phone "Unique per tenant"
        varchar full_name
        int loyalty_points_balance
        enum loyalty_tier "bronze | silver | gold | vip"
        bigint total_spent_minor
    }
    CUSTOMER_ADDRESSES {
        uuid id PK
        uuid tenant_id FK
        uuid customer_id FK
        uuid delivery_zone_id FK
        varchar label
        varchar street
        boolean is_default
    }
    COUPONS {
        uuid id PK
        uuid tenant_id FK
        varchar code
        enum discount_type
        boolean is_aggregator_converter "QR conversion hook"
        enum source_aggregator "talabat | elmenus"
        numeric aggregator_commission_pct_saved
    }
    ORDERS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        varchar order_number
        bigint local_offline_seq "Offline PWA seq"
        varchar client_idempotency_key "Dedup key"
        enum channel
        enum order_type "dine_in | takeaway | delivery"
        enum status
        bigint subtotal_minor
        bigint discount_minor
        bigint service_charge_minor
        bigint vat_minor
        boolean tax_inclusive_snapshot
        bigint delivery_fee_minor
        bigint total_minor
        bigint estimated_commission_saved_minor
        varchar ereceipt_uuid "ETA E-Receipt UUID"
        enum ereceipt_status
    }
    ORDER_ITEMS {
        uuid id PK
        uuid tenant_id FK
        uuid order_id FK
        uuid product_id FK
        uuid station_id FK
        varchar item_name_ar_snapshot
        varchar item_name_en_snapshot
        numeric quantity
        bigint unit_price_minor
        bigint unit_cost_snapshot_minor "Frozen BOM cost"
        jsonb modifiers_snapshot
        enum kitchen_status
    }
    ORDER_SPLITS {
        uuid id PK
        uuid tenant_id FK
        uuid order_id FK
        enum split_mode "equal | by_item | custom_amount"
        jsonb allocated_items
        bigint amount_due_minor
        bigint amount_paid_minor
        enum status
    }
    DELIVERIES {
        uuid id PK
        uuid tenant_id FK
        uuid order_id FK
        enum dispatch_provider "in_house | bosta | mylerz"
        uuid driver_user_id FK
        jsonb customer_address_snapshot
        boolean is_cod
        bigint cod_expected_minor
        enum cod_status
    }
    LOYALTY_TRANSACTIONS {
        uuid id PK
        uuid tenant_id FK
        uuid customer_id FK
        uuid order_id FK
        int points_delta
        int balance_after
    }
    CUSTOMER_REVIEWS {
        uuid id PK
        uuid tenant_id FK
        uuid order_id FK
        smallint overall_rating
        varchar ai_sentiment_label
    }
```

### 6.2 المعادلة المحاسبية لشلال الضرائب والخدمة المصري (`Egyptian Tax & Service Waterfall`)

تُحسب كافة القيم المالية للطلب في جدول `orders` بالأعداد الصحيحة للقروش (`BIGINT`) مع التقريب المحاسبي القياسي (`ROUND HALF UP`) وفق حالتين:

1. **التسعير غير الشامل للضريبة (`tax_inclusive_snapshot = FALSE`)**:
   - `net_subtotal_minor = GREATEST(subtotal_minor - discount_minor, 0)`
   - في طلبات الصالة (`order_type = 'dine_in'`): `service_charge_minor = ROUND(net_subtotal_minor * service_charge_rate_pct_snapshot / 100.0)` (مثلاً `12%`)، وفي التيك أواي والدليفري `service_charge_minor = 0`.
   - وعاء ضريبة القيمة المضافة المصرية (`14% VAT`):
     - إذا كان `vat_applies_to_service_charge = TRUE` (القاعدة القياسية لمصلحة الضرائب المصرية): `vat_base_minor = net_subtotal_minor + service_charge_minor`.
     - `vat_minor = ROUND(vat_base_minor * vat_rate_pct_snapshot / 100.0)`.
   - `total_minor = net_subtotal_minor + service_charge_minor + vat_minor + delivery_fee_minor + packaging_fee_minor + tip_minor`.

2. **التسعير الشامل للضريبة (`tax_inclusive_snapshot = TRUE`)**:
   - في التيك أواي والدليفري (شامل 14% ضريبة قيمة مضافة دون خدمة صالة): يُستخرج أصل الضريبة من الصافي الشامل عبر `vat_minor = net_subtotal_minor - ROUND(net_subtotal_minor / (1 + vat_rate_pct_snapshot / 100.0))` بحيث يبقى المبلغ المطلوب من العميل مطابقاً تماماً لأسعار المنيو المعلنة دون قروش زائدة، مع فصل قيمة الضريبة بدقة في حقول الإيصال الإلكتروني (`ereceipt_uuid`, `ereceipt_status`).

### 6.3 حماية جلسات طاولات `QR` (`Anti-Spam`) ومحرك التحويل المباشر ومزامنة الأوفلاين

- **حماية `QR` من الطلبات الوهمية (`table_sessions`)**: مسح رمز `qr_static_code` المطبوع على الطاولة لا يسمح بإرسال طلب للمطبخ مباشرة إذا كانت الطاولة غير نشطة؛ بل ينشئ جلسة `table_sessions` تتطلب تحقق النطاق الجغرافي (`geofence_verified`) و/أو إدخال رمز الجلسة المتغير (`session_pin`) أو موافقة الكاشير/الويتر لأول طلب (`requires_staff_approval = TRUE`)، وتُغلق الجلسة تلقائياً (`closed_at`) فور سداد كامل الفاتورة أو تقسيماتها (`order_splits`).
- **محرك التحويل من منصات التوصيل (`Aggregator-to-Direct ROI`)**: عند طباعة كوبون يحمل `is_aggregator_converter = TRUE` و`source_aggregator = 'talabat'` على فاتورة العميل، ثم استخدامه لاحقاً على موقع المطعم المباشر، يحسب النظام العمولة الموفرة (`estimated_commission_saved_minor`، مثلاً 25% من قيمة الطلب) ويخزنها مباشرة على الطلب لعرض عداد العائد الاستثماري لحظياً لصاحب المطعم.
- **مزامنة الكاشير أوفلاين (`Offline-First PWA`)**: يخزن الكاشير الطلبات في `IndexedDB` محلياً مع `pos_terminal_id`، `local_offline_seq`، ومفتاح عدم تكرار فريد `client_idempotency_key` محمي بالقيد `UNIQUE (tenant_id, client_idempotency_key)` لمنع ازدواج الطلبات عند تذبذب الإنترنت وإعادة المحاولة.

---

## 7. النطاق الخامس (Domain 5): المدفوعات المصرية، منع تكرار `InstaPay OCR`، التسويات، الإشعارات والذكاء الاصطناعي

### 7.1 مخطط العلاقات للنطاق الخامس (`Domain 5 ERD`)

```mermaid
erDiagram
    PAYMENT_PROVIDERS ||--o{ TENANT_PAYMENT_SETTINGS : "configured_per_tenant"
    ORDERS ||--o{ PAYMENTS : "paid_via"
    ORDER_SPLITS |o--o{ PAYMENTS : "settles_split_share"
    PAYMENT_PROVIDERS |o--o{ PAYMENTS : "processed_by"
    PAYMENTS ||--o| INSTAPAY_VERIFICATIONS : "verified_by_ocr"
    PAYMENTS |o--o{ PAYMENT_EVENTS : "webhook_callbacks"
    PAYMENTS ||--o{ REFUNDS : "refunded_via"
    CASH_DRAWER_SESSIONS |o--o{ CASH_SETTLEMENTS : "reconciles_drawer"
    USERS |o--o{ CASH_SETTLEMENTS : "driver_handover"
    CASH_SETTLEMENTS ||--o{ CASH_SETTLEMENT_ORDERS : "settles_cod_orders"
    DELIVERIES |o--o| CASH_SETTLEMENT_ORDERS : "reconciled_once"
    ORDERS |o--o{ NOTIFICATION_LOGS : "sends_updates"
    TENANTS ||--o{ AI_JOBS : "consumes_ai_quota"

    PAYMENT_PROVIDERS {
        uuid id PK
        varchar code UK "paymob | fawrypay | kashier | instapay"
        jsonb supported_methods
        boolean supports_webhooks
    }
    TENANT_PAYMENT_SETTINGS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        uuid provider_id FK
        enum settlement_model "model_a_byo | model_c_submerchant"
        enum mode "test | live"
        bytea credentials_encrypted "AES-256-GCM encrypted"
        varchar instapay_ipa_address
    }
    PAYMENTS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        uuid order_id FK
        uuid order_split_id FK
        uuid provider_id FK
        enum method "cash | card_3ds | meeza_card | mobile_wallet | fawry_ref_code | instapay"
        bigint amount_minor
        enum status
        varchar provider_ref
        varchar idempotency_key UK
        enum reconciliation_status
        timestamptz expires_at "Fawry ref expiry"
    }
    INSTAPAY_VERIFICATIONS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        uuid payment_id FK
        varchar reference_number UK "GLOBAL UNIQUE anti-fraud!"
        bigint expected_amount_minor
        bigint ocr_extracted_amount_minor
        text receipt_image_url
        char receipt_image_sha256 "Image hash dedup"
        enum status
        uuid verified_by FK
        timestamptz verified_at
    }
    PAYMENT_EVENTS {
        uuid id PK
        uuid tenant_id FK
        uuid payment_id FK
        uuid provider_id FK
        varchar event_idempotency_key UK
        boolean signature_valid "HMAC verified"
        jsonb payload
        enum processing_status
    }
    REFUNDS {
        uuid id PK
        uuid tenant_id FK
        uuid payment_id FK
        uuid order_id FK
        bigint amount_minor
        varchar idempotency_key UK
        enum status
    }
    CASH_SETTLEMENTS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        enum settlement_type "driver_cod | cashier_drawer | safe_bank_deposit"
        uuid driver_user_id FK
        bigint expected_amount_minor
        bigint actual_amount_minor
        bigint variance_minor "Generated column"
    }
    CASH_SETTLEMENT_ORDERS {
        uuid id PK
        uuid tenant_id FK
        uuid settlement_id FK
        uuid order_id FK
        uuid delivery_id FK "Unique per delivery"
        bigint amount_minor
    }
    NOTIFICATION_LOGS {
        uuid id PK
        uuid tenant_id FK
        uuid order_id FK
        enum channel "whatsapp | sms | pwa_push | email"
        varchar template_code
        bigint cost_minor
        enum status
    }
    AI_JOBS {
        uuid id PK
        uuid tenant_id FK
        uuid branch_id FK
        enum job_type "menu_ocr_onboarding | supplier_invoice_ocr | whatsapp_voice_cart | bi_assistant_query"
        enum status
        jsonb structured_output
        int prompt_tokens
        int completion_tokens
        int total_tokens "Generated column"
        bigint estimated_cost_minor
        boolean pii_masked
    }
```

### 7.2 تحصين مدفوعات مصر ومنع الاحتيال في `InstaPay OCR`

- **تشفير مفاتيح التاجر (`Model A -> Model C Readiness`)**: يخزن `tenant_payment_settings` بيانات اعتماد التاجر لدى بوابات (`Paymob`, `FawryPay`, `Kashier`, `PayTabs`, `Geidea`) مشفرة بمفتاح مغلف `AES-256-GCM` في عمود `credentials_encrypted BYTEA` مع رقم إصدار المفتاح (`encryption_key_version`) لدعم تدوير المفاتيح، إضافة إلى عمود `platform_submerchant_id` للترقية السلسة لاحقاً إلى نموذج التحصيل والتقسيم المركزي (`Model C`).
- **خط الدفاع الثلاثي لإيصالات إنستاباي (`instapay_verifications`)**:
  1. **قيد الفرادة الشامل (`UNIQUE (reference_number)` + `uq_instapay_ref_normalized`)**: يضمن على مستوى محرك PostgreSQL استحالة إعادة استخدام نفس الرقم المرجعي للتحويل في أي طلب آخر أو فرع آخر حتى لو التقط العميل لقطة شاشة مقصوصة أو غيّر حالة الأحرف أو المسافات (`UPPER(BTRIM(reference_number))`).
  2. **بصمة الملف (`receipt_image_sha256`)**: تكشف فوراً محاولة رفع نفس ملف الصورة قبل حتى استدعاء نموذج الـ `OCR`.
  3. **مطابقة القيمة والمستلم (`ocr_extracted_amount_minor` مقابل `expected_amount_minor` وعنوان `receiver_ipa_extracted`)**: لا تتحول الحالة إلى `auto_matched` إلا بتطابق القيمة وعنوان الـ `IPA` الخاص بالمطعم ومستوى ثقة مرتفع (`ocr_confidence`)، وإلا تُحول إلى `pending_review` لاعتماد الكاشير البشري (`verified_by`).

---

## 8. دليل تشغيل العزل متعدد المستأجرين (`PostgreSQL RLS Operational Guide`)

> [!WARNING]
> يتجاوز مالك الجدول (`Table Owner`) ومستخدم `SUPERUSER` سياسات `RLS` افتراضياً في PostgreSQL ما لم يُفعل خيار `FORCE ROW LEVEL SECURITY` ويُستخدم حساب تطبيقي بصلاحيات `NOBYPASSRLS`. لذلك يفرض [schema.sql](./schema.sql) كلاً من `ENABLE ROW LEVEL SECURITY` و`FORCE ROW LEVEL SECURITY` على جميع الجداول الـ 62 المملوكة للمستأجرين أو الهجينة.

### 8.1 دورة حياة الاتصال في `FastAPI + SQLAlchemy 2.0 + PgBouncer`

1. **حسابات قاعدة البيانات المفصولة**:
   - `restoflow_migrator`: يُستخدم حصرياً أثناء تشغيل ترحيلات `Alembic` ونشر `schema.sql`.
   - `restoflow_app` (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`): الحساب الوحيد الذي يتصل به خادم `FastAPI` وعمال الخلفية (`ARQ / Celery`).
   - `restoflow_ai_readonly` (`NOBYPASSRLS` + صلاحية `SELECT` فقط على جداول التقارير المسموحة دون جداول المفاتيح المشفرة أو كلمات المرور): يُستخدم حصرياً لتنفيذ دوال مساعد الذكاء الاصطناعي التحليلي (`Read-only Function-Calling BI Assistant`).
2. **حقن سياق المستأجر مع `Transaction Pooling` (`SET LOCAL`)**:
   - باستخدام `SET LOCAL` بدلاً من `SET` العادي، يُمسح سياق المستأجر تلقائياً فور انتهاء الـ `Transaction` (`COMMIT` أو `ROLLBACK`)، مما يمنع تسرب السياق بين الطلبات عند إعادة استخدام الاتصالات عبر `PgBouncer`:

```sql
BEGIN;
-- يُحقن تلقائياً عبر SQLAlchemy session event بعد التحقق من JWT أو نطاق المتجر (Subdomain/Custom Domain)
SET LOCAL app.current_tenant_id = '9f8c2b10-4d3a-4e71-9a21-0b8e5c12a901';

-- جميع الاستعلامات التالية (SELECT / INSERT / UPDATE / DELETE) مقيدة قسرياً بهذا المستأجر
SELECT id, order_number, total_minor
FROM orders
WHERE branch_id = '3a11d900-7c12-4b5e-8122-91f0a8711c44';

COMMIT; -- يعود متغير app.current_tenant_id فارغاً تلقائياً عند إرجاع الاتصال للمجمع
```

3. **معالجة الجداول المرجعية الهجينة (`measurement_units`, `unit_conversions`)**:
   - تسمح سياسة القراءة (`FOR SELECT`) برؤية الوحدات القياسية العامة (`tenant_id IS NULL` مثل `kg`, `g`, `L`, `ml`) إلى جانب الوحدات المخصصة للمستأجر الحالي، بينما تقصر سياسة الكتابة (`WITH CHECK`) الإضافة والتعديل على سجلات المستأجر نفسه فقط.

---

## 9. استراتيجية الفهرسة، الأقفال ومنع التضارب تحت الضغط العالي (Indexing & Locking Strategy)

### 9.1 هندسة الفهارس الموجهة لأنماط الاستعلام الحرجة

| سيناريو التشغيل عالي التردد | الفهرس المطبق في `schema.sql` | الأثر الهندسي في وقت الاستجابة |
| :--- | :--- | :--- |
| **البحث اللحظي برقم الهاتف في الكول سنتر (`Call Center Lookup`)** | `uq_customers_tenant_phone (tenant_id, phone)` + `idx_customers_phone_prefix (tenant_id, phone varchar_pattern_ops)` + `idx_customers_name_trgm USING gin` | استرجاع ملف المتصل وعناوينه المحفوظة في أقل من `10ms` حتى مع ملايين العملاء، ودعم الإكمال التلقائي لبداية الرقم (`010...`). |
| **زر "تكرار آخر طلب" بضغطة واحدة (`Repeat Last Order`)** | `idx_orders_customer_repeat_last (tenant_id, customer_id, placed_at DESC) WHERE customer_id IS NOT NULL AND status = 'completed'` | فهرس جزئي مضغوط يجلب آخر طلب مكتمل للعميل فوراً دون مسح الطلبات الملغاة أو المسودات. |
| **شاشة المطبخ اللحظية (`Real-time KDS Queue`)** | `idx_order_items_kds_queue (tenant_id, branch_id, station_id, kitchen_status, sent_to_kitchen_at) WHERE kitchen_status IN ('queued', 'preparing', 'ready')` | يبقي حجم الفهرس صغيراً وثابتاً مهما تضخم جدول `order_items` تاريخياً عبر ملايين الأصناف المخدومة (`served`). |
| **تطبيق الطيار المصغر وتسوية النقدية (`Driver Mini-PWA & COD`)** | `idx_deliveries_driver_pwa` + `idx_deliveries_cod_unsettled WHERE is_cod = TRUE AND cod_status = 'collected_with_driver'` | استعلام لحظي للطلبات المسندة للطيار والعهدة النقدية غير المسواة في نهاية الوردية. |
| **البحث العربي والإنجليزي المرن في المنيو** | `idx_products_name_ar_trgm` و`idx_products_name_en_trgm` باستخدام `pg_trgm GIN` | بحث فوري متسامح مع الأخطاء الإملائية في شاشة الكاشير السريع ووكيل الطلب عبر واتساب. |

### 9.2 استراتيجية الأقفال ومنع الـ `Deadlocks` وتكرار العمليات (`Concurrency & Idempotency`)

1. **خصم المخزون الذري الخالي من الـ `Deadlocks` أثناء ذروة الغداء/العشاء**:
   - قد يتشارك طلبان متزامنان في نفس المكونات الخام (مثل خبز البرجر والبطاطس والصوص). عند ترجمة الطلب إلى مكونات نهائية، يقوم محرك المخزون بجمع الكميات المطلوبة لكل `inventory_item_id` ثم قفل صفوف `branch_stock` **مرتبة تصاعدياً حسب `inventory_item_id`**:
     ```sql
     SELECT id, inventory_item_id, qty_on_hand
     FROM branch_stock
     WHERE tenant_id = app_current_tenant_id()
       AND branch_id = :branch_id
       AND inventory_item_id = ANY(:sorted_item_ids)
     ORDER BY inventory_item_id ASC
     FOR UPDATE;
     ```
   - يضمن الترتيب الموحد (`Deterministic Lock Ordering`) استحالة حدوث قفل متبادل (`Deadlock`) بين معاملتين متزامنتين، ويُحدَّث `branch_stock` مع إدراج سطور `stock_movements` المقابلة داخل نفس الـ `Transaction`.
2. **منع ازدواج مزامنة الكاشير أوفلاين (`Idempotent Offline Outbox Sync`)**:
   - يعتمد إدراج الطلبات القادمة من طابور المزامنة المحلي للكاشير على `INSERT INTO orders ... ON CONFLICT (tenant_id, client_idempotency_key) DO NOTHING RETURNING id`؛ فإذا انقطع الاتصال بعد وصول الطلب للخادم وقبل استلام الكاشير لتأكيد الاستلام، تعيد الواجهة إرسال نفس المفتاح بأمان تام دون إنشاء طلب مكرر أو خصم المخزون مرتين.
3. **معالجة `Webhooks` بوابات الدفع بالتوازي الآمن**:
   - يُسجل الحدث الوارد أولاً في `payment_events` عبر `event_idempotency_key UNIQUE` بعد التحقق من توقيع `HMAC`، ثم يُقفل سجل الدفعة عبر `SELECT ... FROM payments WHERE id = :payment_id FOR UPDATE SKIP LOCKED` (أو `FOR UPDATE` المتسلسل) لضمان عدم تعارض استعلام التسوية الدورية (`Reconciliation Cron`) مع إشعار الدفع الفوري القادم من البوابة.
