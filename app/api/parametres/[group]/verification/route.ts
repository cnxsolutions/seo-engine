import { NextResponse, type NextRequest } from 'next/server'
import { clientIp } from '@/lib/client-ip'
import { createRateLimiter } from '@/lib/rate-limit'
import { hasCheck, runCheck, SETTINGS_CHECKS } from '@/lib/settings/checks'
import { SETTINGS_TEXT } from '@/lib/settings/labels'
import { candidateValues } from '@/lib/settings/service'
import { isSettingGroupId } from '@/src/core/domain/settings/groups'

const checks = createRateLimiter(SETTINGS_CHECKS)

/**
 * POST /api/parametres/[group]/verification — tries the values typed on the
 * screen against the real service (lib/settings/checks.ts), without saving
 * them. A secret left blank is the one saved for the same destination, under
 * the same rule as a save — or, for a key that only ever goes to its own
 * service, the server's (`candidateValues`, purpose `check`).
 *
 * Rate-limited: every check calls a paid or limited service.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ group: string }> }) {
  const { group } = await params
  if (!isSettingGroupId(group) || !hasCheck(group)) {
    return NextResponse.json({ error: SETTINGS_TEXT.unknownGroup }, { status: 404 })
  }

  const verdict = checks.hit(`ip:${clientIp(req.headers)}`)
  if (!verdict.allowed) {
    return NextResponse.json({ error: SETTINGS_TEXT.tooMany }, { status: 429, headers: { 'Retry-After': String(verdict.retryAfterSeconds) } })
  }

  const body: unknown = await req.json().catch(() => null)
  try {
    const candidate = await candidateValues(group, body, undefined, 'check')
    if (!candidate.ok) return NextResponse.json({ error: candidate.message, field: candidate.field ?? null }, { status: candidate.status })
    return NextResponse.json(await runCheck(group, candidate.values))
  } catch (error) {
    console.error(`[settings] vérification de « ${group} » :`, error instanceof Error ? error.message : error)
    return NextResponse.json({ error: SETTINGS_TEXT.failed }, { status: 500 })
  }
}
