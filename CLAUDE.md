# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

السنهوي (sanhawi): a wholesale produce ledger (bananas first) for one business. It has a vanilla JS frontend, a small Express 5 server and SQLite. UI text, code comments, error messages and docs are all in Egyptian Arabic (RTL); keep new ones that way.

`README.md` holds the business rules and glossary. `docs/FLOW.md` holds the flows, the DB diagram, backup/restore, and a "want to change X? edit Y" table (section 9). Its stated convention is to update the description there first, then the code. `docs/HANDOFF.md` holds the current deployment status and the ordered list of remaining tasks; read it before starting work and tick items off as they are done. The repo is public, so never write emails, passwords or tokens in it.

## Commands

Requires Node >= 22.13 (uses the built-in `node:sqlite`). There is no build step, linter or test suite.

```bash
npm install
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='8+ chars' npm start   # admin vars only matter while there are no users
npm run dev                                  # same, with --watch; http://localhost:8080
npm run add-user -- email 'password' name    # there is no sign-up in the UI
npm run backup                               # also: backups, restore -- <file.db|file.json>
node server.js counts                        # also: export, import, revisions, restore-revision <n>, remove-user
```

Every `server.js` subcommand opens the database in `DATA_DIR` (default `./data`, gitignored) and applies the schema. `./data/sanhawi.db` may be a real ledger, so use a throwaway directory when experimenting:

```bash
DATA_DIR=$(mktemp -d) PORT=8099 BACKUP_ENABLED=false ADMIN_EMAIL=a@b.test ADMIN_PASSWORD=testtest1 npm start
```

`logic.js` has no DOM or server dependencies, so rules can be checked directly in Node: import it, build a `demoState()`, call the `post*` functions, then inspect `traderBalance()` and `weightBooks()`.

## Architecture

The whole ledger is **one JS object** (`state`, shaped by `createState()` in `logic.js`). All business rules run in the browser; the server stores the result and does not re-check quantity or money rules.

1. `app.js` handles a form event, converts the input to integers (`poundsToPiasters`, `tonsToKg`, `doublesToTenths`), and calls a `logic.js` function.
2. `logic.js` validates and then mutates `state` in place. `fail()` throws an error with `expose = true`, and `catchForm` shows that message to the user; any other error shows a generic message. Complete all validation before the first mutation, because nothing rolls `state` back.
3. `app.js` calls `save()`, which pushes the previous snapshot on the undo stack and PUTs the entire ledger with `baseVersion`, then calls `render()`.
4. `writeLedger` in `db.js` runs one transaction: check the version (mismatch gives 409, and the client reloads and drops its last change), split the object into rows and write only the differences, run `foreign_key_check` (400), recompose the ledger and require it to equal what was sent (500), and store a gzipped revision.

**Frontend:** `render()` replaces `#screen` with the HTML string from `views[view]()`. UI state is module-level `let` variables at the top of `app.js`, and events are delegated from `document` through `data-*` attributes and form ids. Pass user-entered text through `esc()`. A full render wipes half-filled forms, which is why polling for other devices' changes only offers a reload button.

**Derived values:** stock, fridge load and trader balances are never stored. They are computed from `movements`, `sales`, `looseSales`, `oldDebts`, `payments` and `discounts` (`lotBalance`, `fridgeLoadThousandths`, `traderBalance`). Editing a sale removes its movements and recreates them. `releaseFinishedLots` adds an `out` movement with a `finishId` to clear lots that are effectively empty.

**Receipt links:** a receipt is one dabl, or part of one, in one fridge. `splitRootId` links the parts of a dabl split at intake; `sourceReceiptId` links a lot transferred from another fridge. `dablNo` is numbered per land and shared by linked receipts.

## Changing the data shape

- **New field on a record:** set it in `logic.js`, then add the column in `schema.sql` and the entry in `TABLES` in `db.js`. A field with no column still survives in the row's `extra` JSON.
- **Existing databases:** `schema.sql` is only `CREATE TABLE IF NOT EXISTS`, so it does not add columns to existing tables, and there is no migration runner. Existing databases need a manual `ALTER TABLE`; the server refuses to start if a `TABLES` column is missing.
- **New record type:** add it to `createState()`, `schema.sql`, `TABLES`, and `STEP_RECORDS` in `app.js` (the text the undo confirmation shows).
- **Breaking shape change:** bump the state version (currently 12) and add a step to `migrateState`. The number is hardcoded in `createState`, in the early return and last step of `migrateState`, and twice in `load()` in `app.js`. It is separate from the save counter `ledger_meta.version` and from `SCHEMA_VERSION`.
- **New source file:** add it to the `COPY` line in `Dockerfile`, and to `PUBLIC_FILES` in `server.js` if the browser loads it.

## Domain rules that must not change unless the user asks

- Terms: دبل (dabl) is a truckload unit, not a fixed weight; each one is weighed on arrival. تلاجة is a fridge, أرض the land a dabl came from, بياع a trader who buys, ترحيل a transfer between fridges, صافي net weight, فرط loose end-of-lot sales.
- Money is integer piasters (100 = 1 pound) and weight is integer kg. No floats, and no REAL columns.
- Dabl counts are integers too: `doublesTenths` (10 = one dabl) and the more precise `doublesThousandths` (1000 = one dabl), which calculations prefer when present.
- A fridge never holds more than 2 dabl, including after a transfer. It can mix any number of lands.
- Only net weight leaves the fridge, and money is charged on it. The older قايم (gross) weight was removed on purpose.
- Cash sales never create debt. Trader balance = credit sales (a loose sale counts goods + boxes) + labor on credit sales + old debts − payments − discounts. An old debt (مديونية قديمة) is money owed from before the ledger: no sale, no weight movement.
- Payments go against the trader's whole account, oldest first, never a single invoice. A payment or discount larger than the balance is rejected.
- Expenses (نولون, رص, تنزيل, إكرامية) never affect weight, and can be dated on a different day from the receipt.

## Deployment

Run exactly one server instance, with a persistent volume at `DATA_DIR` (`/data` in the Docker image) and HTTPS terminated by the host. The nightly backup runs inside the server process (`backup.js`, `BACKUP_*` env vars) and writes to the same volume; there is no off-site copy.
