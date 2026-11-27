# RestoFlow — نظام التشغيل السحابي المتكامل لإدارة المطاعم والطلب المباشر (مصر والشرق الأوسط)

**RestoFlow** هو منصة SaaS متعددة المستأجرين (**Multi-Tenant Restaurant Management & Direct Ordering OS**) مصممة خصيصاً لواقع المطاعم والكافيهات وسلاسل الـ F&B في **مصر ومنطقة الشرق الأوسط وشمال أفريقيا (MENA)**. يجمع النظام بين سرعة الكاشير السحابي الداعم للعمل دون إنترنت (**Offline-First POS**)، ومحرّك الطلب المباشر بدون عمولات، والطباعة الحرارية الصامتة (`ESC/POS`)، والرقابة الصارمة على المخزون والوصفات (**BOM & Sub-Recipes**)، والمدفوعات المصرية المحلية، وأدوات الذكاء الاصطناعي العملية في منصة واحدة مترابطة.

---

## 🎯 لماذا RestoFlow؟ (القيمة المضافة للسوق المصري)

تعاني المطاعم المصرية من استنزاف الهوامش الربحية وتشتت الأنظمة اليومية؛ ويعالج **RestoFlow** هذه الفجوات جذرياً:

| التحدي التشغيلي في السوق المصري | الحل الهندسي والتجاري في RestoFlow |
| :--- | :--- |
| **عمولات تطبيقات التوصيل (20% – 30%)** | متجر طلب مباشر بهوية المطعم (`slug.restoflow.com`) + **محرّك تحويل عملاء التطبيقات (Aggregator-to-Direct QR)** الذي يطبع كوبون خصم مخصص تلقائياً على إيصالات الطلبات الخارجية مع عداد عائد استثمار حي (**ROI Counter**). |
| **فوضى التابلت وتعدد الأسعار** | **قوائم أسعار متعددة حسب القناة (Channel-Based Multi-Price Lists)** لضبط هامش ربح كل قناة (`Dine-in`, `Direct Web`, `Talabat`, `Elmenus`) من شاشة واحدة. |
| **بطء الطباعة ومشاكل المتصفح** | **طباعة حرارية صامتة فورية (`ESC/POS` 58mm / 80mm)** عبر `WebUSB/WebSerial` ووكيل الشبكة المحلي (**Local Print Bridge** عبر `TCP 9100`) لدعم العربية بدون نوافذ منبثقة. |
| **انقطاع الإنترنت المتكرر في الفروع** | تطبيق كاشير **Offline-First PWA** يعتمد على `IndexedDB` وطابور مزامنة (`Outbox Queue`) بأرقام تسلسلية محلية ومفاتيح عدم تكرار (`Idempotency Keys`). |
| **تسريب المخزون وتآكل الهوامش مع التضخم** | محرّك وحدات ثلاثي (`شراء -> تخزين -> وصفة`)، وصفات أولية وتجهيزات صباحية (**BOM & Sub-Recipes**)، وتجميد التكلفة اللحظية (`Order Item Snapshotting`)، وتنبيهات تآكل الهامش عند ارتفاع أسعار الموردين. |
| **فجوات التحصيل النقدي و InstaPay** | تسويات نقدية دقيقة للورديات والطيارين (**Z-Report & Driver Settlements**)، وتكامل بوابات الدفع المصرية مع **توثيق إيصالات InstaPay عبر الـ OCR ومنع تكرار الرقم المرجعي (`UNIQUE Reference`)**. |
| **بطء تأسيس المنيو وإدخال الفواتير** | **ذكاء اصطناعي عملي**: بناء المنيو من صورة أو ملف PDF خلال 60 ثانية، قراءة فواتير الموردين بالـ `OCR`، ووكيل طلبات **WhatsApp AI** يفهم العامية المصرية والرسائل الصوتية. |

---

## 📚 فهرس الوثائق الهندسية والمنتجية (Documentation Index)

تتكون الحزمة المرجعية الكاملة لمشروع **RestoFlow** من الوثائق الأربع التالية داخل مجلد `./docs`:

| # | الوثيقة / الملف | المسار | الوصف والمحتوى التفصيلي |
| :-: | :--- | :--- | :--- |
| **1** | **وثيقة المواصفات المنتجية والفنية الشاملة** | [`./docs/01-product-specification.md`](./docs/01-product-specification.md) | المرجع الشامل للمنتج والعمارة الهندسية: تعدد المستأجرين وعزل `RLS`، محرّك المنيو والضرائب المصرية (`12%` خدمة + `14%` قيمة مضافة)، الكاشير السريع والكول سنتر، QR الصالة المحمي من الطلبات الوهمية، الطباعة الصامتة، شاشة المطبخ `KDS`، تطبيق الطيارين، المخزون والوصفات الفرعية، الذكاء الاصطناعي، وبنية المدفوعات المصرية. |
| **2** | **خارطة طريق الـ MVP وخطة السبرنتات** | [`./docs/02-mvp-and-sprints.md`](./docs/02-mvp-and-sprints.md) | الترتيب الاستراتيجي لإطلاق المنتج في السوق المصري عبر **5 مراحل (MVP 1 إلى MVP 5)**، مع تفصيل دقيق لسبرنتات الإطلاق الأول (Sprint 1–4)، معايير القبول (`Definition of Done`)، مصفوفة الباقات (`Basic / Pro / Enterprise`)، وسجل المخاطر. |
| **3** | **معمارية قاعدة البيانات ومخططات الـ ERD** | [`./docs/03-database-erd-and-schema.md`](./docs/03-database-erd-and-schema.md) | التوثيق المعماري لقاعدة بيانات **PostgreSQL 16**: قواعد تمثيل المبالغ بالقروش (`BIGINT _minor`)، سياسات عزل البيانات (`Row-Level Security`)، مخططات `erDiagram` مقسمة حسب النطاقات الخمسة، واستراتيجيات الفهرسة والأقفال (`Locking`). |
| **4** | **المخطط التنفيذي لقاعدة البيانات (SQL DDL)** | [`./docs/schema.sql`](./docs/schema.sql) | ملف `SQL DDL` كامل وقابل للتنفيذ المباشر على **PostgreSQL 16**، يشمل الإضافات، الأنواع (`ENUMs`)، الجداول مرتبة حسب الاعتماديات المرجعية (`Foreign Keys`)، قيود عدم التكرار (`UNIQUE`)، الفهارس، وسياسات `RLS`. |

---

## 🏗️ نظرة عامة على البنية المعمارية (System Architecture)

```mermaid
flowchart TD
    subgraph Clients["واجهات الاستخدام (RTL Apps & PWAs)"]
        POS["شاشة الكاشير والكول سنتر (Offline-First POS PWA)"]
        Store["متجر الطلب المباشر ومنيو QR الذكي (Next.js SSR)"]
        KDS["شاشات المطبخ والتجميع (Real-Time KDS)"]
        Driver["تطبيق الطيارين المصغر (Driver Mini-PWA)"]
        Admin["لوحة تحكم الإدارة والسلاسل (Tenant Portal)"]
    end

    subgraph Hardware["الأجهزة الطرفية بالفرع"]
        USBPrint["طابعة الكاشير المباشرة (WebUSB / WebSerial)"]
        Bridge["وكيل الطباعة المحلي (Local Print Bridge)"]
        LANPrint["طابعات المطبخ الشبكية (ESC/POS TCP 9100)"]
    end

    subgraph CoreBackend["الخادم الرئيسي (Modular Monolith - Python 3.12 & FastAPI)"]
        API["واجهة البرمجة والتحقق (FastAPI + Pydantic v2)"]
        Adapters["محولات الدفع والتوصيل والضرائب (Adapter Layer)"]
        Workers["المهام الخلفية والمجدولة (ARQ / Celery Workers)"]
    end

    subgraph DataLayer["طبقة البيانات والتخزين المؤقت"]
        PG["قاعدة البيانات (PostgreSQL 16 + Strict RLS)"]
        Redis["البث اللحظي والطوابير (Redis 7 Pub/Sub & Cache)"]
        S3["تخزين الوسائط والفواتير (S3 / Cloudflare R2)"]
    end

    subgraph External["التكاملات الخارجية (Egypt Ecosystem)"]
        Pay["بوابات الدفع المصرية (Paymob / Fawry / Kashier / InstaPay OCR)"]
        WA["تراسل العملاء (WhatsApp Business API & SMS)"]
        AI["خدمات الذكاء الاصطناعي والـ OCR (Vision & Audio LLMs)"]
        ETA["منظومة الإيصال الإلكتروني (مصلحة الضرائب المصرية)"]
    end

    POS --> USBPrint
    POS --> Bridge
    Bridge --> LANPrint
    Clients --> API
    KDS <--> Redis
    API --> PG
    API --> Redis
    API --> S3
    API --> Adapters
    Workers --> PG
    Workers --> Adapters
    Adapters --> Pay
    Adapters --> WA
    Adapters --> AI
    Adapters --> ETA
```

---

## ⚡ طريقة التشغيل السريع والاختبار (Quickstart & Verification)

### 1. هيكل المستودع التنفيذي (Repository Structure)

```text
RestFlow-prpject/
├── backend/              # الخادم الخلفي (FastAPI + SQLAlchemy 2.0 Async + RLS + Egypt Tax + AI + Seed)
├── frontend/             # الواجهات الأمامية وتطبيقات الـ PWA (Next.js App Router + TypeScript + Logical RTL)
├── print-bridge/         # وكيل الطباعة الحرارية الصامتة المستقل (ESC/POS 80mm/58mm + Arabic BiDi + TCP 9100)
├── docs/                 # الوثائق الهندسية ومخطط قاعدة البيانات الكامل (PostgreSQL 16 schema.sql)
├── scripts/              # سكربتات التشغيل والاختبار الموحدة على Windows (start-all.ps1 & run-tests.ps1)
├── docker-compose.yml    # تشغيل المنظومة الكاملة (Postgres 16 + Redis 7 + Backend + Frontend + Print Bridge)
└── .env.example          # نموذج متغيرات البيئة القياسي للتطوير والإنتاج
```

---

### 2. الخيار الأول: التشغيل المتكامل عبر Docker Compose (Production-Like Stack)

يقوم ملف [`docker-compose.yml`](./docker-compose.yml) بتشغيل محرك **`PostgreSQL 16`** (مع تحميل مخطط [`./docs/schema.sql`](./docs/schema.sql) وسياسات `RLS` تلقائياً عند التهيئة)، و**`Redis 7`**، وخادم **`FastAPI`**، وواجهة **`Next.js`**، ووكيل **`Print Bridge`**:

```powershell
# 1. نسخ ملف متغيرات البيئة الافتراضي
Copy-Item .env.example .env

# 2. بناء وتشغيل جميع الخدمات مع فحوصات الجاهزية (Healthchecks)
docker compose up --build
```

> لإيقاف الحاويات مع الاحتفاظ بالبيانات: `docker compose down` (أو `docker compose down -v` لإعادة تهيئة قاعدة البيانات من الصفر).

---

### 3. الخيار الثاني: التشغيل المحلي السريع على Windows (بدون Docker)

صُمم الخادم الخلفي ليعمل محلياً بأقصى سلاسة بدون تعقيد إعدادات مسبقة (يستخدم تلقائياً قاعدة بيانات `SQLite Async` محلية مع تهيئة الجداول وبذر بيانات مطعم مصري متكامل **`مشويات ومطبخ المحروسة — demo-grill`** عند أول تشغيل):

#### أ) تشغيل المنظومة كاملة بأمر واحد عبر PowerShell:
```powershell
.\scripts\start-all.ps1
```
*(أو مرر الراية `-Docker` لتشغيل وضع الحاويات: `.\scripts\start-all.ps1 -Docker`).*

#### ب) أو تشغيل كل خدمة يدوياً في نافذة مستقلة:

1. **الخادم الخلفي (`Backend API — Port 8000`):**
   ```powershell
   cd backend
   python -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   .\.venv\Scripts\python.exe seed_demo.py
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
   ```

2. **وكيل الطباعة الحرارية الصامتة (`Silent Thermal Print Bridge — Port 9123`):**
   *(لا يتطلب أي مكتبات خارجية؛ يعمل بمكتبة Python القياسية ويدعم HTTP + WebSocket `/ws` ووضع المحاكاة `spool/`)*
   ```powershell
   $env:SIMULATE_PRINTER = "true"
   python .\print-bridge\bridge_server.py
   ```

3. **الواجهات الأمامية (`Next.js RTL Apps — Port 3000`):**
   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

---

### 4. روابط الواجهات والتجربة الفورية (Application Entry Points)

بعد التشغيل، افتح المتصفح على الروابط التالية لاستكشاف كافة تطبيقات المنصة:

| التطبيق / الشاشة | الرابط المحلي | الوصف السريع |
| :--- | :--- | :--- |
| **البوابة التنفيذية (Launchpad)** | `http://localhost:3000` | نقطة الانطلاق السريعة لجميع شاشات التشغيل والإدارة والمتجر |
| **الكاشير السريع والكول سنتر (POS)** | `http://localhost:3000/pos` | كاشير داعم للعمل دون إنترنت + بحث برقم الهاتف + شلال الضرائب `12% + 14%` + طباعة صامتة |
| **شاشة المطبخ اللحظية (KDS)** | `http://localhost:3000/kds` | توجيه المحطات + عدادات التحضير الملونة (`SLA`) + تنبيهات صوتية |
| **خريطة الصالة والطاولات** | `http://localhost:3000/tables` | إدارة مناطق الصالة + رمز `PIN` المتغير + اعتماد أول طلب `QR` + تقسيم الفاتورة |
| **تطبيق الطيارين المصغر (Driver PWA)** | `http://localhost:3000/driver` | مهام التوصيل الجارية + الاتصال والملاحة + تسوية العهدة النقدية آخر الوردية |
| **متجر الطلب المباشر للعملاء** | `http://localhost:3000/store/demo-grill` | الطلب المباشر بدون عمولة + البيع الإضافي الذكي + الدفع عبر الكاش والبطاقات وفوري و`InstaPay OCR` |
| **منيو الطاولة التشاركي المحمي** | `http://localhost:3000/qr/T-05` | تجربة ضيوف الطاولة مع التحقق بـ `Session PIN` ونداء الويتر وطلب الحساب |
| **لوحة تحكم الإدارة والسلاسل** | `http://localhost:3000/admin` | المنيو وقوائم الأسعار، المخزون والـ `BOM`، الموردون، المدفوعات، الولاء وعائد التحويل، وأدوات الـ `AI` |
| **توثيق الـ API التفاعلي (Swagger)** | `http://localhost:8000/docs` | استعراض وتجربة جميع مسارات `/api/v1/*` مباشرة |
| **حالة وكيل الطباعة وطابور المعاينة** | `http://127.0.0.1:9123/status` | فحص حالة طابعات الـ `LAN TCP 9100` واستعراض الفواتير المطبوعة عبر `/spool` |

---

### 5. التحقق من الطباعة الحرارية الصامتة (`ESC/POS` & Arabic BiDi Verification)

يمكنك اختبار إرسال إيصال حراري عربي (`80mm`) يتضمن نبضة فتح درج النقدية (`ESC p 0 25 250`) ورمز `QR` الأصيل (`GS ( k`) لتحويل عملاء التطبيقات مباشرة من الطرفية بدون طابعة فعلية:

```powershell
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:9123/print" -ContentType "application/json; charset=utf-8" -Body (@{
    jobType        = "customer_receipt"
    paperWidthMm   = 80
    orderNumber    = "ORD-1055"
    channel        = "talabat"
    openCashDrawer = $true
    lines          = @(
        @{ label = "وجبة مشويات مشكل المحروسة"; qty = 1; value = "450.00 ج.م" },
        @{ label = "ضريبة القيمة المضافة 14%"; value = "63.00 ج.م" }
    )
    totalFormatted = "513.00 ج.م"
} | ConvertTo-Json -Depth 5)
```

سيتم فوراً حفظ ملف معاينة نصي مقروء (`*.txt`) وحزمة البايتات الخام (`*.bin`) داخل مجلد [`./print-bridge/spool/`](./print-bridge/spool/)، كما يمكنك عرضها عبر `http://127.0.0.1:9123/spool`. وللربط الفعلي بطابعات المطبخ الشبكية (`Xprinter` / `Epson` / `Bixolon` على المنفذ `9100`)، اضبط `SIMULATE_PRINTER=false` وعناوين `STATION_PRINTERS_JSON` في ملف `.env`.

---

### 6. تشغيل حزمة الاختبارات الآلية الشاملة (Automated Verification Suite)

لتشغيل جميع اختبارات المنظومة دفعة واحدة (اختبارات وكيل الطباعة `ESC/POS` + اختبارات `pytest` للخادم الخلفي وعزل المستأجرين والضرائب والمخزون والـ AI + فحص أنواع `TypeScript` وبناء الإنتاج لـ `Next.js`):

```powershell
.\scripts\run-tests.ps1
```

أو تشغيل كل حزمة اختبار بشكل منفصل:

```powershell
# 1. اختبارات وكيل الطباعة الصامتة وتشكيل الحروف العربية والـ QR الثنائي (12 اختباراً)
python -m unittest discover -s .\print-bridge\tests -p "test_*.py" -v

# 2. اختبارات الخادم الخلفي الشاملة (Multi-Tenancy RLS, Tax Waterfall, BOM Stock, InstaPay UNIQUE, AI)
cd backend
.\.venv\Scripts\python.exe -m pytest tests -v

# 3. فحص TypeScript وبناء الإنتاج للواجهات الأمامية
cd ..\frontend
npx tsc --noEmit
npm run build
```

---

## 🚀 ملخص مراحل الإطلاق (Canonical 5-Phase MVP Roadmap)

تم تصميم خارطة الطريق لتسليم منتج قابل للبيع والتشغيل الفعلي في المطاعم المصرية خلال أول **8 أسابيع**، ثم التدرج المنظم دون تضخم النطاق (**Scope Creep**):

1. **المرحلة الأولى (MVP 1 — الأسابيع 1–8): التشغيل الأساسي والبيع المباشر السريع**
   تأسيس تعدد المستأجرين (`RLS`)، منيو ثنائي اللغة `RTL` متعدد قوائم الأسعار، شاشة الكاشير السريع وطلبات الهاتف (`Caller Lookup` + إعادة آخر طلب + شلال الضرائب والخدمة + `Snapshotting`)، الطباعة الحرارية الصامتة (`ESC/POS`)، متجر الطلب المباشر (نقداً/عند الاستلام)، كوبون تحويل عملاء التطبيقات (`Aggregator-to-Direct QR`)، وإدارة الورديات وتقرير `Z-Report`.
2. **المرحلة الثانية (MVP 2 — الأسابيع 9–14): تجربة الصالة الذكية، شاشة المطبخ، والطيارين**
   خريطة الصالة التفاعلية وطلبات `QR` المحمية من الإزعاج (`PIN/Token`، جلسة طاولة مشتركة، نداء الويتر، تقسيم الفاتورة)، شاشة المطبخ اللحظية (`KDS`)، الصلاحيات الدقيقة وسجل التدقيق (`RBAC & Audit Log`)، وضع العمل دون إنترنت للكاشير (`Offline POS IndexedDB`)، وتطبيق الطيارين المصغر وتسويات العهدة النقدية.
3. **المرحلة الثالثة (MVP 3 — الأسابيع 15–20): المخزون الذكي، الدفع الإلكتروني، والإشعارات**
   إدارة المخزون ومحول الوحدات الثلاثي، الوصفات (`BOM`) والوصفات الفرعية (`Sub-Recipes / Prep Batches`) وقواعد خصم الإضافات، الهالك والجرد الدوري وتنبيهات تآكل الهامش، بوابات الدفع الإلكتروني المصرية (`Model A BYO Keys` + توثيق `InstaPay OCR` ومنع تكرار الرقم المرجعي)، وإشعارات `WhatsApp / SMS`.
4. **المرحلة الرابعة (MVP 4 — الأسابيع 21–26): التوسع وتعدد الفروع وتحقيق الدخل للمنصة**
   إدارة السلاسل وتعدد الفروع والتحويلات المخزنية، فوترة واشتراكات المنصة (`Basic / Pro / Enterprise` + `Feature Flags`)، الموردون وأوامر الشراء المقترحة آلياً، برنامج الولاء والمستويات، الكوبونات الذكية، التقييمات، والنطاقات المخصصة مع `Schema.org SEO`.
5. **المرحلة الخامسة (MVP 5 — الأسابيع 27+): قوة الذكاء الاصطناعي والأتمتة المتقدمة**
   بناء المنيو بالذكاء الاصطناعي من صورة/PDF في دقيقة، قراءة فواتير الموردين بالـ `OCR`، وكيل الطلبات عبر `WhatsApp AI` (نص وصوت بالعامية المصرية)، البيع الإضافي الذكي، مصفوفة هندسة المنيو، التنبؤ بأوقات الذروة، كشف التلاعب والاحتيال، المساعد التحليلي الآمن (`Read-Only Function-Calling BI`)، والربط مع أساطيل التوصيل الخارجية وتطبيقات المجمّعات.

---

## 🛠️ المكدس التقني المعتمد (Production Tech Stack)

- **الواجهة الخلفية (Backend):** `Python 3.12`, `FastAPI`, `SQLAlchemy 2.0 (Async)`, `Pydantic v2`, `Alembic`
- **قاعدة البيانات والعزل:** `PostgreSQL 16` مع سياسات `Row-Level Security (RLS)` الصارمة وتمثيل العملات كأعداد صحيحة بالقروش (`BIGINT _minor`)
- **البث اللحظي والمهام الخلفية:** `Redis 7` (`Pub/Sub`, `Streams`, `Rate Limiting`) + `ARQ` / `Celery`
- **الواجهات الأمامية وتطبيقات الويب التقدمية:** `Next.js (App Router)`, `TypeScript`, `Tailwind CSS (Logical RTL)`, `IndexedDB (Workbox / Dexie)`
- **الطباعة والعتاد:** `ESC/POS` ثنائي اللغة عبر `WebUSB / WebSerial` + `Local Print Bridge (WebSocket -> LAN TCP 9100)`
- **البنية التحتية والمراقبة:** `Docker`, `GitHub Actions CI/CD`, `S3 / Cloudflare R2`, `Sentry`, واستضافة إنتاجية دائمة الاستجابة (**Non-Sleeping Production Hosting**).
