# السنهوي: الـ Flow والجداول

الملف ده بيشرح الدفتر بيشتغل إزاي من أول الدخول لحد النسخة الاحتياطية، وفين كل حاجة في الكود. الرسومات مكتوبة بـ Mermaid، وبتظهر رسومات على GitHub وفي VS Code (بإضافة Markdown Preview Mermaid Support).

لو عاوز تغيّر حاجة في الـ flow، عدّل الوصف هنا الأول، وبعدين غيّر الكود في الملف المكتوب جنب كل جزء. آخر الملف فيه جدول «عاوز تغيّر إيه؟» بيقول فين بالظبط.

## 1. الصورة الكبيرة

```mermaid
flowchart LR
    subgraph Browser["المتصفح (كل جهاز)"]
        UI["app.js<br/>الشاشات والأزرار"]
        LOGIC["logic.js<br/>قواعد الكمية والفلوس"]
        UI --> LOGIC
    end

    subgraph Server["السيرفر (server.js)"]
        API["Express API<br/>/api/login · /api/ledger"]
        DBJS["db.js<br/>الدفتر ⇄ جداول"]
        BK["backup.js<br/>job كل ليلة"]
    end

    subgraph Disk["Volume على /data"]
        DB[("sanhawi.db<br/>SQLite")]
        FILES["backups/<br/>sanhawi-YYYY-MM-DD.db<br/>sanhawi-YYYY-MM-DD.json"]
    end

    UI -- "fetch + كوكي الجلسة" --> API
    API --> DBJS --> DB
    BK -- "VACUUM INTO" --> DB
    BK --> FILES
```

- **الحساب كله في المتصفح:** `logic.js` بيطبّق القواعد (التلاجة 2 دبل، الكاش ما يعملش دين، إلخ) على الدفتر اللي في الذاكرة.
- **السيرفر ما بيحسبش:** بيستلم الدفتر، ويفكّه لجداول، ويتأكد إن العلاقات سليمة، ويحفظ.
- **كل الأجهزة على نفس الدفتر:** كل حفظ معاه رقم نسخة، والسيرفر بيرفض الحفظ لو جهاز تاني سبقه.

## 2. الدخول

```mermaid
sequenceDiagram
    actor U as المستخدم
    participant B as المتصفح (app.js)
    participant S as السيرفر
    participant D as قاعدة البيانات

    B->>S: GET /api/me
    alt عنده جلسة شغالة
        S-->>B: 200 الاسم والبريد
        B->>B: startLedger()
    else مفيش جلسة
        S-->>B: 401
        B->>U: شاشة الدخول
        U->>B: البريد وكلمة السر
        B->>S: POST /api/login
        S->>D: users: هات الحساب
        S->>S: scrypt: قارن كلمة السر
        alt صح
            S->>D: sessions: جلسة جديدة (30 يوم)
            S-->>B: 200 + كوكي HttpOnly
            B->>B: startLedger()
        else غلط
            S-->>B: 401 «البريد أو كلمة السر مش صح»
            Note over S: 10 غلطات في ربع ساعة = 429
        end
    end
```

- الكود: `server.js` (`/api/login` و `/api/logout` و `requireUser`)، و `app.js` (آخر الملف).
- الحسابات بتتعمل من التيرمنال بس: `npm run add-user -- email 'pass' الاسم`. مفيش تسجيل من الصفحة.

## 3. فتح الدفتر

```mermaid
sequenceDiagram
    participant B as المتصفح
    participant S as السيرفر
    participant D as الجداول

    B->>S: GET /api/ledger
    S->>D: ledger_meta + كل الجداول بالترتيب (position)
    S->>S: composeLedger(): صفوف ← دفتر
    S-->>B: { version, data }
    alt الدفتر فاضي (version 0)
        B->>B: createState() دفتر فاضي بتلاجة واحدة
        B->>S: PUT /api/ledger (baseVersion 0)
    else فيه دفتر
        B->>B: migrateState() لو نسخة قديمة
        B->>B: releaseFinishedLots() الدبل اللي خلص يتشال
        opt حاجة اتغيرت
            B->>S: PUT /api/ledger
        end
    end
    B->>B: render()
```

## 4. تسجيل حركة (استلام، بيع، دفعة، ...)

```mermaid
sequenceDiagram
    actor U as المستخدم
    participant B as المتصفح
    participant S as السيرفر
    participant D as الجداول

    U->>B: يدوس «سجّل»
    B->>B: logic.js: postSale() / postReceipt() / ...
    alt القاعدة اترفضت (مثلًا التلاجة هتعدّي 2 دبل)
        B->>U: رسالة حمرا، ومفيش حفظ
    else الحركة مقبولة
        B->>U: الشاشة تتحدّث على طول
        B->>S: PUT /api/ledger {baseVersion, data}
        S->>D: BEGIN IMMEDIATE
        alt baseVersion = آخر نسخة
            S->>D: اكتب الصفوف اللي اتغيرت بس
            S->>D: PRAGMA foreign_key_check
            S->>S: اجمع الدفتر تاني وقارنه باللي اتبعت
            S->>D: ledger_revisions: نسخة مضغوطة
            S->>D: COMMIT
            S-->>B: 200 {version الجديدة}
        else جهاز تاني حفظ الأول
            S->>D: ROLLBACK
            S-->>B: 409
            B->>S: GET /api/ledger
            B->>U: «حد تاني سجّل في نفس الوقت، سجّل حركتك تاني»
        end
    end
```

الحفظ بيترفض كله، وما يتكتبش ولا صف، في الحالات دي:

| الحالة | الرد | اللي بيظهر |
|---|---|---|
| جهاز تاني حفظ الأول | 409 | الدفتر يتحمّل من جديد، والحركة الأخيرة تتسجل تاني |
| سجل بيشاور على حاجة مش موجودة (أرض أو تلاجة اتشالت) | 400 | «السيرفر رفض الحفظ» واسم الجدول والسجل في الرسالة |
| الدفتر بعد التجميع مش زي اللي اتبعت | 500 | «السيرفر رفض الحفظ»، ودي معناها إن `db.js` محتاج يتظبط |
| الجلسة خلصت | 401 | شاشة الدخول، والحركة تتبعت بعد الدخول |

### النت فصل

الحركة بتفضل في الصفحة، وشريط أصفر بيقول «مش متصل بالسيرفر». كل 5 ثواني بيجرّب تاني، وأول ما ينجح الشريط يختفي. لو حد قفل الصفحة قبل الحفظ، المتصفح بيسأله الأول.

### جهاز تاني سجّل

كل 20 ثانية (وكل ما ترجع للتاب) الصفحة بتسأل `GET /api/ledger/version`. لو فيه نسخة أجدد يظهر زرار «حمّلها». الصفحة مش بتتحدّث لوحدها، عشان ما تمسحش فورم حد بيكتب فيه.

## 5. الجداول

كل نوع في الدفتر بقى جدول. أعمدة كل جدول بالتفصيل في [`schema.sql`](../schema.sql).

```mermaid
erDiagram
    users ||--o{ sessions : "عنده"
    users |o--o{ ledger_revisions : "حفظ"
    users |o--o| ledger_meta : "آخر حفظ"

    suppliers ||--o{ lands : "عنده أراضي"
    lands ||--o{ receipts : "جه منها دبل"
    fridges ||--o{ receipts : "الدبل فيها"
    receipts |o--o{ receipts : "split_root_id / source_receipt_id"
    receipts ||--o{ expenses : "مصاريفه"
    receipts ||--o{ day_sheets : "فاتورة اليوم"
    receipts ||--o{ movements : "حركة الكيلو"
    fridges ||--o{ movements : "من / إلى"
    lands |o--o{ movements : "أرض الترحيل"

    traders ||--o{ sales : "اشترى"
    sales ||--|{ sale_lines : "سطور"
    receipts ||--o{ sale_lines : "من الدبل"
    sales |o--o{ movements : "خروج البيع"

    traders ||--o{ loose_sales : "اشترى فرط"
    loose_sales ||--|{ loose_sale_lines : "سطور"
    receipts ||--o{ loose_sale_lines : "من الدبل"
    loose_sales |o--o{ movements : "خروج الفرط"

    traders ||--o{ payments : "دفع"
    traders ||--o{ discounts : "خصم"
    traders ||--o{ old_debts : "مديونية قديمة"
    traders ||--o{ settlements : "إيصال تصفية"

    users {
        INTEGER id PK
        TEXT email UK
        TEXT name
        TEXT password_hash "scrypt"
    }
    sessions {
        TEXT token_hash PK
        INTEGER user_id FK
        INTEGER expires_at
    }
    ledger_meta {
        INTEGER id PK "دايمًا 1"
        INTEGER version "بيزيد مع كل حفظ"
        INTEGER state_version "12"
        INTEGER next_fridge_no
        INTEGER updated_by FK
    }
    fridges {
        TEXT id PK
        TEXT name
    }
    suppliers {
        TEXT id PK
        TEXT name
        TEXT phone
    }
    lands {
        TEXT id PK
        TEXT supplier_id FK
        TEXT name
        TEXT size
    }
    traders {
        TEXT id PK
        TEXT name
        TEXT phone
    }
    receipts {
        TEXT id PK
        TEXT date
        TEXT land_id FK
        TEXT fridge_id FK
        INTEGER doubles_thousandths "1000 = دبل"
        INTEGER kg
        INTEGER price_per_kg_piasters
        INTEGER dabl_no
        TEXT split_root_id FK
        TEXT source_receipt_id FK
    }
    expenses {
        TEXT id PK
        TEXT receipt_id FK
        TEXT kind "nolon stack unload tip outlay"
        TEXT date
        INTEGER amount_piasters
    }
    movements {
        TEXT id PK
        TEXT dir "in out shift"
        TEXT date
        TEXT receipt_id FK
        TEXT fridge_id FK
        INTEGER kg
        INTEGER net_kg
        TEXT sale_id FK
        TEXT loose_sale_id FK
        TEXT from_fridge_id FK
        TEXT to_fridge_id FK
    }
    sales {
        TEXT id PK
        TEXT date
        TEXT trader_id FK
        TEXT pay_type "cash credit"
        INTEGER price_per_kg_piasters
        INTEGER labor_piasters
        INTEGER total_piasters
    }
    sale_lines {
        TEXT sale_id PK, FK
        INTEGER position PK
        TEXT receipt_id FK
        INTEGER net_kg
    }
    loose_sales {
        TEXT id PK
        TEXT date
        TEXT trader_id FK
        TEXT pay_type
        INTEGER goods_piasters
        INTEGER boxes_piasters
        INTEGER labor_piasters
    }
    loose_sale_lines {
        TEXT loose_sale_id PK, FK
        INTEGER position PK
        TEXT receipt_id FK
        INTEGER kg
        INTEGER price_per_kg_piasters
        INTEGER boxes
    }
    payments {
        TEXT id PK
        TEXT date
        TEXT trader_id FK
        INTEGER amount_piasters
        TEXT note
    }
    discounts {
        TEXT id PK
        TEXT date
        TEXT trader_id FK
        INTEGER amount_piasters
        TEXT note
    }
    old_debts {
        TEXT id PK
        TEXT date
        TEXT trader_id FK
        INTEGER amount_piasters
        TEXT note
    }
    settlements {
        TEXT id PK
        TEXT date
        TEXT trader_id FK
        INTEGER owed_piasters
        INTEGER payment_piasters
        INTEGER discount_piasters
        INTEGER remaining_piasters
    }
    day_sheets {
        TEXT id PK
        TEXT receipt_id FK
        TEXT date
        INTEGER commission_tenths "25 = 2.5%"
    }
    ledger_revisions {
        INTEGER version PK
        BLOB data_gz "الدفتر مضغوط"
        TEXT saved_at
        INTEGER saved_by FK
    }
    backup_runs {
        INTEGER id PK
        TEXT day
        TEXT reason "nightly manual before-restore"
        TEXT status "running ok failed"
        INTEGER ledger_version
        TEXT db_file
        TEXT json_file
    }
```

### كل جدول بيشيل إيه

| الجدول | بيشيل | أهم علاقة |
|---|---|---|
| `users` | الحسابات وكلمات السر المتشفرة | — |
| `sessions` | جلسات الدخول (30 يوم) | `user_id → users` |
| `ledger_meta` | صف واحد: رقم نسخة الدفتر، ومين حفظ آخر مرة | `updated_by → users` |
| `fridges` | التلاجات | — |
| `suppliers` | الموردين | — |
| `lands` | أراضي كل مورد | `supplier_id → suppliers` |
| `traders` | البياعين | — |
| `receipts` | كل دبل أو جزء دبل دخل تلاجة | `land_id`، `fridge_id`، وجزء الدبل المتقسم أو المترحّل بيشاور على الأصل |
| `movements` | كل كيلو دخل أو خرج أو اترحّل | `receipt_id`، `sale_id` أو `loose_sale_id`، التلاجات |
| `expenses` | نولون، رص، تنزيل، إكرامية، مصاريف | `receipt_id → receipts` |
| `sales` + `sale_lines` | التحصيلة وسطورها (الصافي من كل دبل) | `trader_id`، وكل سطر `receipt_id` |
| `loose_sales` + `loose_sale_lines` | بيعة الفرط وسطورها. الموز والصناديق والعمالة على البياع لو أجل | `trader_id`، وكل سطر `receipt_id` |
| `payments` | دفعات البياعين | `trader_id → traders` |
| `discounts` | خصومات البياعين | `trader_id → traders` |
| `old_debts` | فلوس قديمة على البياع من قبل الدفتر، مش بيع جديد | `trader_id → traders` |
| `settlements` | إيصالات التصفية | `trader_id → traders` |
| `day_sheets` | عمولة فاتورة اليوم لكل دبل | `receipt_id → receipts` |
| `ledger_revisions` | آخر 100 نسخة من الدفتر، مضغوطة | `saved_by → users` |
| `backup_runs` | سجل كل نسخة احتياطية: نجحت ولا لأ وفين ملفها | — |

### قواعد ثابتة في كل الجداول

- **الفلوس قرش، والوزن كيلو، والاتنين INTEGER.** مفيش REAL في أي جدول.
- **`position`:** ترتيب السجل زي ما بيظهر في الشاشة.
- **`extra`:** JSON لأي حقل في `logic.js` لسه ملوش عمود. كده لو حد زوّد حقل في الواجهة ونسي يعمله عمود، الحقل ما يضيعش. ولو لقيت حاجة في `extra` كتير، دي علامة إنها محتاجة عمود.
- **العلاقات `DEFERRABLE INITIALLY DEFERRED`:** بتتراجع مرة واحدة آخر الحفظ، عشان ترتيب الكتابة ما يفرقش.

### الاستعلام مباشرة

ينفع تفتح القاعدة بأي أداة SQLite (مثلًا DB Browser for SQLite، أو `sqlite3 data/sanhawi.db`) وتسأل. مثال، اللي على كل بياع من الأجل:

```sql
SELECT t.name,
       COALESCE((SELECT SUM(total_piasters + labor_piasters) FROM sales WHERE trader_id = t.id AND pay_type = 'credit'), 0)
     + COALESCE((SELECT SUM(goods_piasters + boxes_piasters + labor_piasters) FROM loose_sales WHERE trader_id = t.id AND pay_type = 'credit'), 0)
     + COALESCE((SELECT SUM(amount_piasters) FROM old_debts WHERE trader_id = t.id), 0)
     - COALESCE((SELECT SUM(amount_piasters) FROM payments WHERE trader_id = t.id), 0)
     - COALESCE((SELECT SUM(amount_piasters) FROM discounts WHERE trader_id = t.id), 0) AS balance_piasters
FROM traders t
ORDER BY balance_piasters DESC;
```

**ما تكتبش في الجداول بإيدك والسيرفر شغال.** الحساب الصح في `logic.js`، والكتابة اليدوية ممكن تعمل دفتر الواجهة ترفضه. لو لازم تصلّح حاجة: `npm run backup` الأول، وبعدين صلّح، وبعدين افتح الصفحة وراجع شاشة «الوزن».

## 6. الدفتر بيتحوّل لجداول إزاي

الكود: `db.js`.

```mermaid
flowchart TD
    A["الدفتر من المتصفح<br/>{ fridges: [...], receipts: [...], sales: [{ lines: [...] }] }"] --> B["replaceLedgerRows()"]
    B --> C{"كل حقل"}
    C -- "اسمه في TABLES ونوعه مظبوط" --> D["العمود بتاعه"]
    C -- "قيمته null" --> E["العمود NULL<br/>+ extra.$null"]
    C -- "حقل جديد أو نوعه غريب" --> F["extra"]
    D & E & F --> G["syncTable(): يكتب الصفوف اللي اتغيرت بس"]
    G --> H["foreign_key_check"]
    H -- "فيه علاقة مكسورة" --> X["ROLLBACK + 400"]
    H -- "سليم" --> I["composeLedger(): جداول ← دفتر"]
    I --> J{"canonical(الناتج) = canonical(اللي اتبعت)؟"}
    J -- "لأ" --> Y["ROLLBACK + 500"]
    J -- "أيوه" --> K["ledger_revisions + COMMIT"]
```

`TABLES` في `db.js` هو الخريطة: لكل حقل في الدفتر، اسم العمود ونوعه (`s` نص، `i` رقم صحيح، `r` رقم سجل تاني). السيرفر وهو بيقوم بيتأكد إن كل عمود في `TABLES` موجود في القاعدة، وإلا ما يقومش.

## 7. النسخ الاحتياطي

فيه 3 طبقات:

| الطبقة | بتتعمل إمتى | فين | بتنفع في إيه |
|---|---|---|---|
| `ledger_revisions` | مع كل حفظ | جوه القاعدة، آخر 100 | حد مسح حاجة بالغلط من شوية |
| النسخة الليلية | كل يوم الساعة 2 بالليل بتوقيت القاهرة | `/data/backups`، آخر 30 يوم | الدفتر باظ، أو عاوز ترجع ليوم معيّن |
| نسخة قبل الرجوع | أوتوماتيك قبل أي `restore` | `/data/backups` | لو رجعت لنسخة غلط |

### الـ job الليلي

الكود: `backup.js` (`startBackupScheduler` و `runBackup`).

```mermaid
flowchart TD
    T["كل دقيقة"] --> A{"الساعة عدّت BACKUP_HOUR<br/>بتوقيت BACKUP_TZ؟"}
    A -- لأ --> T
    A -- أيوه --> B{"فيه نسخة nightly ناجحة النهارده؟"}
    B -- أيوه --> T
    B -- لأ --> C{"آخر محاولة فاشلة<br/>من أقل من ساعة؟"}
    C -- أيوه --> T
    C -- لأ --> D["backup_runs: running"]
    D --> E["VACUUM INTO sanhawi-يوم.db.tmp<br/>صورة كاملة من القاعدة"]
    E --> F["امسح sessions من النسخة"]
    F --> G{"integrity_check = ok<br/>foreign_key_check فاضي<br/>نفس رقم النسخة<br/>نفس عدد الصفوف في كل جدول"}
    G -- لأ --> X["امسح الملفات المؤقتة<br/>backup_runs: failed + السبب<br/>يتجرب تاني بعد ساعة"]
    G -- أيوه --> H["اكتب sanhawi-يوم.json من النسخة"]
    H --> I["سمّي الملفين بأسمائهم النهائية"]
    I --> J["backup_runs: ok"]
    J --> K["امسح النسخ الأقدم من 30 يوم<br/>(آخر 3 أيام بتفضل دايمًا)"]
```

- **لو السيرفر كان نايم الساعة 2:** أول ما يقوم بعدها، الـ job بيلاقي إن النهارده مفيهوش نسخة، فيعملها.
- **ملف `.db`:** القاعدة كلها، بالحسابات وكلمات السر المتشفرة، من غير الجلسات.
- **ملف `.json`:** الدفتر بس. ينفع ينزل من الصفحة (`/api/backups/<اسم الملف>`) وينفع يترجع على أي سيرفر.

الإعدادات من البيئة:

| المتغير | الافتراضي | معناه |
|---|---|---|
| `BACKUP_HOUR` | `2` | الساعة (0 إلى 23) |
| `BACKUP_TZ` | `Africa/Cairo` | التوقيت |
| `BACKUP_KEEP_DAYS` | `30` | الأيام اللي بتفضل |
| `BACKUP_DIR` | `/data/backups` | مكان الملفات |
| `BACKUP_ENABLED` | `true` | `false` يقفل الـ job |

### الأوامر

```bash
npm run backup                         # نسخة دلوقتي
npm run backups                        # كل النسخ: اليوم، نجحت ولا لأ، الملف
node server.js revisions               # آخر 100 حفظ: رقم النسخة، الوقت، مين
node server.js restore-revision 1234   # رجّع الدفتر لشكل حفظ معيّن
npm run restore -- data/backups/sanhawi-2026-12-19.json   # أو .db
node server.js counts                  # عدد الصفوف في كل جدول
```

## 8. لو حصلت مشكلة

```mermaid
flowchart TD
    P{"إيه اللي حصل؟"}
    P -- "حد مسح أو عدّل حاجة بالغلط<br/>النهارده" --> R1["node server.js revisions<br/>شوف آخر نسخة قبل الغلطة"] --> R1b["node server.js restore-revision رقمها"]
    P -- "الدفتر باظ من أيام" --> R2["npm run backups<br/>اختار اليوم"] --> R2b["npm run restore -- data/backups/sanhawi-اليوم.json"]
    P -- "ملف القاعدة اتمسح أو باظ<br/>والـ Volume لسه موجود" --> R3["وقّف السيرفر"] --> R3b["cp data/backups/sanhawi-اليوم.db data/sanhawi.db"] --> R3c["شغّل السيرفر"]
    P -- "الـ Volume كله ضاع" --> R4["سيرفر جديد + أول حساب"] --> R4b["npm run restore -- ملف .json اللي نزّلته"]
```

- `restore` و `restore-revision` بيرجّعوا الدفتر بس، ومش بيلمسوا الحسابات. وقبل ما يكتبوا، بياخدوا نسخة من الوضع الحالي (`before-restore`).
- الرجوع بيعمل نسخة جديدة من الدفتر برقم أكبر. الأجهزة المفتوحة بيظهرلها «فيه حركات جديدة».
- نسخ ملف `.db` مكان القاعدة بيرجّع كل حاجة، الحسابات كمان، ولازم السيرفر يكون واقف.

**آخر طبقة لسه مش موجودة: نسخة برا السيرفر.** كل النسخ دلوقتي على نفس الـ Volume. لو الـ Volume نفسه ضاع، الحل الوحيد ملف `.json` يكون حد نزّله. الخطوة الجاية: رفع النسخة الليلية لـ Cloudflare R2 أو Backblaze B2، أو بعتها على تليجرام.

## 9. عاوز تغيّر إيه؟

| عاوز | غيّر في |
|---|---|
| قاعدة حساب (سعة التلاجة، الكاش والأجل، العمولة) | `logic.js` |
| شاشة أو زرار أو رسالة | `app.js`، و `index.html` و `styles.css` |
| حقل جديد في سجل موجود (مثلًا رقم عربية في الاستلام) | `logic.js` يحطه، وبعدين: عمود في `schema.sql` (`ALTER TABLE receipts ADD COLUMN truck_no TEXT;` لقاعدة موجودة) + سطر في `TABLES` في `db.js` |
| نوع سجل جديد (جدول جديد) | `createState()` في `logic.js` + `CREATE TABLE` في `schema.sql` + عنصر في `TABLES` في `db.js` |
| ميعاد الـ backup أو عدد الأيام | متغيرات `BACKUP_*` على الهوست، من غير كود |
| مدة الجلسة | `SESSION_DAYS` في `server.js` |
| عدد النسخ في `ledger_revisions` | `REVISIONS_KEEP` في `db.js` |
| كل قد إيه الصفحة تسأل عن حركات جديدة | `setInterval(checkRemote, 20000)` في `app.js` |

بعد أي تغيير في الجداول أو `TABLES`، شغّل السيرفر: لو فيه عمود ناقص، هيقف ويقول اسمه. وبعدين سجّل حركة من الصفحة: لو الحفظ رجع 500، يبقى الدفتر والجداول مش متطابقين.

### الشغل اللي لسه في الكود ومش في السيرفر

السيرفر بيصدّق القواعد اللي `logic.js` طبّقها في المتصفح. لو في يوم حد ممكن يبعت دفتر من برا الصفحة (API لتطبيق موبايل مثلًا)، القواعد محتاجة تتنقل للسيرفر، وكل حركة تبقى طلب لوحدها (`POST /api/sales`) بدل ما الدفتر كله يتبعت. ده تغيير كبير، ومش محتاجينه دلوقتي مع أقل من 5 مستخدمين.
