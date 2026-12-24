/**
 * access-codes.ts — Zero-account, expiring, revocable scoped access codes (MIT).
 * Lets door staff, talent, venues, booth attendants, screens, printers, and partners
 * reach their single surface without creating a SaaS account.
 */

import { sha256Hex } from '../org/org.ts'

export type AccessCodeRole = 'door' | 'talent' | 'venue' | 'booth' | 'screen' | 'printer' | 'partner'

export const ACCESS_CODE_ROLES: readonly AccessCodeRole[] = [
  'door',
  'talent',
  'venue',
  'booth',
  'screen',
  'printer',
  'partner',
]

export interface AccessCodeRecord {
  id: string
  orgId: string
  codeHash: string
  role: AccessCodeRole
  surface?: string | null
  label?: string | null
  subjectRef?: string | null
  expiresAt?: string | null
  revokedAt?: string | null
  lastUsedAt?: string | null
  createdAt: string
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function normalizeAccessCode(raw: unknown): string {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '').trim()
}

export function generateAccessCode(prefix = 'CODE', groups = 2, groupLen = 4): string {
  const cleanPrefix = String(prefix || 'CODE').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'CODE'
  const total = Math.max(1, groups) * Math.max(3, groupLen)
  const buf = new Uint8Array(total)
  crypto.getRandomValues(buf)
  const parts: string[] = []
  let idx = 0
  for (let g = 0; g < groups; g++) {
    let s = ''
    for (let i = 0; i < groupLen; i++) s += ALPHABET[buf[idx++] % ALPHABET.length]
    parts.push(s)
  }
  return `${cleanPrefix}-${parts.join('-')}`
}

export async function hashAccessCode(rawCode: string): Promise<string> {
  return sha256Hex('access-code:v1:' + normalizeAccessCode(rawCode))
}

export function isAccessCodeRole(v: unknown): v is AccessCodeRole {
  return (ACCESS_CODE_ROLES as readonly string[]).includes(String(v || '').toLowerCase())
}

export function isAccessCodeActive(record: Pick<AccessCodeRecord, 'revokedAt' | 'expiresAt'> | null, nowMs = Date.now()): boolean {
  if (!record) return false
  if (record.revokedAt) return false
  if (record.expiresAt) {
    const exp = Date.parse(record.expiresAt)
    if (Number.isFinite(exp) && nowMs > exp) return false
  }
  return true
}

export function accessCodeAllowed(
  record: Pick<AccessCodeRecord, 'role' | 'surface' | 'revokedAt' | 'expiresAt'> | null,
  requiredRole: AccessCodeRole,
  surface?: string,
  nowMs = Date.now(),
): boolean {
  if (!record || !isAccessCodeActive(record, nowMs)) return false
  if (record.role !== requiredRole) return false
  if (surface && record.surface && record.surface !== '*' && record.surface !== surface) return false
  return true
}

export function renderAccessCodesSchema(opts: { tablePrefix: string }): string {
  const p = opts.tablePrefix
  return [
    `CREATE TABLE IF NOT EXISTS ${p}access_codes (`,
    `  id TEXT PRIMARY KEY,`,
    `  org_id TEXT NOT NULL,`,
    `  code_hash TEXT NOT NULL UNIQUE,`,
    `  role TEXT NOT NULL,`,
    `  surface TEXT,`,
    `  label TEXT NOT NULL DEFAULT '',`,
    `  subject_ref TEXT,`,
    `  expires_at TEXT,`,
    `  revoked_at TEXT,`,
    `  last_used_at TEXT,`,
    `  created_at TEXT NOT NULL DEFAULT (datetime('now'))`,
    `);`,
    `CREATE INDEX IF NOT EXISTS idx_${p}access_codes_org ON ${p}access_codes(org_id);`,
    `CREATE INDEX IF NOT EXISTS idx_${p}access_codes_hash ON ${p}access_codes(code_hash);`,
  ].join('\n') + '\n'
}
