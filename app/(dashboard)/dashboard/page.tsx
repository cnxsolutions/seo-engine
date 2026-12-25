// ─────────────────────────────────────────────────────────────────────────────
// L'accueil — ce qui se passe, et ce qu'il y a à faire (U2, docs/cadrage-ux.md)
//
// En dix secondes : l'outil écrit-il, et sinon pourquoi ; ce qui attend un geste
// de l'opérateur, un bouton par ligne ; où en est chaque campagne ; ce que les
// pages rapportent. Les règles vivent dans lib/home/state.ts, fonctions pures :
// cet écran ne fait que les montrer.
//
// Ce que l'outil a fabriqué, tous sites confondus, a sa page (./production).
// Les anciens liens mènent toujours quelque part (lib/home/old-links.ts).
// ─────────────────────────────────────────────────────────────────────────────

import { Globe } from 'lucide-react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { listDashboardSites } from '@/app/api/dashboard/metrics'
import { Button, EmptyState, Notice, StatusBadge, formatMetric } from '@/components/ui'
import { oldHomeLink } from '@/lib/home/old-links'
import { readHome } from '@/lib/home/read'
import { CAMPAIGN_STEPS, campaignState, headline, inOrder, nextEvent, nextSearch, subjectsHref, todoList, type CampaignState, type HomeCampaign, type HomeFacts, type Todo } from '@/lib/home/state'
import { readMethodReport } from '@/lib/keywords/campaign-store'
import { longDay } from '@/lib/keywords/labels'
import { parisTime } from '@/src/core/domain/keywords/queue'
import { TodoButton } from './TodoButton'
import './home.css'

export const dynamic = 'force-dynamic'

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const target = await oldHomeLink(await searchParams, async () => (await listDashboardSites()).map((site) => site.id))
  if (target) redirect(target)

  return (
    <div className="home">
      <Suspense fallback={<Loading label="Lecture de vos campagnes…" />}>
        <Today />
      </Suspense>
      <Suspense fallback={<Loading label="Lecture des résultats…" />}>
        <Results />
      </Suspense>
    </div>
  )
}

const Loading = ({ label }: { label: string }) => <p className="meta" role="status">{label}</p>

async function Today() {
  const facts = await readHome().catch((error: unknown): HomeFacts | null => {
    console.error('[accueil] lecture impossible :', error instanceof Error ? error.message : error)
    return null
  })
  if (!facts) {
    return (
      <>
        <h1 className="sr-only">Accueil</h1>
        <EmptyState
          variant="error"
          title="Accueil illisible"
          description="Vos campagnes n’ont pas pu être lues : impossible de dire ce qui se passe, ni ce qu’il y a à faire. Réessayez dans un instant."
          action={{ label: 'Réessayer', href: '/dashboard' }}
        />
      </>
    )
  }
  if (facts.sites.length === 0) {
    return (
      <>
        <h1 className="sr-only">Accueil</h1>
        <EmptyState
          icon={Globe}
          title="Aucun site actif"
          description="Tout part d’un site : ses campagnes, ses pages et ses résultats se liront ici."
          action={{ label: 'Ajouter un site', href: '/sites/new' }}
        />
        <DisabledSites sites={facts.disabled} />
      </>
    )
  }

  const now = new Date()
  const { title, body } = headline(facts.campaigns, now)
  return (
    <>
      <header className="home-headline">
        <p className="home-headline__day">{longDay(parisTime(now).day)}</p>
        <h1 className="home-headline__title">{title}</h1>
        <p className="home-headline__body">{body}</p>
      </header>
      <Todos todos={todoList(facts)} next={nextEvent(facts.campaigns, now)} />
      <Campaigns campaigns={facts.campaigns} now={now} />
      <DisabledSites sites={facts.disabled} />
    </>
  )
}

// ─── À faire ─────────────────────────────────────────────────────────────────

function Todos({ todos, next }: { todos: readonly Todo[]; next: string | null }) {
  return (
    <section className="home-section" aria-labelledby="home-todo">
      <h2 id="home-todo" className="home-section__title">À faire</h2>
      {todos.length === 0 ? (
        <div className="panel home-todo-empty">
          <p className="home-row__title">Rien à faire pour l’instant</p>
          {next && <p className="home-row__text">{next}</p>}
        </div>
      ) : (
        <ul className="panel home-list">
          {todos.map(({ id, title, body, action }, index) => (
            <li key={id} className="home-row">
              <div className="home-row__main">
                <h3 className="home-row__title">{title}</h3>
                <p className="home-row__text">{body}</p>
              </div>
              <TodoButton action={action} about={title} primary={index === 0} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// ─── Où en sont les campagnes ────────────────────────────────────────────────

function Campaigns({ campaigns, now }: { campaigns: readonly HomeCampaign[]; now: Date }) {
  const search = nextSearch(campaigns, now)
  return (
    <section className="home-section" aria-labelledby="home-campaigns">
      <div className="home-section__head">
        <h2 id="home-campaigns" className="home-section__title">Où en sont vos campagnes</h2>
        {search && <p className="home-section__aside">{search}</p>}
      </div>
      {campaigns.length === 0 ? (
        <EmptyState
          title="Aucune campagne"
          description="Une campagne dit ce que vend l’entreprise, où, et à quel rythme écrire. La recherche de mots-clés part de là."
          action={{ label: 'Créer une campagne', href: '/strategy/new' }}
        />
      ) : (
        <ul className="panel home-list">
          {inOrder(campaigns).map((campaign) => <CampaignRow key={campaign.id} campaign={campaign} state={campaignState(campaign, now)} />)}
        </ul>
      )}
    </section>
  )
}

function CampaignRow({ campaign: { id, name, site, active }, state }: { campaign: HomeCampaign; state: CampaignState }) {
  return (
    <li className="home-row home-campaign">
      <div className="home-campaign__name">
        <h3 className="home-row__title"><Link href={subjectsHref(site.id, id)}>{name}</Link></h3>
        <p className="home-row__text home-campaign__site">
          <span>{site.name}</span>
          <StatusBadge status={active ? 'active' : 'inactive'} label={active ? 'Active' : 'En pause'} />
        </p>
      </div>
      <Steps state={state} />
      <div className="home-campaign__state">
        <p className="home-campaign__title">{state.title}</p>
        {state.detail && <p className="home-row__text">{state.detail}</p>}
      </div>
    </li>
  )
}

/** On a phone five labels do not fit: the bars stay, the current step is said in words. */
function Steps({ state }: { state: CampaignState }) {
  const current = CAMPAIGN_STEPS.findIndex(({ id }) => id === state.step)
  return (
    <div className="home-steps">
      <ol className="home-steps__bars" aria-hidden="true">
        {CAMPAIGN_STEPS.map(({ id, label }, index) => {
          const tone = index < current ? 'done' : index > current ? 'later' : state.yours ? 'yours' : 'current'
          return <li key={id} className={`home-step home-step--${tone}`}><span className="home-step__label">{label}</span></li>
        })}
      </ol>
      <p className="home-steps__words">Étape {current + 1} sur {CAMPAIGN_STEPS.length} : {CAMPAIGN_STEPS[current].label.toLowerCase()}</p>
    </div>
  )
}

// ─── Les sites désactivés ────────────────────────────────────────────────────

/** In no menu, since nothing happens there: this is where one is found again. */
function DisabledSites({ sites }: { sites: HomeFacts['disabled'] }) {
  if (sites.length === 0) return null
  return (
    <section className="home-section" aria-labelledby="home-disabled">
      <h2 id="home-disabled" className="home-section__title">Sites désactivés</h2>
      <ul className="panel home-list">
        {sites.map(({ id, name }) => (
          <li key={id} className="home-row">
            <div className="home-row__main">
              <h3 className="home-row__title">{name}</h3>
              <p className="home-row__text">L’outil n’y écrit et n’y publie plus rien.</p>
            </div>
            <Button variant="secondary" href={`/sites/${id}/reglages#site`} ariaLabel={`Ouvrir les réglages : ${name}`} className="home-row__button">Ouvrir les réglages</Button>
          </li>
        ))}
      </ul>
    </section>
  )
}

// ─── Ce que les pages rapportent ─────────────────────────────────────────────

async function Results() {
  const report = await readMethodReport().catch((error: unknown) => {
    console.error('[accueil] résultats :', error instanceof Error ? error.message : error)
    return null
  })
  if (!report) return <Notice tone="critical" title="Résultats illisibles" body="Les mesures n’ont pas pu être lues. Rechargez la page dans un instant." />

  const total = (figure: 'published' | 'measured' | 'impressions' | 'clicks') => report.before[figure] + report.after[figure]
  const [online, measured, impressions, clicks] = [total('published'), total('measured'), total('impressions'), total('clicks')]
  return (
    <section className="home-results" aria-labelledby="home-results">
      <div className="home-section__head">
        <h2 id="home-results" className="home-results__title">Ce que vos pages rapportent</h2>
        <Link href="/dashboard/production" className="home-results__link">Voir le détail</Link>
      </div>
      <dl className="home-figures">
        <Figure value={formatMetric(online)} label={`page${online > 1 ? 's' : ''} en ligne`} />
        <Figure value={measured > 0 ? formatMetric(impressions) : '—'} label={`affichage${impressions > 1 ? 's' : ''} dans Google`} />
        <Figure value={measured > 0 ? formatMetric(clicks) : '—'} label={`clic${clicks > 1 ? 's' : ''}`} />
      </dl>
      <p className="home-results__note">
        {measured > 0
          ? `Affichages et clics des 30 premiers jours ${measured > 1 ? `des ${formatMetric(measured)} pages en ligne` : 'de la seule page en ligne'} depuis au moins un mois.`
          : 'Affichages et clics se comptent quand une page a 30 jours : aucune ne les a encore.'}
      </p>
    </section>
  )
}

const Figure = ({ value, label }: { value: string; label: string }) => (
  <div className="home-figure">
    <dt className="home-figure__label">{label}</dt>
    <dd className="home-figure__value">{value}</dd>
  </div>
)
