// ─────────────────────────────────────────────────────────────────────────────
// POST /api/schema/extract/[siteId] — vérifie un site WordPress et garde la réponse
//
// Deux questions, posées avec les identifiants enregistrés : ce compte peut-il
// publier, et quelle extension portera le titre et la description (la même
// détection que la publication, lib/publishing/wordpress/describe.ts) ; puis les
// contenus du site. Les Réglages lisent la réponse gardée (lib/sites/model.ts).
// ─────────────────────────────────────────────────────────────────────────────

import { NextRequest, NextResponse } from 'next/server'
import { getSiteById, updateSite } from '@/lib/db'
import { diagnose } from '@/lib/publishing/wordpress/describe'
import type { WordPressPublishing } from '@/lib/sites/model'
import type { Site } from '@/lib/types'
import { createWordPressExtractor, WordPressApiError } from '@/src/adapters/extractors/wordpress/WordPressExtractor'
import { createFederatedSite } from '@/src/core/domain/entities'
import type { ContentSchema, ContentType, FederatedSite } from '@/src/core/domain/entities'

// ─── Response DTOs ────────────────────────────────────────────────────────────

interface FieldDto {
  key: string
  label: string
  type: string
  required: boolean
  description?: string
  options?: string[]
  isAcf: boolean
}

interface ContentTypeDto {
  key: string
  label: string
  fieldCount: number
  requiredCount: number
  fields: FieldDto[]
  taxonomies: Array<{ key: string; label: string; hierarchical: boolean }>
}

interface SchemaDto {
  name: string
  label: string
  extractedAt: string
  publishing: WordPressPublishing
  contentTypes: ContentTypeDto[]
}

// ─── POST /api/schema/extract/[siteId] ───────────────────────────────────────

export async function POST(_req: NextRequest, context: { params: Promise<{ siteId: string }> }) {
  try {
    const { siteId } = await context.params
    const check = requireWordPressSite(await getSiteById(siteId))
    if (!check.ok) return check.response
    const { site } = check

    // The account first: a site that refuses it has nothing else to say.
    const diagnosis = await diagnose({ siteUrl: site.url, username: site.wp_username ?? '', appPassword: site.wp_app_password ?? '' })
    if (!diagnosis.ok || !diagnosis.dialect) throw new RemoteSiteError(diagnosis.message)

    const publishing: WordPressPublishing = { seo: diagnosis.dialect, canPublish: diagnosis.canPublish === true }
    const federated = toFederatedSite(site)
    const contents = await createWordPressExtractor(federated).extract(federated)
    await updateSite(site.id, {
      cms_schema: toSchemaDto(contents, publishing),
      cms_schema_read_at: new Date().toISOString(),
    } as Parameters<typeof updateSite>[1])
    return NextResponse.json({ success: true })
  } catch (error) {
    return errorResponse(error)
  }
}

// ─── Extraction ───────────────────────────────────────────────────────────────

/** Erreur imputable au site distant, pas au moteur : remontée en 502. */
class RemoteSiteError extends Error {}

function toFederatedSite(site: Site): FederatedSite {
  return createFederatedSite({
    id: site.id,
    name: site.name,
    type: 'wordpress',
    url: site.url,
    credentials: {
      wpUsername: site.wp_username,
      wpAppPassword: site.wp_app_password,
    },
    isActive: site.is_active,
    createdAt: new Date(site.created_at),
    updatedAt: new Date(site.updated_at),
  })
}

// ─── Guards & Mapping ─────────────────────────────────────────────────────────

type SiteCheck = { ok: true; site: Site } | { ok: false; response: NextResponse }

function requireWordPressSite(site: Site | null): SiteCheck {
  if (!site) {
    return { ok: false, response: NextResponse.json({ error: 'Site introuvable' }, { status: 404 }) }
  }

  if (site.type !== 'wordpress') {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Cette vérification est réservée aux sites WordPress' },
        { status: 400 }
      ),
    }
  }

  if (!site.wp_username || !site.wp_app_password) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Identifiants WordPress manquants sur ce site' },
        { status: 400 }
      ),
    }
  }

  return { ok: true, site }
}

function toSchemaDto(schema: ContentSchema, publishing: WordPressPublishing): SchemaDto {
  return {
    name: schema.name,
    label: schema.label,
    extractedAt: schema.extractedAt.toISOString(),
    publishing,
    contentTypes: schema.contentTypes.map(toContentTypeDto),
  }
}

function toContentTypeDto(contentType: ContentType): ContentTypeDto {
  const fields: FieldDto[] = contentType.fields.map((field) => ({
    key: field.key,
    label: field.label,
    type: field.type,
    required: field.required,
    description: field.description,
    options: field.config?.options,
    isAcf: !!field.acfConfig,
  }))

  return {
    key: contentType.key,
    label: contentType.label,
    fieldCount: fields.length,
    requiredCount: fields.filter((field) => field.required).length,
    fields,
    taxonomies: (contentType.taxonomies ?? []).map((taxonomy) => ({
      key: taxonomy.key,
      label: taxonomy.label,
      hierarchical: taxonomy.hierarchical,
    })),
  }
}

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : 'Vérification impossible'
  const isRemote = error instanceof RemoteSiteError || error instanceof WordPressApiError
  const status = isRemote ? 502 : 500

  console.error('[api/schema/extract]', message)
  return NextResponse.json({ error: message }, { status })
}
