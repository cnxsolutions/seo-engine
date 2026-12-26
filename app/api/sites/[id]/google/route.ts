import { NextRequest, NextResponse } from 'next/server'
import { getGoogleConnection, deleteGoogleConnection, upsertGoogleConnection } from '@/lib/google/client'
import { listProperties } from '@/lib/google/gsc'
import { syncGscData } from '@/lib/google/sync'
import { getAuthenticatedClient } from '@/lib/google/client'

export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const connection = await getGoogleConnection(id)

  if (!connection) {
    return NextResponse.json({ connected: false })
  }

  return NextResponse.json({
    connected: true,
    email: connection.google_email,
    gsc_site_url: connection.gsc_site_url,
  })
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const body = await req.json()
  const { action } = body

  try {
    if (action === 'sync') {
      return NextResponse.json({ success: true, gsc: await syncGscData(id) })
    }

    if (action === 'disconnect') {
      await deleteGoogleConnection(id)
      return NextResponse.json({ success: true })
    }

    if (action === 'list_properties') {
      const { fetch: googleFetch } = await getAuthenticatedClient(id)
      const properties = await listProperties(googleFetch)
      return NextResponse.json({ properties })
    }

    if (action === 'configure') {
      await upsertGoogleConnection(id, { gsc_site_url: body.gsc_site_url || null })
      // Initial sync after configuration
      if (body.gsc_site_url) await syncGscData(id)
      return NextResponse.json({ success: true })
    }

    return NextResponse.json({ error: 'Action inconnue' }, { status: 400 })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Erreur Google API' },
      { status: 500 }
    )
  }
}

/**
 * Same effect as `POST { action: 'disconnect' }`, kept because the site page
 * now drives the connection's life cycle with verbs rather than an action
 * field. Only the stored tokens go: the Google account itself keeps the grant
 * until the owner revokes it from their Google settings, and the figures already
 * read stay in the base (they are history, not a credential).
 */
export async function DELETE(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const connection = await getGoogleConnection(id)
    if (!connection) {
      return NextResponse.json({ error: 'Aucune connexion Google pour ce site' }, { status: 404 })
    }

    await deleteGoogleConnection(id)
    return NextResponse.json({ success: true })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Erreur Google API' },
      { status: 500 }
    )
  }
}
