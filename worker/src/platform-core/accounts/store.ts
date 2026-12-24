import type { D1DatabaseLike } from '../env-types.ts'
/**
 * accounts/store — the accounts table, on D1.
 *
 * One table, `${tablePrefix}accounts` (schema in `schema.ts`). Rows are
 * snake_case in D1 and camelCase out; soft-deleted rows (`deleted_at`) are
 * invisible to every read.
 */
import type { Account, BillingPatch } from './types.ts'

function normEmail(email: string): string {
  return String(email || '').trim().toLowerCase()
}

export class HubLinkConflictError extends Error {
  readonly code = 'HUB_SUB_CONFLICT'
  readonly status = 409
  constructor(message = 'Account is already linked to a different hub identity.') {
    super(message)
    this.name = 'HubLinkConflictError'
  }
}

export class GoogleLinkConflictError extends Error {
  readonly code = 'GOOGLE_SUB_CONFLICT'
  readonly status = 409
  constructor(message = 'Account is already linked to a different Google identity.') {
    super(message)
    this.name = 'GoogleLinkConflictError'
  }
}

export class UnverifiedEmailError extends Error {
  readonly code = 'EMAIL_UNVERIFIED'
  readonly status = 400
  constructor(message = 'Verified email is required to link or sign in.') {
    super(message)
    this.name = 'UnverifiedEmailError'
  }
}

export class AccountNotFoundError extends Error {
  readonly code = 'ACCOUNT_NOT_FOUND'
  readonly status = 404
  constructor(message = 'Account not found.') {
    super(message)
    this.name = 'AccountNotFoundError'
  }
}

function rowToAccount(row: any): Account {
  const hubSub = row.hub_sub ? String(row.hub_sub).trim() || undefined : undefined
  const googleSub = row.google_sub ? String(row.google_sub).trim() || undefined : undefined
  return {
    id: row.id,
    email: row.email,
    hubSub,
    ...(hubSub ? { hubUserId: hubSub } : {}),
    ...(googleSub ? { googleSub } : {}),
    displayName: row.display_name ?? undefined,
    plan: row.plan ?? 'free',
    subscriptionStatus: row.subscription_status ?? undefined,
    stripeCustomerId: row.stripe_customer_id ?? undefined,
    stripeSubscriptionId: row.stripe_subscription_id ?? undefined,
    squareCustomerId: row.square_customer_id ?? undefined,
    squareSubscriptionId: row.square_subscription_id ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export class AccountsStore {
  private table: string
  private db: D1DatabaseLike
  private defaultPlan: string
  private paidPlan: string

  constructor(
    db: D1DatabaseLike,
    tablePrefix: string,
    defaultPlan: string,
    paidPlan: string
  ) {
    this.db = db
    this.defaultPlan = defaultPlan
    this.paidPlan = paidPlan
    this.table = tablePrefix + 'accounts'
  }

  async getByEmail(email: string): Promise<Account | null> {
    const em = normEmail(email)
    if (!em) return null
    const row = await this.db
      .prepare(`SELECT * FROM ${this.table} WHERE email = ? AND deleted_at IS NULL LIMIT 1`)
      .bind(em)
      .first<any>()
    if (row) return rowToAccount(row)
    const fallback = await this.db
      .prepare(`SELECT * FROM ${this.table} WHERE LOWER(email) = ? AND deleted_at IS NULL LIMIT 1`)
      .bind(em)
      .first<any>()
    return fallback ? rowToAccount(fallback) : null
  }

  async getByHubSub(hubSub: string): Promise<Account | null> {
    const sub = String(hubSub || '').trim()
    if (!sub) return null
    try {
      const row = await this.db
        .prepare(`SELECT * FROM ${this.table} WHERE hub_sub = ? AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 1`)
        .bind(sub)
        .first<any>()
      return row ? rowToAccount(row) : null
    } catch {
      return null
    }
  }

  getByHubUserId(hubUserId: string): Promise<Account | null> {
    return this.getByHubSub(hubUserId)
  }

  async getByGoogleSub(googleSub: string): Promise<Account | null> {
    const sub = String(googleSub || '').trim()
    if (!sub) return null
    try {
      const row = await this.db
        .prepare(`SELECT * FROM ${this.table} WHERE google_sub = ? AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 1`)
        .bind(sub)
        .first<any>()
      return row ? rowToAccount(row) : null
    } catch {
      return null
    }
  }

  async getById(id: string): Promise<Account | null> {
    const row = await this.db
      .prepare(`SELECT * FROM ${this.table} WHERE id = ? AND deleted_at IS NULL LIMIT 1`)
      .bind(id)
      .first<any>()
    return row ? rowToAccount(row) : null
  }

  async getByStripeCustomerId(customerId: string): Promise<Account | null> {
    const row = await this.db
      .prepare(`SELECT * FROM ${this.table} WHERE stripe_customer_id = ? AND deleted_at IS NULL LIMIT 1`)
      .bind(customerId)
      .first<any>()
    return row ? rowToAccount(row) : null
  }

  async getBySquareCustomerId(customerId: string): Promise<Account | null> {
    const row = await this.db
      .prepare(`SELECT * FROM ${this.table} WHERE square_customer_id = ? AND deleted_at IS NULL LIMIT 1`)
      .bind(customerId)
      .first<any>()
    return row ? rowToAccount(row) : null
  }

  /**
   * Find or create an account for this email (magic-link sign-in).
   * A new `superadmin` account starts on the paid plan (no Stripe needed).
   */
  async upsertByEmail(email: string, superadmin = false): Promise<Account> {
    const em = normEmail(email)
    if (!em) throw new Error('email is required')
    const existing = await this.getByEmail(em)
    if (existing) return existing
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    try {
      await this.db
        .prepare(`INSERT INTO ${this.table} (id, email, plan, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`)
        .bind(id, em, superadmin ? this.paidPlan : this.defaultPlan, now, now)
        .run()
    } catch {
      // UNIQUE(email) race: another request created it first.
      const raced = await this.getByEmail(em)
      if (raced) return raced
      throw new Error('account create failed')
    }
    return (await this.getById(id)) as Account
  }

  private async bindHubSub(account: Account, sub: string): Promise<Account> {
    const now = new Date().toISOString()
    try {
      const res = await this.db
        .prepare(
          `UPDATE ${this.table} SET hub_sub = ?, updated_at = ?
           WHERE id = ? AND (hub_sub IS NULL OR hub_sub = '') AND deleted_at IS NULL`
        )
        .bind(sub, now, account.id)
        .run()
      const fresh = await this.getById(account.id)
      if (fresh) {
        if (fresh.hubSub === sub) return fresh
        if (fresh.hubSub && fresh.hubSub !== sub) {
          throw new HubLinkConflictError()
        }
      }
      if ((res as any)?.meta?.changes > 0) {
        return { ...account, hubSub: sub, hubUserId: sub, updatedAt: now }
      }
      return account
    } catch (err) {
      if (err instanceof HubLinkConflictError) throw err
      // Migration not yet applied on an older deployment; return the email-matched row.
      return account
    }
  }

  /**
   * Find or create an account for a hub sign-in (`sub` + verified `email`), linking
   * an existing email-matched account to `hub_sub` on first hub login. Refuses to
   * overwrite an already-linked differing `hub_sub` (throws `HubLinkConflictError`).
   */
  async upsertByHub(
    hubSub: string | undefined,
    email: string,
    superadmin = false,
    opts?: { emailVerified?: boolean },
  ): Promise<Account> {
    const sub = String(hubSub || '').trim()
    if (sub) {
      const bySub = await this.getByHubSub(sub)
      if (bySub) return bySub
    }
    if (opts?.emailVerified === false) {
      throw new UnverifiedEmailError()
    }
    const em = normEmail(email)
    if (!em) throw new Error('email is required')

    const existing = await this.getByEmail(em)
    if (existing) {
      if (sub) {
        if (existing.hubSub && existing.hubSub !== sub) {
          throw new HubLinkConflictError()
        }
        if (!existing.hubSub) {
          return this.bindHubSub(existing, sub)
        }
      }
      return existing
    }

    const created = await this.upsertByEmail(em, superadmin)
    if (sub) {
      if (created.hubSub === sub) return created
      if (created.hubSub && created.hubSub !== sub) {
        throw new HubLinkConflictError()
      }
      return this.bindHubSub(created, sub)
    }
    return created
  }

  /**
   * Link an existing account row (`accountId`) to `hubSub` idempotently.
   * Refuses if `accountId` is missing or either side is already bound to another identity.
   */
  async linkHubSub(accountId: string, hubSub: string): Promise<Account> {
    const sub = String(hubSub || '').trim()
    if (!sub) throw new Error('hubSub is required')
    const account = await this.getById(accountId)
    if (!account) throw new AccountNotFoundError()
    const bySub = await this.getByHubSub(sub)
    if (bySub && bySub.id !== account.id) {
      throw new HubLinkConflictError('Hub identity is already linked to another account.')
    }
    if (account.hubSub === sub) return account
    if (account.hubSub && account.hubSub !== sub) {
      throw new HubLinkConflictError()
    }
    return this.bindHubSub(account, sub)
  }

  /**
   * Link an existing account matched by verified email (`email`) to `hubSub` idempotently.
   * Returns `null` when no matching active account exists.
   */
  async linkHubByEmail(
    email: string,
    hubSub: string,
    opts?: { emailVerified?: boolean },
  ): Promise<Account | null> {
    const sub = String(hubSub || '').trim()
    if (!sub) throw new Error('hubSub is required')
    if (opts?.emailVerified === false) throw new UnverifiedEmailError()
    const em = normEmail(email)
    if (!em) throw new Error('email is required')

    const [bySub, byEmail] = await Promise.all([this.getByHubSub(sub), this.getByEmail(em)])
    if (bySub && byEmail && bySub.id !== byEmail.id) {
      throw new HubLinkConflictError('Hub identity and email belong to different accounts.')
    }
    if (bySub) return bySub
    if (!byEmail) return null
    if (byEmail.hubSub && byEmail.hubSub !== sub) {
      throw new HubLinkConflictError()
    }
    return this.bindHubSub(byEmail, sub)
  }

  private async bindGoogleSub(account: Account, sub: string, displayName?: string | null): Promise<Account> {
    const now = new Date().toISOString()
    const cleanName = typeof displayName === 'string' && displayName.trim() ? displayName.trim().slice(0, 120) : null
    try {
      const res = cleanName
        ? await this.db
            .prepare(
              `UPDATE ${this.table}
               SET google_sub = ?, display_name = COALESCE(NULLIF(display_name, ''), ?), updated_at = ?
               WHERE id = ? AND (google_sub IS NULL OR google_sub = '') AND deleted_at IS NULL`
            )
            .bind(sub, cleanName, now, account.id)
            .run()
        : await this.db
            .prepare(
              `UPDATE ${this.table} SET google_sub = ?, updated_at = ?
               WHERE id = ? AND (google_sub IS NULL OR google_sub = '') AND deleted_at IS NULL`
            )
            .bind(sub, now, account.id)
            .run()
      const fresh = await this.getById(account.id)
      if (fresh) {
        if (fresh.googleSub === sub) return fresh
        if (fresh.googleSub && fresh.googleSub !== sub) {
          throw new GoogleLinkConflictError()
        }
      }
      if ((res as any)?.meta?.changes > 0) {
        return {
          ...account,
          googleSub: sub,
          displayName: account.displayName || cleanName || undefined,
          updatedAt: now,
        }
      }
      return account
    } catch (err) {
      if (err instanceof GoogleLinkConflictError) throw err
      // Migration not yet applied on an older deployment; return the email-matched row.
      return account
    }
  }

  /**
   * Find or create an account for a Google Sign-In (`sub` + verified `email`),
   * linking an existing email-matched account to `google_sub` on first Google login.
   * Refuses unverified emails and never overwrites a differing `google_sub`.
   */
  async upsertByGoogle(
    googleSub: string | undefined,
    email: string,
    superadmin = false,
    opts?: { emailVerified?: boolean; displayName?: string | null },
  ): Promise<Account> {
    const sub = String(googleSub || '').trim()
    if (sub) {
      const bySub = await this.getByGoogleSub(sub)
      if (bySub) return bySub
    }
    if (opts?.emailVerified === false) {
      throw new UnverifiedEmailError()
    }
    const em = normEmail(email)
    if (!em) throw new Error('email is required')

    const existing = await this.getByEmail(em)
    if (existing) {
      if (sub) {
        if (existing.googleSub && existing.googleSub !== sub) {
          throw new GoogleLinkConflictError()
        }
        if (!existing.googleSub) {
          return this.bindGoogleSub(existing, sub, opts?.displayName)
        }
      }
      return existing
    }

    const created = await this.upsertByEmail(em, superadmin)
    if (sub) {
      if (created.googleSub === sub) return created
      if (created.googleSub && created.googleSub !== sub) {
        throw new GoogleLinkConflictError()
      }
      return this.bindGoogleSub(created, sub, opts?.displayName)
    }
    return created
  }

  /**
   * Link an existing account row (`accountId`) to `googleSub` idempotently.
   * Refuses if `accountId` is missing or either side is already bound to another identity.
   */
  async linkGoogleSub(accountId: string, googleSub: string): Promise<Account> {
    const sub = String(googleSub || '').trim()
    if (!sub) throw new Error('googleSub is required')
    const account = await this.getById(accountId)
    if (!account) throw new AccountNotFoundError()
    const bySub = await this.getByGoogleSub(sub)
    if (bySub && bySub.id !== account.id) {
      throw new GoogleLinkConflictError('Google identity is already linked to another account.')
    }
    if (account.googleSub === sub) return account
    if (account.googleSub && account.googleSub !== sub) {
      throw new GoogleLinkConflictError()
    }
    return this.bindGoogleSub(account, sub)
  }

  /** Update an account's billing state (plan, subscription status, Stripe and Square ids). */
  async updateBilling(accountId: string, patch: BillingPatch): Promise<void> {
    const sets: string[] = []
    const vals: (string | null)[] = []
    if ('plan' in patch) { sets.push('plan = ?'); vals.push(patch.plan ?? this.defaultPlan) }
    if ('subscriptionStatus' in patch) { sets.push('subscription_status = ?'); vals.push(patch.subscriptionStatus ?? null) }
    if ('stripeCustomerId' in patch) { sets.push('stripe_customer_id = ?'); vals.push(patch.stripeCustomerId ?? null) }
    if ('stripeSubscriptionId' in patch) { sets.push('stripe_subscription_id = ?'); vals.push(patch.stripeSubscriptionId ?? null) }
    if ('squareCustomerId' in patch) { sets.push('square_customer_id = ?'); vals.push(patch.squareCustomerId ?? null) }
    if ('squareSubscriptionId' in patch) { sets.push('square_subscription_id = ?'); vals.push(patch.squareSubscriptionId ?? null) }
    if (!sets.length) return
    const now = new Date().toISOString()
    await this.db
      .prepare(`UPDATE ${this.table} SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`)
      .bind(...vals, now, accountId)
      .run()
  }
}
