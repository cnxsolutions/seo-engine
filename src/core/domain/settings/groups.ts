// ─────────────────────────────────────────────────────────────────────────────
// The settings an operator changes from « Paramètres » instead of the server's
// .env — docs/cadrage.md L8, decisions 23 to 26.
//
// A setting belongs to a GROUP, and a group comes from ONE place: the screen if
// it was saved there, the server otherwise. Never a mix: a host typed on the
// screen with the password of the server's .env would send that password to a
// server nobody chose for it.
//
// Pure: no environment, no database, no crypto. lib/settings/ does the rest.
// ─────────────────────────────────────────────────────────────────────────────

export type SettingGroupId =
  | 'email'
  | 'openai'
  | 'anthropic'
  | 'serpapi'
  | 'google_oauth'
  | 'google_indexing'
  | 'prospection'
  | 'pagespeed'
  | 'prospection_email'

export type FieldKind = 'text' | 'email' | 'port' | 'boolean' | 'secret' | 'secret_json'

export interface SettingField {
  key: string
  kind: FieldKind
  /** Required for the group to work. A secret may instead be required by `requiredWith`. */
  required: boolean
  /** Required as soon as this other field has a value (an SMTP password, once a login is set). */
  requiredWith?: string
  /**
   * Where a secret goes. Changing one of these fields makes every secret of the
   * group to be typed again: a kept secret only ever travels to the destination
   * it was typed for.
   */
  destination?: boolean
}

export interface SettingGroup {
  id: SettingGroupId
  fields: readonly SettingField[]
}

export type SettingValue = string | number | boolean
export type SettingValues = Readonly<Record<string, SettingValue>>

export const SETTING_GROUPS: Readonly<Record<SettingGroupId, SettingGroup>> = {
  email: {
    id: 'email',
    fields: [
      { key: 'host', kind: 'text', required: true, destination: true },
      { key: 'port', kind: 'port', required: true, destination: true },
      { key: 'secure', kind: 'boolean', required: false, destination: true },
      { key: 'user', kind: 'text', required: false, destination: true },
      { key: 'password', kind: 'secret', required: false, requiredWith: 'user' },
      { key: 'from', kind: 'text', required: false },
      { key: 'operatorEmail', kind: 'email', required: false },
    ],
  },
  openai: { id: 'openai', fields: [{ key: 'apiKey', kind: 'secret', required: true }] },
  anthropic: { id: 'anthropic', fields: [{ key: 'apiKey', kind: 'secret', required: true }] },
  serpapi: { id: 'serpapi', fields: [{ key: 'apiKey', kind: 'secret', required: true }] },
  google_oauth: {
    id: 'google_oauth',
    fields: [
      { key: 'clientId', kind: 'text', required: true, destination: true },
      { key: 'clientSecret', kind: 'secret', required: true },
    ],
  },
  google_indexing: { id: 'google_indexing', fields: [{ key: 'credentials', kind: 'secret_json', required: true }] },
  // docs/cadrage-leads.md P1. `enabled` is the switch of § 4.6: unchecked, or
  // the group configured nowhere, and no prospecting task does anything.
  prospection: {
    id: 'prospection',
    fields: [
      { key: 'enabled', kind: 'boolean', required: false },
      { key: 'sireneKey', kind: 'secret', required: true },
      { key: 'priorityActivities', kind: 'text', required: false },
      { key: 'accountantDepartments', kind: 'text', required: false },
    ],
  },
  // docs/cadrage-leads.md § P9 (P9b): Google's test of the prospects' sites.
  pagespeed: { id: 'pagespeed', fields: [{ key: 'apiKey', kind: 'secret', required: true }] },
  // docs/cadrage-leads.md § 4.2, MAIL-5, MAIL-6 (P5): the Brevo SMTP of the
  // prospecting, apart from the clients' one — a key typed here never leaves
  // through the e-mail group, and revoking it stops only the prospecting. The
  // webhook secret is what Brevo presents when it reports a bounce or a
  // complaint: without it, nothing would pause the sending, so nothing sends.
  prospection_email: {
    id: 'prospection_email',
    fields: [
      { key: 'host', kind: 'text', required: true, destination: true },
      { key: 'port', kind: 'port', required: true, destination: true },
      { key: 'secure', kind: 'boolean', required: false, destination: true },
      { key: 'user', kind: 'text', required: true, destination: true },
      { key: 'password', kind: 'secret', required: true },
      { key: 'from', kind: 'text', required: false },
      // Who signs, and the number to call (P9c). Never in the code: the repository is public.
      { key: 'signatureName', kind: 'text', required: false },
      { key: 'signaturePhone', kind: 'text', required: false },
      { key: 'webhookSecret', kind: 'secret', required: true },
    ],
  },
}

export const SETTING_GROUP_IDS = Object.keys(SETTING_GROUPS) as SettingGroupId[]

export function isSettingGroupId(value: string): value is SettingGroupId {
  return Object.hasOwn(SETTING_GROUPS, value)
}

/**
 * A group whose secrets always go to the same service (OpenAI, Anthropic,
 * SerpApi, PageSpeed, Google's token endpoint): nothing typed on the screen can send them
 * elsewhere, so a check may use the server's secret as it stands.
 */
export function hasFixedDestination(id: SettingGroupId): boolean {
  return !SETTING_GROUPS[id].fields.some((field) => field.destination)
}

export function isSecret(field: SettingField): boolean {
  return field.kind === 'secret' || field.kind === 'secret_json'
}

/** A value that counts as given: not undefined, not an empty or blank string. `false` and `0` count. */
export function hasValue(value: SettingValue | undefined): value is SettingValue {
  return value !== undefined && !(typeof value === 'string' && value.trim() === '')
}

// ─── Where a group comes from ────────────────────────────────────────────────

export type SettingSource = 'screen' | 'server' | 'none'

export interface ResolvedGroup {
  id: SettingGroupId
  source: SettingSource
  values: SettingValues
  /** When the screen's values were last saved; null when they come from the server or nowhere. */
  updatedAt: string | null
  /** Saved on the screen but impossible to decrypt (the server's key changed): the server's values stand in. */
  unreadable: boolean
}

/**
 * The screen's values when there are some, the server's otherwise — the whole
 * group from one side (decision 25). A server group counts only when its
 * required fields are there: a lone SMTP_PORT is not an e-mail setting.
 */
export function resolveGroup(
  id: SettingGroupId,
  screen: { values: SettingValues; updatedAt: string } | null,
  server: SettingValues,
  unreadable = false,
): ResolvedGroup {
  if (screen) return { id, source: 'screen', values: screen.values, updatedAt: screen.updatedAt, unreadable: false }
  const complete = SETTING_GROUPS[id].fields.every((field) => !field.required || hasValue(server[field.key]))
  return complete
    ? { id, source: 'server', values: server, updatedAt: null, unreadable }
    : { id, source: 'none', values: {}, updatedAt: null, unreadable }
}

// ─── Saving: what a blank secret means ───────────────────────────────────────

export type SaveRefusal =
  | { code: 'missing'; field: string }
  | { code: 'secret_again'; field: string }

export type SaveResult = { ok: true; values: SettingValues } | { ok: false; refusal: SaveRefusal }

/**
 * The values to store, from what the operator typed and what the screen held.
 *
 * A secret left blank keeps the screen's previous one — only if every
 * destination field is unchanged. Otherwise it must be typed again: the
 * previous secret was typed for another server or another Google client, and
 * whoever holds the access password must not be able to redirect it.
 *
 * The server's .env is never a source of secrets here: a first save on the
 * screen types them all.
 */
export function prepareSave(id: SettingGroupId, previous: SettingValues | null, input: SettingValues): SaveResult {
  const group = SETTING_GROUPS[id]
  const destinationKept = previous !== null && group.fields
    .filter((field) => field.destination)
    .every((field) => sameValue(previous[field.key], input[field.key]))

  const values: Record<string, SettingValue> = {}
  for (const field of group.fields) {
    let value = input[field.key]
    if (isSecret(field) && !hasValue(value) && destinationKept && hasValue(previous?.[field.key])) {
      value = previous[field.key]
    }

    const needed = field.required || (field.requiredWith !== undefined && hasValue(input[field.requiredWith]))
    if (!hasValue(value)) {
      if (!needed) continue
      const retype = isSecret(field) && previous !== null && hasValue(previous[field.key])
      return { ok: false, refusal: { code: retype ? 'secret_again' : 'missing', field: field.key } }
    }
    values[field.key] = typeof value === 'string' ? value.trim() : value
  }
  return { ok: true, values }
}

function sameValue(a: SettingValue | undefined, b: SettingValue | undefined): boolean {
  const normal = (value: SettingValue | undefined) => (typeof value === 'string' ? value.trim() : value ?? '')
  return normal(a) === normal(b)
}

// ─── What the browser may see ────────────────────────────────────────────────

export type FieldView =
  | { key: string; kind: Exclude<FieldKind, 'secret' | 'secret_json'>; value: SettingValue | null }
  | { key: string; kind: 'secret' | 'secret_json'; set: boolean; hint: string | null }

export interface GroupView {
  id: SettingGroupId
  source: SettingSource
  updatedAt: string | null
  unreadable: boolean
  fields: FieldView[]
}

/** Below this length a secret is a password, and its last characters say too much. */
const HINT_MIN_LENGTH = 20

/**
 * The group as the screen shows it: plain values in clear, a secret only as
 * « set », with its last four characters when it is a long random key, or the
 * service account's address for Google's credentials. The secret itself never
 * leaves the server.
 */
export function describeGroup(resolved: ResolvedGroup): GroupView {
  const fields = SETTING_GROUPS[resolved.id].fields.map((field): FieldView => {
    const value = resolved.values[field.key]
    if (field.kind === 'secret' || field.kind === 'secret_json') {
      return { key: field.key, kind: field.kind, set: hasValue(value), hint: hasValue(value) ? secretHint(field.kind, String(value)) : null }
    }
    return { key: field.key, kind: field.kind, value: hasValue(value) ? value : null }
  })
  return { id: resolved.id, source: resolved.source, updatedAt: resolved.updatedAt, unreadable: resolved.unreadable, fields }
}

function secretHint(kind: 'secret' | 'secret_json', value: string): string | null {
  if (kind === 'secret_json') return serviceAccountEmail(value)
  const trimmed = value.trim()
  return trimmed.length >= HINT_MIN_LENGTH ? `…${trimmed.slice(-4)}` : null
}

// ─── Google's service account ────────────────────────────────────────────────

export interface ServiceAccount {
  client_email: string
  private_key: string
}

/** The service account JSON Google gives, or null when it is not one. */
export function parseServiceAccount(raw: string): ServiceAccount | null {
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccount>
    if (typeof parsed.client_email !== 'string' || typeof parsed.private_key !== 'string') return null
    if (!parsed.client_email.includes('@') || !parsed.private_key.includes('PRIVATE KEY')) return null
    return { client_email: parsed.client_email, private_key: parsed.private_key }
  } catch {
    return null
  }
}

function serviceAccountEmail(raw: string): string | null {
  return parseServiceAccount(raw)?.client_email ?? null
}
