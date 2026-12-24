/**
 * org.ts — Shared organization, plan tier, and scoped API key seam (MIT).
 * Reusable across OpenTix, Studio, Logistics, Run-of-Show, Photobooth, Song Appeal, and Toolbox.
 */

export type PlanId = 'free' | 'starter' | 'pro'

export type ApiKeyKind = 'publishable' | 'secret' | 'door'

export type ApiScope =
  | 'events:read'
  | 'events:write'
  | 'orders:read'
  | 'orders:write'
  | 'door:scan'
  | 'webhooks:write'

export interface Org {
  id: string
  slug: string
  name: string
  plan: PlanId
  serialPrefix: string
  websiteUrl: string | null
  accentColor: string
  timezone: string
  syndicatePublic: boolean
  platformFeeBps: number
  createdAt: string
  updatedAt: string
}

export interface PlanLimits {
  id: PlanId
  label: string
  monthlyPaidTicketCap: number | null // null = unlimited
  customDomain: boolean
  removeBranding: boolean
  webhooks: boolean
}

export const PLAN_LIMITS: Record<PlanId, PlanLimits> = {
  free: {
    id: 'free',
    label: 'Free',
    monthlyPaidTicketCap: 100,
    customDomain: false,
    removeBranding: false,
    webhooks: true,
  },
  starter: {
    id: 'starter',
    label: 'Starter',
    monthlyPaidTicketCap: 2500,
    customDomain: false,
    removeBranding: true,
    webhooks: true,
  },
  pro: {
    id: 'pro',
    label: 'Pro',
    monthlyPaidTicketCap: null,
    customDomain: true,
    removeBranding: true,
    webhooks: true,
  },
}

export const DEFAULT_SCOPES: Record<ApiKeyKind, ApiScope[]> = {
  publishable: ['events:read'],
  door: ['events:read', 'door:scan'],
  secret: ['events:read', 'events:write', 'orders:read', 'orders:write', 'door:scan', 'webhooks:write'],
}

export function isPlanId(v: unknown): v is PlanId {
  return v === 'free' || v === 'starter' || v === 'pro'
}

export function cleanSlug(raw: unknown): string {
  return String(raw ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
}

export function cleanSerialPrefix(raw: unknown): string {
  const s = String(raw ?? 'TIX').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
  return s.length >= 2 ? s : 'TIX'
}

export function cleanAccentColor(raw: unknown): string {
  const s = String(raw ?? '').trim()
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s) ? s : '#111827'
}

export function randomHex(bytes = 16): string {
  const buf = new Uint8Array(bytes)
  crypto.getRandomValues(buf)
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export async function mintApiKey(kind: ApiKeyKind): Promise<{
  rawKey: string
  prefix: string
  keyHash: string
  scopes: ApiScope[]
}> {
  const tag = kind === 'publishable' ? 'pk_live_' : kind === 'door' ? 'dk_live_' : 'sk_live_'
  const rawKey = tag + randomHex(20)
  return {
    rawKey,
    prefix: rawKey.slice(0, 14),
    keyHash: await sha256Hex(rawKey),
    scopes: [...DEFAULT_SCOPES[kind]],
  }
}

export function hasScope(scopes: readonly string[], needed: ApiScope): boolean {
  return scopes.includes(needed)
}

export * from './org-link.ts'
