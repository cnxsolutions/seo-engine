import { NextResponse, type NextRequest } from 'next/server'
import { SETTINGS_TEXT } from '@/lib/settings/labels'
import { revertGroup, saveGroup, type SettingsOutcome } from '@/lib/settings/service'
import { isSettingGroupId } from '@/src/core/domain/settings/groups'

/**
 * PUT    /api/parametres/[group] — saves a group of « Paramètres » (encrypted,
 *        lib/settings/service.ts); the engine uses it from the next call.
 * DELETE /api/parametres/[group] — forgets it: the server's .env applies again.
 *
 * Behind the Basic gate and its cross-site refusal (proxy.ts), like every
 * operator route. The answer never carries a secret: only the group as the
 * screen shows it (`describeGroup`).
 */
type Context = { params: Promise<{ group: string }> }

function answer(outcome: SettingsOutcome): NextResponse {
  return outcome.ok
    ? NextResponse.json({ group: outcome.view })
    : NextResponse.json({ error: outcome.message, field: outcome.field ?? null }, { status: outcome.status })
}

function failure(action: string, error: unknown): NextResponse {
  console.error(`[settings] ${action} :`, error instanceof Error ? error.message : error)
  return NextResponse.json({ error: SETTINGS_TEXT.failed }, { status: 500 })
}

export async function PUT(req: NextRequest, { params }: Context) {
  const { group } = await params
  if (!isSettingGroupId(group)) return NextResponse.json({ error: SETTINGS_TEXT.unknownGroup }, { status: 404 })
  const body: unknown = await req.json().catch(() => null)
  try {
    return answer(await saveGroup(group, body))
  } catch (error) {
    return failure(`enregistrement de « ${group} »`, error)
  }
}

export async function DELETE(_req: NextRequest, { params }: Context) {
  const { group } = await params
  if (!isSettingGroupId(group)) return NextResponse.json({ error: SETTINGS_TEXT.unknownGroup }, { status: 404 })
  try {
    return answer(await revertGroup(group))
  } catch (error) {
    return failure(`retour au serveur de « ${group} »`, error)
  }
}
