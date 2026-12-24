/**
 * accounts/schema — the module's D1 schema, as a template.
 *
 * Not `schema.sql.ts`: wrangler's default Text rule matches an import ending
 * in `.sql`, so `import … from './schema.sql.ts'` was bundled as a string and the
 * Worker failed to start ("does not provide an export named 'renderSchema'").
 *
 * A consumer renders it with its own `tablePrefix` and commits the output as
 * a numbered migration in its own migrations folder (the module never applies
 * SQL itself). Additive only: every statement is `IF NOT EXISTS`, so applying
 * it twice is safe.
 *
 * `ownedResources` renders, per name, the smallest table a plan gate needs —
 * a thing an account owns, countable and soft-deletable — so "N things on
 * the free tier" has a row to count without each product inventing the
 * ownership table again. Products with a richer model skip it.
 */
export interface SchemaOptions {
  tablePrefix: string
  /** e.g. `['events']` → `${tablePrefix}events (id, account_id, name, …)`. */
  ownedResources?: readonly string[]
}

export function renderSchema(opts: SchemaOptions): string {
  const p = opts.tablePrefix
  const out: string[] = [
    `CREATE TABLE IF NOT EXISTS ${p}accounts (`,
    `  id TEXT PRIMARY KEY,`,
    `  email TEXT NOT NULL UNIQUE,`,
    `  hub_sub TEXT,`,
    `  google_sub TEXT,`,
    `  display_name TEXT,`,
    `  plan TEXT NOT NULL DEFAULT 'free',`,
    `  subscription_status TEXT,`,
    `  stripe_customer_id TEXT,`,
    `  stripe_subscription_id TEXT,`,
    `  square_customer_id TEXT,`,
    `  square_subscription_id TEXT,`,
    `  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,`,
    `  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,`,
    `  deleted_at DATETIME`,
    `);`,
    `CREATE INDEX IF NOT EXISTS idx_${p}accounts_email ON ${p}accounts(email);`,
    `CREATE INDEX IF NOT EXISTS idx_${p}accounts_hub_sub ON ${p}accounts(hub_sub);`,
    `CREATE INDEX IF NOT EXISTS idx_${p}accounts_google_sub ON ${p}accounts(google_sub);`,
    `CREATE INDEX IF NOT EXISTS idx_${p}accounts_stripe_customer ON ${p}accounts(stripe_customer_id);`,
    `CREATE INDEX IF NOT EXISTS idx_${p}accounts_square_customer ON ${p}accounts(square_customer_id);`,
  ]
  for (const r of opts.ownedResources || []) {
    out.push(
      ``,
      `CREATE TABLE IF NOT EXISTS ${p}${r} (`,
      `  id TEXT PRIMARY KEY,`,
      `  account_id TEXT NOT NULL,`,
      `  name TEXT NOT NULL,`,
      `  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,`,
      `  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,`,
      `  deleted_at DATETIME`,
      `);`,
      `CREATE INDEX IF NOT EXISTS idx_${p}${r}_account ON ${p}${r}(account_id);`
    )
  }
  return out.join('\n') + '\n'
}

/**
 * The upgrade for a table rendered before Square billing (module schema v1):
 * the two Square columns and their index. A consumer whose accounts table
 * already exists commits this as its next migration; a new consumer needs
 * only `renderSchema`, which already carries them. Not idempotent (SQLite has
 * no ADD COLUMN IF NOT EXISTS), so it is applied once, like any migration.
 */
export function renderSquareUpgrade(opts: { tablePrefix: string }): string {
  const p = opts.tablePrefix
  return [
    `ALTER TABLE ${p}accounts ADD COLUMN square_customer_id TEXT;`,
    `ALTER TABLE ${p}accounts ADD COLUMN square_subscription_id TEXT;`,
    `CREATE INDEX IF NOT EXISTS idx_${p}accounts_square_customer ON ${p}accounts(square_customer_id);`,
  ].join('\n') + '\n'
}

/**
 * The upgrade for a table rendered before hub identity linking: adds `hub_sub`
 * so every app keys its account row by the hub's stable `sub` as well as email.
 */
export function renderHubUpgrade(opts: { tablePrefix: string }): string {
  const p = opts.tablePrefix
  return [
    `ALTER TABLE ${p}accounts ADD COLUMN hub_sub TEXT;`,
    `CREATE INDEX IF NOT EXISTS idx_${p}accounts_hub_sub ON ${p}accounts(hub_sub);`,
  ].join('\n') + '\n'
}

/**
 * The upgrade for a table rendered before Google Sign-In linking: adds
 * `google_sub` so accounts can be matched by Google's stable `sub` as well as email.
 */
export function renderGoogleUpgrade(opts: { tablePrefix: string }): string {
  const p = opts.tablePrefix
  return [
    `ALTER TABLE ${p}accounts ADD COLUMN google_sub TEXT;`,
    `CREATE INDEX IF NOT EXISTS idx_${p}accounts_google_sub ON ${p}accounts(google_sub);`,
  ].join('\n') + '\n'
}
