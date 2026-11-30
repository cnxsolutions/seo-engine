// ─────────────────────────────────────────────────────────────────────────────
// Paramètres — the accounts and keys the engine uses (docs/cadrage.md L8)
// ─────────────────────────────────────────────────────────────────────────────
//
// One card per group: e-mails, OpenAI, Anthropic, SerpApi, Google sign-in,
// Google indexing. Each says where its values come from (this screen, the
// server, nowhere), saves, checks against the real service, and goes back to
// the server's values. Secrets never reach the browser (lib/settings/service.ts).

import { SlidersHorizontal } from 'lucide-react'
import { Notice, PageHeader } from '@/components/ui'
import { SETTINGS_TEXT } from '@/lib/settings/labels'
import { readSettingsScreen } from '@/lib/settings/service'
import { SettingsGroupCard } from './SettingsGroupCard'
import './parametres.css'

export const dynamic = 'force-dynamic'

export default async function SettingsPage() {
  const screen = await readSettingsScreen()

  return (
    <div>
      <PageHeader icon={SlidersHorizontal} badge={SETTINGS_TEXT.pageBadge} title={SETTINGS_TEXT.pageTitle} subtitle={SETTINGS_TEXT.pageSubtitle} />

      {!screen.canSave && <Notice tone="warning" title="Enregistrement fermé" body={SETTINGS_TEXT.closed} />}

      <div className="settings-groups">
        {screen.groups.map((group) => (
          <SettingsGroupCard
            key={group.id}
            group={group}
            canSave={screen.canSave}
            redirectUri={group.id === 'google_oauth' ? screen.googleRedirectUri : null}
          />
        ))}
      </div>

      <p className="meta settings-kept">{SETTINGS_TEXT.keptOnServer}</p>
    </div>
  )
}
