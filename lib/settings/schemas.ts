// The shape of what « Paramètres » sends, per group (decision 10: zod for new
// routes). A secret may arrive blank: `prepareSave` (src/core/domain/settings)
// decides whether the previous one is kept. Anything else is checked here, so a
// bad value is refused when typed, not two minutes later by the scheduler.

import { z } from 'zod'
import { parseServiceAccount, type SettingGroupId, type SettingValues } from '@/src/core/domain/settings/groups'

/** A key or a secret: no inner space (a paste that took two lines), blank allowed. */
const token = z.string().trim().max(500).regex(/^\S*$/)
const optionalText = (max: number) => z.string().trim().max(max)

const HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$|^\d{1,3}(?:\.\d{1,3}){3}$|^::1$/i

const GROUP_INPUT: Readonly<Record<SettingGroupId, z.ZodType<SettingValues>>> = {
  email: z.object({
    host: z.string().trim().max(253).regex(HOST),
    port: z.number().int().min(1).max(65535),
    secure: z.boolean(),
    user: optionalText(254),
    password: z.string().max(500),
    from: optionalText(200).refine((value) => value === '' || /<[^<>\s]+@[^<>\s]+>$|^[^<>\s]+@[^<>\s]+$/.test(value)),
    operatorEmail: z.union([z.literal(''), z.string().trim().max(254).pipe(z.email())]),
  }),
  openai: z.object({ apiKey: token }),
  anthropic: z.object({ apiKey: token }),
  serpapi: z.object({ apiKey: token }),
  google_oauth: z.object({
    clientId: z.string().trim().max(200).regex(/^[\w.-]+\.apps\.googleusercontent\.com$/),
    clientSecret: token,
  }),
  google_indexing: z.object({
    credentials: z.string().max(10_000).refine((value) => value.trim() === '' || parseServiceAccount(value) !== null),
  }),
  prospection: z.object({ enabled: z.boolean(), sireneKey: token }),
}

export type ParsedInput = { ok: true; values: SettingValues } | { ok: false; field: string }

/** The values of one group, or the first field that is not what it should be. */
export function parseGroupInput(group: SettingGroupId, body: unknown): ParsedInput {
  const values = (body as { values?: unknown } | null)?.values
  const parsed = GROUP_INPUT[group].safeParse(values)
  if (parsed.success) return { ok: true, values: parsed.data }
  const field = parsed.error.issues[0]?.path[0]
  return { ok: false, field: typeof field === 'string' ? field : '' }
}
