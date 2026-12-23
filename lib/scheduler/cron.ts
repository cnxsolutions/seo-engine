// ─────────────────────────────────────────────────────────────────────────────
// Enhanced CRON Scheduler
// SEO Engine - Production-grade job scheduler: atomic claims, bounded catch-up,
//              across-tick retries, stale-slot recovery, logs
// ─────────────────────────────────────────────────────────────────────────────

import cron from 'node-cron'
import { createServiceClient } from '@/lib/supabase'
import { generateSeoPage, type GeneratedSeoPage, type PageTypeGenerateOptions } from '@/lib/ai/page-types'
import { reviseMissingSections } from '@/lib/ai/section-revision'
import { createGeneration, getPlanItemBrief, listDueCampaigns, listPendingPublishGenerations, updateCampaignSchedule, updateGeneration } from '@/lib/db'
import { loadSiteInventory, nearestExistingEntries } from '@/lib/existing/inventory'
import { runGbpPostNow } from '@/lib/gbp/posts/run'
import {
  decideGbpSlotOutcome,
  gbpPostsBySlot,
  gbpWeeklyCapReached,
  planDueGbpPostSlots,
  type GbpSlotPatch,
} from '@/lib/gbp/posts/schedule'
import { probeSlugFree } from '@/lib/existing/probe'
import { NO_WAIT, promoteToProduction } from '@/lib/publishers/promote'
import { MAX_PROMPT_NEIGHBOURS } from '@/lib/existing/prompt-block'
import { reserveSlug } from '@/lib/existing/reservation'
import { blindInventory, type SiteInventory } from '@/src/core/domain/existing/inventory'
import { getGoogleContext } from '@/lib/google/context'
import { getValidatedOffer } from '@/lib/offer/repository'
import { syncAllGbp, syncAllGsc } from '@/lib/google/sync'
import { checkAllSitesIndexing } from '@/lib/indexing/check'
import { requestIndexingForAllSites } from '@/lib/indexing/request'
import { buildReadyResearches } from '@/lib/keywords/campaign-research'
import { processKeywordResearchQueue } from '@/lib/keywords/research-queue'
import {
  countHtmlWords,
  markGenerationRejected,
  persistDuplicateVerdict,
  runPostGenerationPipeline,
  runPrePublishGate,
  type PipelineReport,
} from '@/lib/pipeline'
import { isRegenerable } from '@/lib/pipeline/regeneration'
import { KEPT_REASON_LABELS, replaceTakenSubject, subjectTakenBeforeWriting, type ReplacementOutcome } from '@/lib/planning/replacement'
import { SUBJECT_TAKEN_CODES, subjectTakenCodes, type TakenSubject } from '@/lib/planning/replacement-subject'
import { planTargetedRevision } from '@/lib/pipeline/targeted-revision'
import { publishPage } from '@/lib/publishing/publish'
import type { PublishOutcome } from '@/lib/publishing/outcome'
import { checkCycleCompletion } from './cycle-manager'
import { analyzeReceivedRequests } from '@/lib/keyword-requests/analyze'
import { placeRequestedByOperator } from '@/lib/keyword-requests/placement'
import { followProduction } from '@/lib/keyword-requests/progress'
import { sendDueEmails } from '@/lib/email/send-due'
import { collectCreations } from '@/lib/leads/collect'
import { collectDomains } from '@/lib/leads/collect-domains'
import { reviewCompanies } from '@/lib/leads/review'
import { qualifyProspects } from '@/lib/leads/qualify'
import { buildAudits } from '@/lib/leads/audits'
import { prepareMessages, sendProspectEmails } from '@/lib/leads/send'
import { purgeProspects } from '@/lib/leads/tracking'
import {
  claimEditorialSlot,
  claimGenerationForPublishing,
  computeNextRunAt,
  failEditorialSlot,
  getGenerationOutcomes,
  listDueEditorialSlots,
  listStaleGeneratingSlots,
  listStalePublishingGenerations,
  minutesSinceLocalMidnight,
  planItemActionKind,
  releaseEditorialSlot,
  scheduleTimeToMinutes,
  todayLocalDate,
  updateEditorialSlot,
} from './editorial'
import { failedRunUpdate } from './failed-run'
import { NEW_PAGE_TYPE, type Campaign, type EditorialSlot, type PageType, type PlanItemBrief, type Generation, type Site } from '@/lib/types'
import type { GeneratedPage } from '@/lib/ai/openai'
import { resolveTargetCity, targetCommunes } from '@/lib/geo/scope'
import { readSearchResearch } from '@/lib/serp/research'
import type { SearchResearch } from '@/src/core/domain/serp/research'
import { formOfResearch } from '@/src/core/domain/serp/form'
import { resolveCityDepartment } from '@/lib/geo/departments'

// ─── Scheduler State ───────────────────────────────────────────────────────────────

let schedulerStarted = false
const runningJobs = new Map<string, { startTime: number; pid: string }>()

/** « Demander l'indexation » never starts at the same minute two days running. */
const INDEX_REQUEST_JITTER_MS = 20 * 60 * 1000

// ─── Job Configuration ───────────────────────────────────────────────────────────

interface JobConfig {
  /**
   * Attempts allowed per subject, spent ACROSS ticks — not a retry loop.
   * Only the editorial job counts them (`editorial_calendar.attempt_count`); the
   * other jobs are naturally re-queued by their own state and run once per tick.
   */
  maxAttempts: number
  timeoutMs: number
  concurrency: number
}

const JOB_CONFIGS: Record<string, JobConfig> = {
  // The editorial and campaign timeouts are generous on purpose: giving up on a
  // live generation is precisely what used to produce duplicates.
  //
  // 15 minutes, because one run is now up to THREE generations. Since
  // 2026-10-17 `runCampaignNow` regenerates a page the gate refused, twice at
  // most (MAX_REGENERATIONS), before parking it for a human. One generation with
  // RAG context and gpt-5.5 takes 1 to 3 minutes, plus a few seconds of pipeline:
  // three attempts fit in ~10 minutes, and 15 leaves room for a slow provider
  // without the scheduler walking away from a run that is about to succeed.
  // STALE_GENERATING_MINUTES below must stay above this figure.
  editorial: { maxAttempts: 3, timeoutMs: 900000, concurrency: 2 },
  publish: { maxAttempts: 1, timeoutMs: 60000, concurrency: 3 },
  campaign: { maxAttempts: 1, timeoutMs: 900000, concurrency: 1 },
  gscSync: { maxAttempts: 1, timeoutMs: 300000, concurrency: 1 },
  gbpSync: { maxAttempts: 1, timeoutMs: 300000, concurrency: 1 },
}

// ─── Catch-up Budget ─────────────────────────────────────────────────────────────
//
// After an outage every missed slot is due at once. Each one is a full LLM page
// (thousands of tokens, minutes of work), so an unbounded burst is both the most
// expensive thing this process can do and the fastest way to hit a provider rate
// limit. The main tick runs every 15 min, so a cap of 10 still drains 40 slots
// per hour — fast enough to catch up on a day of downtime in an evening, and
// predictable enough to budget.
//
// Whatever a cap defers is logged explicitly: a silent ceiling reads exactly
// like "there was nothing left to do".

const MAX_CATCHUP_SLOTS_PER_RUN = 10
const MAX_CAMPAIGNS_PER_RUN = 10

/** Mirrors the LIMIT inside listPendingPublishGenerations (lib/db.ts). */
const PUBLISH_PAGE_SIZE = 10

/**
 * A slot left in `generating` for this long no longer has anyone waiting for it.
 *
 * It must stay ABOVE the longest a legitimate run can last, or the reaper puts a
 * live slot back in the pool and a second run starts writing the same page. That
 * run is now up to three generations (see JOB_CONFIGS.editorial, 15 min) — and a
 * timeout only stops the scheduler from waiting, not the work, so the bound that
 * matters is the work itself: three non-streaming model calls, each capped by
 * the SDK's 10-minute HTTP timeout, i.e. ~30 minutes in the worst case. Forty
 * clears both, where the former 30 sat exactly on the second.
 */
const STALE_GENERATING_MINUTES = 40

/**
 * A push left in `publishing` this long has no process behind it any more.
 * Well above the 60 s publish timeout, so a slow but live push is never
 * declared dead underneath itself.
 */
const STALE_PUBLISHING_MINUTES = 15

/**
 * Written by the reaper, read by the retry.
 *
 * It tells the connector that a previous attempt on this row was cut off, so a
 * page found at the same slug AND carrying the same title is ours rather than
 * the owner's. Without it the nominal recovery refused our own half-written
 * page and parked the row in `failed` with a false reason.
 */
const RECOVERY_MARK = '[reprise]'

// ─── Logging ────────────────────────────────────────────────────────────────────

type LogLevel = 'INFO' | 'WARN' | 'ERROR' | 'DEBUG'

interface LogEntry {
  timestamp: string
  level: LogLevel
  job: string
  message: string
  duration?: number
  error?: string
  context?: Record<string, unknown>
}

const jobLogs: LogEntry[] = []
const MAX_LOGS = 1000

function log(level: LogLevel, job: string, message: string, context?: Record<string, unknown>, error?: Error): void {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    job,
    message,
    duration: context?.duration as number,
    error: error?.message,
    context,
  }
  jobLogs.push(entry)
  if (jobLogs.length > MAX_LOGS) jobLogs.shift()

  const prefix = `[${level}] [${job}]`
  if (level === 'ERROR') {
    console.error(prefix, message, error?.message, context)
  } else if (level === 'WARN') {
    console.warn(prefix, message, context)
  } else {
    console.log(prefix, message, context || '')
  }
}

// ─── Scheduler Initialization ────────────────────────────────────────────────────

export function initScheduler(): void {
  if (schedulerStarted || process.env.NEXT_RUNTIME === 'edge') {
    log('WARN', 'scheduler', 'Scheduler already started or running in edge runtime')
    return
  }
  schedulerStarted = true

  log('INFO', 'scheduler', 'Initializing SEO Engine job scheduler', {
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    localTime: new Date().toString(),
  })

  // A restart is the most common way a row gets stranded in `generating` or
  // `publishing`: recover before anything else, so the first tick sees them.
  void reapStaleSlots()
  void reapStalePublications()

  // Main editorial and publishing job - every 15 minutes
  cron.schedule('*/15 * * * *', async () => {
    await runWithConcurrencyControl('main', async () => {
      // Sequenced first, not settled in parallel: what they recover must be
      // visible to the jobs below in this very tick.
      await reapStaleSlots()
      await reapStalePublications()

      // Before the publish job, never beside it: the merge takes the branch tip
      // at merge time, and a commit the publish job is making right now would
      // ride along unverified.
      await promotePendingPublications().catch((error) =>
        log('ERROR', 'promote', 'Deferred promotion failed', undefined, error instanceof Error ? error : new Error(String(error)))
      )

      await Promise.allSettled([
        runDueEditorialSlots(),
        publishPendingGenerations(),
        runDueCampaigns(),
        checkCycleCompletion(),
      ])
    })
  })

  // Client keyword requests - every 2 minutes (KW-3, KW-8)
  //
  // Its own job id, never 'main': a verdict is a few reads and at most one
  // small model call, and must not wait behind a page being written. Nothing
  // here publishes; the same single-instance rule holds all the same, since
  // two processes would analyse the same request twice.
  //
  // Three steps, each failing alone: the received requests are judged (five
  // at a time) and the receivable ones offered to the cycle in progress; the
  // ones CNX asked into the cycle from the console are tried (KW-10); the
  // planned ones follow their slot through production.
  cron.schedule('*/2 * * * *', async () => {
    await runWithConcurrencyControl('keywordRequests', async () => {
      await analyzeReceivedRequests().catch((error) =>
        log('ERROR', 'keywordRequests', 'Keyword request analysis failed', undefined, error instanceof Error ? error : new Error(String(error)))
      )
      await placeRequestedByOperator().catch((error) =>
        log('ERROR', 'keywordRequests', 'Keyword request placement asked by CNX failed', undefined, error instanceof Error ? error : new Error(String(error)))
      )
      await followProduction().catch((error) =>
        log('ERROR', 'keywordRequests', 'Keyword request production follow-up failed', undefined, error instanceof Error ? error : new Error(String(error)))
      )
    })
  })

  // The e-mails of the requests (KW-12, L7) — every two minutes, apart from
  // the task above: a slow SMTP must not hold back the verdicts. The outbox is
  // filled by a trigger of migration 027, in the transaction of each status
  // change; lib/email/send-due.ts says who receives what.
  cron.schedule('*/2 * * * *', async () => {
    await runWithConcurrencyControl('emails', async () => {
      await sendDueEmails().catch((error) =>
        log('ERROR', 'emails', 'E-mail pass failed', undefined, error instanceof Error ? error : new Error(String(error)))
      )
    })
  })

  // Google Search Console sync - daily at 4:00 AM
  cron.schedule('0 4 * * *', async () => {
    await runWithConcurrencyControl('gsc', async () => {
      await syncAllGsc()
    })
  })

  // Google index check - daily at 5:00 AM
  //
  // After the Search Console sync (4:00), not beside it: both draw on the same
  // connections and token refreshes. Daily because every page carries its own
  // next date (J+2, J+4, J+7, weekly, monthly once indexed): a run only
  // inspects what is due (lib/indexing/check.ts).
  cron.schedule('0 5 * * *', async () => {
    await runWithConcurrencyControl('indexCheck', async () => {
      await checkAllSitesIndexing()
    })
  })

  // « Demander l'indexation » - three times a day, 10:00, 14:00 and 17:30
  //
  // In the daytime and spread out, as a person would (decision 31): one
  // request per site and per run (lib/indexing/request.ts), so three runs make
  // the daily cap of three. Each run starts 0 to 20 minutes late, never twice
  // at the same minute. Off until INDEXER_URL and INDEXER_TOKEN are set.
  for (const expression of ['0 10 * * *', '0 14 * * *', '30 17 * * *']) {
    cron.schedule(expression, async () => {
      await runWithConcurrencyControl('indexRequest', async () => {
        await new Promise((resolve) => setTimeout(resolve, Math.random() * INDEX_REQUEST_JITTER_MS))
        await requestIndexingForAllSites()
      })
    })
  }

  // Keyword Planner searches - three times a day, 11:20, 15:20 and 19:20 (M3)
  //
  // Same Chrome, same Google session and same lock as the indexing requests,
  // so never at their hours: a pass started while the other runs would only
  // be told « busy ». One search per pass, 0 to 20 minutes late like them (R9);
  // a sign-in page or a challenge blocks both until « Reprendre ». Off until
  // INDEXER_URL and INDEXER_TOKEN are set.
  for (const expression of ['20 11 * * *', '20 15 * * *', '20 19 * * *']) {
    cron.schedule(expression, async () => {
      await runWithConcurrencyControl('keywordResearch', async () => {
        await new Promise((resolve) => setTimeout(resolve, Math.random() * INDEX_REQUEST_JITTER_MS))
        await processKeywordResearchQueue()
      })
    })
  }

  // The subjects of a campaign's keyword research - every 5 minutes (M4)
  //
  // A research whose searches have all answered is grouped into subjects (one
  // model call). Two short reads when none is ready.
  cron.schedule('*/5 * * * *', async () => {
    await runWithConcurrencyControl('keywordSubjects', async () => {
      await buildReadyResearches()
    })
  })

  // Google Business Profile sync - every 6 hours
  cron.schedule('0 */6 * * *', async () => {
    await runWithConcurrencyControl('gbp', async () => {
      await syncAllGbp()
    })
  })

  // Google Business Profile post slots - daily at 3:30 AM
  //
  // UNE FOIS PAR JOUR, ET NON A CHAQUE TICK. L'horizon de planification se
  // compte en semaines : reposer la question tous les quarts d'heure couterait
  // quatre requetes par campagne consentante, quatre-vingt-seize fois par jour,
  // pour repondre « rien de neuf » a chaque fois. La planification est
  // idempotente, donc un jour saute se rattrape tout seul au suivant.
  cron.schedule('30 3 * * *', async () => {
    await runWithConcurrencyControl('gbpPlan', async () => {
      await planGbpPostSlotsForAll()
    })
  })

  // Prospection : les entreprises creees, les domaines, puis la revue des
  // entreprises sans site, chaque jour a 11 h (docs/cadrage-leads.md P1, P2, P3c)
  //
  // A 11 h et non la nuit : l'Insee publie chaque matin les traitements de la
  // veille, et conseille de verifier a 10 h. Quelques requetes a Sirene, rien
  // de lourd ; le crawl des sites des prospects, lui, tournera la nuit (P3).
  // Les domaines ensuite, dans le meme passage : ceux des entreprises qu'on
  // vient de garder, et la liste AFNIC de la veille (publiee dans la nuit).
  // Enfin la revue (QUAL-5) : les entreprises toujours sans site a J+30 et
  // J+60, dont les domaines sont cherches de nouveau ; la nuit relit leurs sites.
  // Sans effet tant que Parametres > Prospection n'est pas coche. Ses erreurs
  // restent dans sa tache (§ 4.6) : ni la generation ni la publication n'en
  // souffrent, et un echec des entreprises n'empeche pas les domaines.
  cron.schedule('0 11 * * *', async () => {
    await runWithConcurrencyControl('leadsCollect', async () => {
      await runLeadCollection().catch((error) =>
        log('ERROR', 'leadsCollect', 'Lead collection failed', undefined, error instanceof Error ? error : new Error(String(error)))
      )
      await runDomainCollection().catch((error) =>
        log('ERROR', 'leadsCollect', 'Domain collection failed', undefined, error instanceof Error ? error : new Error(String(error)))
      )
      await runReview().catch((error) =>
        log('ERROR', 'leadsCollect', 'Company review failed', undefined, error instanceof Error ? error : new Error(String(error)))
      )
    })
  })

  // Prospection : la qualification, puis les mini-audits, puis la file des
  // e-mails, chaque nuit a 1 h 30 (docs/cadrage-leads.md P3, P4, P5)
  //
  // La nuit, comme le veut le § 4.6 : elle lit les sites des prospects (jusqu'a
  // 10 000, seize a la fois, a travers la garde reseau R12) puis calcule un
  // prospect par entreprise ; ensuite, chaque prospect qu'on peut joindre recoit
  // l'audit de son site (500 au plus, huit sites a la fois, par la meme garde).
  // Apres minuit et avant les taches de 3 h 30, 4 h et 5 h, qui tirent sur
  // Google. Sans effet tant que Parametres > Prospection n'est pas coche ; les
  // erreurs de chaque etape restent dans son etape.
  //
  // D'abord la purge (RGPD-3, P6) : les entreprises sans aucun contact depuis
  // trois ans s'effacent, interrupteur coupe ou non — la duree de conservation
  // ne depend pas de la collecte.
  cron.schedule('30 1 * * *', async () => {
    await runWithConcurrencyControl('leadsQualify', async () => {
      await runLeadPurge().catch((error) =>
        log('ERROR', 'leadsQualify', 'Lead purge failed', undefined, error instanceof Error ? error : new Error(String(error)))
      )
      await runQualification().catch((error) =>
        log('ERROR', 'leadsQualify', 'Lead qualification failed', undefined, error instanceof Error ? error : new Error(String(error)))
      )
      await runAudits().catch((error) =>
        log('ERROR', 'leadsQualify', 'Lead audits failed', undefined, error instanceof Error ? error : new Error(String(error)))
      )
      await runMessagePreparation().catch((error) =>
        log('ERROR', 'leadsQualify', 'Lead messages not prepared', undefined, error instanceof Error ? error : new Error(String(error)))
      )
    })
  })

  // Prospection : l'envoi des e-mails valides, toutes les dix minutes, en
  // semaine de 9 h a 18 h (docs/cadrage-leads.md P5, MAIL-5, R10)
  //
  // Seulement ce que l'operateur a valide, quelques-uns par passe sous le
  // plafond du jour, par le SMTP de la prospection (jamais celui des clients).
  // Sans effet sans l'interrupteur, ce SMTP, le secret du webhook de Brevo, ou
  // avec une pause ouverte. Le conteneur est a l'heure de Paris (TZ) ; la regle
  // des heures relit tout de meme l'heure de Paris (src/core/domain/leads/sending.ts).
  cron.schedule('*/10 9-17 * * 1-5', async () => {
    await runWithConcurrencyControl('leadsSend', async () => {
      await runProspectSending().catch((error) =>
        log('ERROR', 'leadsSend', 'Prospect sending failed', undefined, error instanceof Error ? error : new Error(String(error)))
      )
    })
  })

  // Cleanup old logs - daily
  cron.schedule('0 0 * * *', () => {
    cleanupOldLogs()
  })

  log('INFO', 'scheduler', 'All cron jobs scheduled successfully')
}

// ─── Prospection ────────────────────────────────────────────────────────────────
//
// The day's figures only: no company name, and never an address (R14).

async function runLeadCollection(): Promise<void> {
  const outcome = await collectCreations()
  if (outcome.status === 'off') {
    log('DEBUG', 'leadsCollect', 'Lead collection off', { reason: outcome.reason })
    return
  }
  for (const day of outcome.days) {
    if (day.status === 'done') {
      log('INFO', 'leadsCollect', 'Day collected', { day: day.day, ...day.summary })
    } else {
      log('WARN', 'leadsCollect', 'Day not collected', { day: day.day, reason: day.message, stopsRun: day.stopsRun })
    }
  }
}

async function runDomainCollection(): Promise<void> {
  const outcome = await collectDomains()
  if (outcome.status === 'off') return
  for (const day of outcome.days) {
    if (day.status === 'done') {
      log('INFO', 'leadsCollect', 'AFNIC day collected', { day: day.day, ...day.summary, dns: day.dns })
    } else {
      log('WARN', 'leadsCollect', 'AFNIC day not collected', { day: day.day, reason: day.message })
    }
  }
  if (outcome.candidates.status === 'done') {
    const { companies, tried, found, withSite, unknown } = outcome.candidates
    log('INFO', 'leadsCollect', 'Company domains checked', { companies, tried, found, withSite, unknown })
  } else {
    log('WARN', 'leadsCollect', 'Company domains not checked', { reason: outcome.candidates.message })
  }
  if (outcome.purge.status === 'failed') log('WARN', 'leadsCollect', 'Domain purge failed', { reason: outcome.purge.message })
}

async function runReview(): Promise<void> {
  const outcome = await reviewCompanies()
  if (outcome.status === 'off') return
  if (outcome.status === 'done') {
    const { reviewed, found, withSite, unknown, reopened } = outcome
    log('INFO', 'leadsCollect', 'Companies reviewed', { reviewed, found, withSite, unknown, reopened })
  } else {
    log('WARN', 'leadsCollect', 'Company review stopped', { reviewed: outcome.reviewed, reason: outcome.message })
  }
}

async function runQualification(): Promise<void> {
  const outcome = await qualifyProspects()
  if (outcome.status === 'off') return
  if (outcome.reading.status === 'done') {
    const { read, classes, withSiren, withEmail } = outcome.reading
    log('INFO', 'leadsQualify', 'Sites read', { read, ...classes, withSiren, withEmail })
  } else {
    log('WARN', 'leadsQualify', 'Site reading stopped', { read: outcome.reading.read, reason: outcome.reading.message })
  }
  if (outcome.qualifying.status === 'done') {
    const { prospects, proven, hinted, withEmail, clients, opposed, waiting } = outcome.qualifying
    log('INFO', 'leadsQualify', 'Prospects qualified', { prospects, proven, hinted, withEmail, clients, opposed, waiting })
  } else {
    log('WARN', 'leadsQualify', 'Prospects not qualified', { reason: outcome.qualifying.message })
  }
}

async function runAudits(): Promise<void> {
  const outcome = await buildAudits()
  if (outcome.status === 'off') return
  if (outcome.status === 'done') log('INFO', 'leadsQualify', 'Audits built', { audited: outcome.audited, unreadable: outcome.unreadable })
  else log('WARN', 'leadsQualify', 'Audits stopped', { audited: outcome.audited, reason: outcome.message })
}

async function runLeadPurge(): Promise<void> {
  const purged = await purgeProspects()
  if (purged > 0) log('INFO', 'leadsQualify', 'Old prospects purged', { purged })
}

async function runMessagePreparation(): Promise<void> {
  const outcome = await prepareMessages()
  if (outcome.status === 'off') return
  if (outcome.status === 'done') {
    const { firstReady, remindersReady, expired, reset } = outcome
    log('INFO', 'leadsQualify', 'Lead messages prepared', { firstReady, remindersReady, expired, reset })
  } else {
    log('WARN', 'leadsQualify', 'Lead messages not prepared', { reason: outcome.message })
  }
}

// Figures and message ids only (R14): the addresses stay in the database.
async function runProspectSending(): Promise<void> {
  const outcome = await sendProspectEmails()
  if (outcome.status === 'off') {
    log('DEBUG', 'leadsSend', 'Prospect sending off', { reason: outcome.reason })
    return
  }
  const { sent, excluded, failed, autoValidated } = outcome
  if (outcome.status === 'done') {
    if (sent + excluded + failed + autoValidated > 0) {
      log('INFO', 'leadsSend', 'Prospect e-mails sent', { sent, excluded, failed, autoValidated, cap: outcome.cap, sentToday: outcome.sentToday })
    }
  } else {
    log('WARN', 'leadsSend', 'Prospect sending stopped', { sent, excluded, failed, autoValidated, reason: outcome.message })
  }
}

// ─── Concurrency Control ────────────────────────────────────────────────────────

async function runWithConcurrencyControl(jobId: string, fn: () => Promise<void>): Promise<void> {
  const existing = runningJobs.get(jobId)
  if (existing) {
    log('DEBUG', jobId, `Job already running since ${new Date(existing.startTime).toISOString()}`)
    return
  }

  const job = { startTime: Date.now(), pid: crypto.randomUUID() }
  runningJobs.set(jobId, job)

  try {
    const startTime = Date.now()
    await fn()
    log('INFO', jobId, `Job completed`, { duration: Date.now() - startTime })
  } finally {
    runningJobs.delete(jobId)
  }
}

// ─── Timeout ────────────────────────────────────────────────────────────────────
//
// There is deliberately no in-tick retry loop in this file any more.
//
// Every job here ends in an LLM call or an HTTP push, and neither can be
// cancelled: `Promise.race` stops the scheduler from waiting, it does not stop
// the work. Retrying a few seconds later therefore does not replace the failed
// attempt, it runs alongside it — which is how one timed-out slot became three
// articles. Retries are spent across ticks instead, 15 minutes apart, which also
// happens to be the right backoff for a rate-limited model.

/**
 * Distinguishable on purpose: a timeout does not mean the work failed, only that
 * the scheduler stopped waiting for it. Callers that can publish must treat the
 * two cases differently.
 */
class JobTimeoutError extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number, jobName: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined

  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new JobTimeoutError(`Job ${jobName} timed out after ${ms}ms`)), ms)
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

// ─── Stale Slot Reaper ───────────────────────────────────────────────────────────

/**
 * Resolve slots abandoned in `generating`.
 *
 * Two things can leave a slot there: the process died, or the run overran its
 * timeout and the scheduler stopped waiting for it. The second case is
 * ambiguous — the abandoned run may well have finished, and re-planning the slot
 * would publish the same article twice. So the generation it produced is
 * consulted first, and the slot is only put back in the pool when that
 * generation shows nothing was produced.
 */
/**
 * Rows abandoned mid-push.
 *
 * Deliberately hands them back to `generated` rather than deciding they are
 * published: the push may have gone through, but with no record of it the safe
 * reading is "unfinished", and the occupancy guard on the next attempt is what
 * prevents a duplicate. Before this existed such a row simply stopped existing
 * for every job in the system.
 */
async function reapStalePublications(): Promise<void> {
  const stale = await listStalePublishingGenerations(STALE_PUBLISHING_MINUTES).catch((error) => {
    log('ERROR', 'reaper', 'Could not list stale publications', undefined,
      error instanceof Error ? error : new Error(String(error)))
    return []
  })
  if (stale.length === 0) return

  log('WARN', 'reaper', `${stale.length} publication(s) abandonnee(s) en 'publishing'`, {
    staleMinutes: STALE_PUBLISHING_MINUTES,
  })

  for (const row of stale) {
    // The marker travels in `error_message` rather than in a column of its own:
    // one word in a field the retry already reads, against a migration for a
    // flag that is true for at most a handful of rows a year.
    await updateGeneration(row.id, {
      status: 'generated',
      error_message: `${RECOVERY_MARK} Publication interrompue — reprise au prochain passage.`,
    }).catch(() => null)
  }
}

async function reapStaleSlots(): Promise<void> {
  // Never allowed to break the tick it runs at the head of.
  const stale = await listStaleGeneratingSlots(STALE_GENERATING_MINUTES).catch(error => {
    log('ERROR', 'reaper', 'Could not list stale slots', undefined,
      error instanceof Error ? error : new Error(String(error)))
    return [] as EditorialSlot[]
  })
  if (stale.length === 0) return

  log('WARN', 'reaper', `${stale.length} slot(s) abandoned in 'generating'`, {
    staleMinutes: STALE_GENERATING_MINUTES,
  })

  const outcomes = await getGenerationOutcomes(
    stale.map(slot => slot.generation_id).filter((id): id is string => Boolean(id))
  ).catch(() => new Map<string, string>())

  // Le meme raisonnement, pour l'autre genre d'artefact. Un creneau de post
  // abandonne dont le run a DEJA ouvert sa ligne ne doit pas etre rejoue : cote
  // page un rejeu coutait un second article, ici il coute un second post sur la
  // fiche d'un client, devant ses prospects, et rien dans ce produit ne sait le
  // retirer. La ligne est reliee par `gbp_posts.calendar_slot_id`, ecrit AVANT
  // la publication — le pointeur inverse, lui, n'est pose qu'a la fin, donc
  // jamais sur un run qui n'est pas revenu.
  const gbpSlotIds = stale.filter(slot => slot.artifact_kind === 'gbp_post').map(slot => slot.id)
  const gbpProducts = await gbpPostsBySlot(gbpSlotIds)

  for (const slot of stale) {
    const outcome = slot.generation_id ? outcomes.get(slot.generation_id) : undefined
    const context = {
      campaignId: slot.campaign_id,
      scheduledDate: slot.scheduled_date,
      targetKeyword: slot.target_keyword,
      generationId: slot.generation_id,
      attempts: slot.attempt_count ?? 0,
      lastTouchedAt: slot.updated_at,
    }

    // Un creneau de post qui a laisse une ligne derriere lui : on l'adopte, on
    // ne le rejoue pas. 'published' est le seul succes ; tout le reste devient
    // 'generated', c'est-a-dire « quelque chose existe, ce n'est pas en ligne,
    // un humain doit regarder » — et surtout pas 'planned', qui relancerait une
    // redaction et une ecriture distante.
    const product = gbpProducts.get(slot.id)
    if (product) {
      await updateEditorialSlot(slot.id, {
        status: product.status === 'published' ? 'published' : 'generated',
        gbp_post_id: product.id,
        ...(product.status === 'published'
          ? {}
          : { error_message: `Run interrompu — le post existe en '${product.status}', reprise manuelle depuis l’écran.` }),
      }).catch(() => null)
      log('WARN', 'reaper', `Slot ${slot.id} recovered from a gbp post in '${product.status}'`, context)
      continue
    }

    // The abandoned run did produce something: adopt its result instead of
    // re-running it. `publishing` counts as produced — the page exists and a push
    // may still be in flight, and generating a replacement would be the exact
    // duplicate this whole job is built to avoid.
    if (outcome && ['published', 'generated', 'publishing'].includes(outcome)) {
      await updateEditorialSlot(slot.id, {
        status: outcome === 'published' ? 'published' : 'generated',
      }).catch(() => null)
      log('WARN', 'reaper', `Slot ${slot.id} recovered from a generation in '${outcome}'`, context)
      continue
    }

    if ((slot.attempt_count ?? 0) >= JOB_CONFIGS.editorial.maxAttempts) {
      await failEditorialSlot(slot.id, `Abandonne en 'generating' apres ${slot.attempt_count ?? 0} tentative(s)`).catch(() => null)
      log('ERROR', 'reaper', `Slot ${slot.id} marked 'failed' — attempt budget exhausted`, context)
      continue
    }

    await releaseEditorialSlot(slot.id).catch(() => null)
    log('WARN', 'reaper', `Slot ${slot.id} put back to 'planned'`, context)
  }
}

// ─── Post-generation Pipeline ────────────────────────────────────────────────
//
// lib/pipeline is what stands between a generated page and a published one:
// measured length, internal links proven against the pages that really exist,
// then a blocking validation gate. It never throws and it contains no retry —
// this file owns the attempt budget and spends it across ticks.

function logPipelineReport(job: string, report: PipelineReport, context: Record<string, unknown>): void {
  const shared = {
    ...context,
    measuredWords: report.measurement.measured,
    declaredWords: report.measurement.declared,
    targetWords: report.measurement.target,
    linksKept: report.links.kept,
    linksRemoved: report.links.removed,
    score: report.gate.score,
    grade: report.gate.grade,
    duration: report.durationMs,
  }

  if (report.publishable) {
    log('INFO', job, 'Pipeline passed', shared)
  } else {
    log('ERROR', job, 'Pipeline blocked the publication', { ...shared, reasons: report.reasons })
  }

  // Said out loud rather than counted silently: from the outside a page that
  // shipped five links to nowhere and a page that shipped none look identical.
  if (report.links.removed > 0) {
    log('WARN', job, `${report.links.removed} internal link(s) removed — no existing page resolves them`, {
      ...context,
      removed: report.links.removedHrefs,
    })
  }

  if (report.links.emptyRemoved > 0) {
    log('WARN', job, `${report.links.emptyRemoved} empty link(s) removed — no destination or no words`, context)
  }

  // The questions people really ask (SERP-5). Observed until L12d: written on
  // every page that had questions to answer, so the cycle's figures can be read
  // back from the log as well as from `page_payload.coverageCheck`.
  if (report.coverage) {
    const coverage = report.coverage
    log(coverage.applies && !coverage.meetsThreshold ? 'WARN' : 'INFO', job, 'Couverture des questions', {
      ...context,
      mode: coverage.mode,
      applies: coverage.applies,
      total: coverage.total,
      covered: coverage.covered,
      skipped: coverage.skipped,
      missing: coverage.missing,
      meetsThreshold: coverage.meetsThreshold,
      missingQuestions: coverage.questions.flatMap((question) =>
        question.status === 'missing' ? [`${question.question} (${question.cause})`] : []
      ),
    })
  }

  for (const reason of report.degraded) {
    log('WARN', job, `Pipeline degraded: ${reason}`, context)
  }

  if (report.warnings.length > 0) {
    log('DEBUG', job, `${report.warnings.length} non-blocking finding(s)`, { ...context, warnings: report.warnings })
  }
}

// ─── Editorial Slots Job ─────────────────────────────────────────────────────────

/**
 * Is the slot allowed to run right now?
 *
 * A slot scheduled for an earlier day is late and runs immediately. A slot
 * scheduled for today waits for the campaign's `schedule_time`: comparing dates
 * alone (what this job used to do) made every slot fire on the first tick after
 * midnight, silently ignoring the hour the user chose.
 */
function isSlotDueNow(slot: EditorialSlot, now: Date, today: string): boolean {
  if (slot.scheduled_date < today) return true
  if (slot.scheduled_date > today) return false
  return minutesSinceLocalMidnight(now) >= scheduleTimeToMinutes(slot.campaign?.schedule_time)
}

async function runDueEditorialSlots(): Promise<void> {
  const config = JOB_CONFIGS.editorial
  const now = new Date()
  const today = todayLocalDate()

  log('INFO', 'editorial', 'Checking for due editorial slots', { date: today })

  const { slots, totalDue } = await listDueEditorialSlots(today, MAX_CATCHUP_SLOTS_PER_RUN)

  if (totalDue > slots.length) {
    log('WARN', 'editorial', `Catch-up capped: ${slots.length}/${totalDue} slots this run`, {
      deferredToNextTick: totalDue - slots.length,
      cap: MAX_CATCHUP_SLOTS_PER_RUN,
    })
  }

  const dueSlots = slots.filter(slot => isSlotDueNow(slot, now, today))
  const waitingForTime = slots.length - dueSlots.length
  if (waitingForTime > 0) {
    log('INFO', 'editorial', `${waitingForTime} slot(s) scheduled today but waiting for their schedule_time`)
  }

  log('INFO', 'editorial', `Found ${dueSlots.length} due slots`)

  // Process with concurrency limit
  const batch: typeof dueSlots = []
  for (const slot of dueSlots) {
    batch.push(slot)
    if (batch.length >= config.concurrency) {
      await processBatch(batch, config)
      batch.length = 0
    }
  }
  if (batch.length > 0) {
    await processBatch(batch, config)
  }
}

async function processBatch(slots: EditorialSlot[], config: JobConfig): Promise<void> {
  await Promise.allSettled(slots.map(slot => processEditorialSlot(slot, config)))
}

/**
 * How long a change of subject may take: knowledge of the site, then one or
 * two briefs from the planning model. Past it the slot keeps its verdict; a
 * late answer can still land, and replace_slot_subject (032) only takes a slot
 * that is still exactly as it was left.
 */
const REPLACEMENT_TIMEOUT_MS = 4 * 60_000

/**
 * Give the slot a subject the site does not cover yet (L13). Never throws: a
 * replacement that could not happen leaves the slot as it was, with its reason.
 */
async function tryReplaceSubject(
  campaign: Campaign,
  slot: EditorialSlot,
  refusedBrief: PlanItemBrief | null,
  taken: TakenSubject,
  expectedStatus: 'failed' | 'generating',
  generationId: string | null
): Promise<ReplacementOutcome | null> {
  try {
    const outcome = await withTimeout(
      replaceTakenSubject({ campaign, slot, refusedBrief, taken, expectedStatus, generationId }),
      REPLACEMENT_TIMEOUT_MS,
      'subject_replacement'
    )
    if (outcome.kind === 'replaced') {
      log('INFO', 'editorial_slot', `Slot ${slot.id} : sujet remplace par « ${outcome.keyword} »`, {
        campaignId: campaign.id,
        abandoned: taken.keyword,
        pages: taken.pages,
        source: outcome.source,
      })
    } else {
      log('WARN', 'editorial_slot', `Slot ${slot.id} : sujet garde — ${KEPT_REASON_LABELS[outcome.reason]}`, {
        campaignId: campaign.id,
        keyword: taken.keyword,
        pages: taken.pages,
      })
    }
    return outcome
  } catch (error) {
    log('ERROR', 'editorial_slot', `Slot ${slot.id} : remplacement du sujet impossible`, {
      campaignId: campaign.id,
      keyword: taken.keyword,
    }, error instanceof Error ? error : new Error(String(error)))
    return null
  }
}

/**
 * Run one slot — one attempt, this tick.
 *
 * There is deliberately no retry loop here, and that is the whole point of this
 * job. A generation cannot be cancelled: when it overruns its timeout it keeps
 * running, keeps calling the model and can still publish. Retrying it five
 * seconds later therefore does not replace the failed attempt, it races it —
 * which is how one timed-out slot ended up as three articles. The attempt budget
 * is spent across ticks instead (`attempt_count`), which also gives a 15-minute
 * backoff for free.
 *
 * The claim and the `generations` row are both taken before any work starts, so
 * a second runner finds the slot already owned rather than re-reading a stale
 * copy of its status.
 */
async function processEditorialSlot(slot: EditorialSlot, config: JobConfig): Promise<void> {
  const campaign = slot.campaign
  if (!campaign) {
    log('WARN', 'editorial_slot', `Slot ${slot.id} has no campaign — skipped`)
    return
  }

  const attempt = (slot.attempt_count ?? 0) + 1

  const claimed = await claimEditorialSlot(slot.id, attempt)
  if (!claimed) {
    log('DEBUG', 'editorial_slot', `Slot ${slot.id} already claimed by another run — skipped`)
    return
  }

  // ─── L'AIGUILLAGE ────────────────────────────────────────────────────────
  //
  // APRES la reclamation, jamais avant : c'est le compare-and-swap ci-dessus qui
  // garantit qu'un seul tick traite ce creneau, et un post de fiche a exactement
  // le meme besoin qu'une page. Un second calendrier, ou un aiguillage pose plus
  // haut, redonnerait deux ecrivains au meme creneau.
  //
  // La branche s'arrete ici : ni `claimEditorialSlot`, ni `attempt_count`, ni
  // `failEditorialSlot` ne changent de comportement pour une page.
  if (slot.artifact_kind === 'gbp_post') {
    await processGbpPostSlot(slot, campaign, attempt, config)
    return
  }

  // `target_keyword` est nullable depuis la migration 019 : un creneau
  // 'gbp_post' n'en porte aucun. Ce chemin ne traite QUE des pages — la
  // reclamation d'un creneau de post passe par lib/gbp/posts/run.ts — donc la
  // nullabilite se traduit ici en absence plutot qu'en `null` : `RunOverride`
  // sait deja se passer d'un mot-cle, il ne sait pas lire un `null`. Le
  // `page_type` du creneau n'est plus lu (M2, TYP-1) : un ancien creneau
  // « comparatif » s'ecrit comme une page.
  const override = {
    targetKeyword: slot.target_keyword ?? undefined,
    targetCity: slot.target_city,
  }

  const planBrief = await getPlanItemBrief(campaign.id, slot.plan_item_id, campaign.current_cycle_id).catch(() => null)

  // Slots confirmed before `slotsFromPlan` filtered them: a 'refresh' or 'skip'
  // item that became a slot. Run, it would create a NEW page — refused on an
  // occupied address, a duplicate otherwise. Closed before a generation row is
  // opened, so it leaves no untitled failed row behind.
  const planned = planBrief ? planItemActionKind(planBrief) : 'create'
  if (planned !== 'create') {
    const reason = planned === 'refresh'
      ? 'Mise a jour d\'une page existante : elle se lance depuis la publication, pas depuis le calendrier.'
      : 'Sujet ecarte par le plan : aucune page a produire.'
    await updateEditorialSlot(slot.id, { status: 'skipped', error_message: reason }).catch(() => null)
    await logJobExecution({
      job_type: 'editorial_slot',
      job_id: slot.id,
      campaign_id: campaign.id,
      status: 'skipped',
      error_message: reason,
      duration_ms: 0,
    })
    log('INFO', 'editorial_slot', `Slot ${slot.id} skipped — plan item is '${planned}', not a creation`)
    return
  }

  // ─── Le sujet est-il deja pris ? (L13) ─────────────────────────────────
  //
  // Une lecture de l'inventaire, avant d'ouvrir la moindre generation : des
  // pages ont pu paraitre depuis le plan, souvent celles du meme cycle. Un
  // sujet deja couvert change ici de sujet au lieu de payer trois generations
  // refusees. Sans requete libre, la page s'ecrit quand meme : le controle
  // apres redaction juge la page reelle, et la fiche de recherche qu'il aura
  // lue offre d'autres requetes.
  //
  // L'inventaire lu ici est celui que la redaction reprend (RunOverride) :
  // loadSiteInventory ne jette jamais, un site illisible revient aveugle.
  const inventory = campaign.site_id ? await loadSiteInventory(campaign.site_id) : undefined
  if (planBrief && inventory) {
    const taken = subjectTakenBeforeWriting(campaign, planBrief, inventory, slot.generation_id ?? null)
    if (taken) {
      const outcome = await tryReplaceSubject(campaign, slot, planBrief, taken, 'generating', slot.generation_id ?? null)
      if (outcome?.kind === 'replaced') {
        await logJobExecution({
          job_type: 'editorial_slot',
          job_id: slot.id,
          campaign_id: campaign.id,
          status: 'skipped',
          error_message: outcome.note,
          duration_ms: 0,
        })
        return
      }
      log('WARN', 'editorial_slot', `Slot ${slot.id} : sujet deja couvert, aucun remplacement — la page s'ecrit quand meme`, {
        campaignId: campaign.id,
        keyword: taken.keyword,
        pages: taken.pages,
        reason: outcome?.kind === 'kept' ? KEPT_REASON_LABELS[outcome.reason] : 'remplacement impossible',
      })
    }
  }

  let generationId: string
  try {
    generationId = await openGeneration(campaign, override)
    // Linked immediately, not at the end: the reaper needs this pointer to tell
    // an abandoned run that produced nothing from one that already published.
    await updateEditorialSlot(slot.id, { generation_id: generationId })
  } catch (error) {
    // Nothing was produced, so this is not a failed slot: hand it back rather
    // than parking it in `failed` for what is almost always a database blip.
    await releaseEditorialSlot(slot.id).catch(() => null)
    log('ERROR', 'editorial_slot', `Could not open a generation for slot ${slot.id}`, undefined,
      error instanceof Error ? error : new Error(String(error)))
    return
  }

  const startTime = Date.now()

  try {
    const result = await withTimeout(
      runCampaignNow(campaign, { ...override, planBrief: planBrief || undefined, generationId, inventory }),
      config.timeoutMs,
      'editorial_slot'
    )

    // Refused by the pipeline: the page exists, it is stored, and it must not
    // be retried. A retry would pay for a second generation of a page a human
    // has to look at anyway, so the slot goes to `failed` — terminal, visible in
    // the editorial calendar, carrying the reasons.
    if (result.rejected) {
      const reason = `Rejete par le pipeline : ${result.rejected.reasons.join(' | ')}`
      await failEditorialSlot(slot.id, reason, result.generationId).catch(() => null)

      // A subject already taken on the site is not a page to correct but a
      // subject to change (L13): the slot takes a query the site does not cover
      // yet, and the next tick writes it. The refused page stays stored.
      const replacement = result.rejected.subjectTaken
        ? await tryReplaceSubject(campaign, slot, planBrief, result.rejected.subjectTaken, 'failed', result.generationId)
        : null
      const replaced = replacement?.kind === 'replaced'

      log(replaced ? 'WARN' : 'ERROR', 'editorial_slot', replaced
        ? `Slot ${slot.id} rejected — subject taken, replaced for the next tick`
        : `Slot ${slot.id} rejected before publication — human review required`, {
        campaignId: campaign.id,
        generationId: result.generationId,
        generationStatus: result.rejected.status,
        attempt,
        reasons: result.rejected.reasons,
      })

      await logJobExecution({
        job_type: 'editorial_slot',
        job_id: slot.id,
        campaign_id: campaign.id,
        generation_id: result.generationId,
        status: 'rejected',
        error_message: replaced ? `${reason} | ${replacement.note}` : reason,
        duration_ms: Date.now() - startTime,
      })
      return
    }

    await updateEditorialSlot(slot.id, {
      status: result.publishedUrl ? 'published' : 'generated',
      generation_id: result.generationId,
    })

    log('INFO', 'editorial_slot', `Slot ${slot.id} ${result.publishedUrl ? 'published' : 'generated'}`, {
      campaignId: campaign.id,
      generationId: result.generationId,
      attempt,
      duration: Date.now() - startTime,
    })

    await logJobExecution({
      job_type: 'editorial_slot',
      job_id: slot.id,
      campaign_id: campaign.id,
      generation_id: result.generationId,
      status: result.publishedUrl ? 'published' : 'generated',
      published_url: result.publishedUrl,
      duration_ms: Date.now() - startTime,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur scheduler'
    const timedOut = error instanceof JobTimeoutError

    // A timeout says nothing about what the run did — it may still be writing
    // its page. The slot is left in `generating` for the reaper, which decides
    // once the outcome is knowable instead of guessing now.
    if (timedOut) {
      log('WARN', 'editorial_slot', `Slot ${slot.id} timed out — left to the reaper`, {
        campaignId: campaign.id,
        generationId,
        attempt,
        staleAfterMinutes: STALE_GENERATING_MINUTES,
      })
    } else if (attempt >= config.maxAttempts) {
      await failEditorialSlot(slot.id, message, generationId).catch(() => null)
      log('ERROR', 'editorial_slot', `Slot ${slot.id} failed after ${attempt} attempt(s) — giving up`, {
        campaignId: campaign.id,
        generationId,
      }, error instanceof Error ? error : new Error(message))
    } else {
      // Back to the pool: the next tick retries, 15 minutes later, which is a
      // far better backoff for a rate-limited model than five seconds.
      await releaseEditorialSlot(slot.id, message).catch(() => null)
      log('WARN', 'editorial_slot', `Slot ${slot.id} failed (attempt ${attempt}/${config.maxAttempts}) — retried next tick`, {
        campaignId: campaign.id,
        generationId,
      }, error instanceof Error ? error : new Error(message))
    }

    await logJobExecution({
      job_type: 'editorial_slot',
      job_id: slot.id,
      campaign_id: campaign.id,
      generation_id: generationId,
      status: timedOut ? 'timeout' : 'failed',
      error_message: message,
      duration_ms: Date.now() - startTime,
    })
  }
}

// ─── GBP Post Planning ───────────────────────────────────────────────────────

/**
 * Poser les prochains creneaux de post des campagnes qui ont dit oui.
 *
 * Ce job ne connait NI l'opt-in, NI la cadence, NI le plafond hebdomadaire, NI
 * les cooldowns : `planDueGbpPostSlots` les applique, parce que ce sont des
 * colonnes et des regles de la migration 019 et que la connaissance de 019
 * s'arrete a lib/gbp/posts. Ce qui n'a pas ete planifie est dit a voix haute —
 * un plafond silencieux se lit exactement comme « il n'y avait rien a faire ».
 */
async function planGbpPostSlotsForAll(): Promise<void> {
  const report = await planDueGbpPostSlots().catch(error => {
    log('ERROR', 'gbp_plan', 'Planification des posts de fiche impossible', undefined,
      error instanceof Error ? error : new Error(String(error)))
    return null
  })
  if (!report) return

  log('INFO', 'gbp_plan', `${report.created} créneau(x) de post planifié(s)`)

  for (const reason of report.skipped) {
    log('INFO', 'gbp_plan', `Non planifié — ${reason}`)
  }
}

// ─── GBP Post Slots ──────────────────────────────────────────────────────────
//
// LA BRANCHE 'gbp_post' DE processEditorialSlot, ET RIEN D'AUTRE.
//
// Elle partage tout ce qui protege un creneau — la reclamation atomique, le
// budget de tentatives, le compte a rebours du reaper — et ne partage aucune
// regle metier : la sequence complete (doute leve, page a annoncer, angle,
// contexte, redaction, gate, connecteur, trace) vit dans lib/gbp/posts/run.ts,
// et ce qu'un resultat fait au creneau vit dans lib/gbp/posts/schedule.ts.
// Redecider ici la moindre de ces regles en donnerait une seconde version, et
// deux versions de « ai-je deja ecrit sur cette fiche ? » se paient en doublon
// public.
//
// AUCUNE PROMESSE D'AUDIENCE : `localPosts.reportInsights` est supprime depuis
// fevrier 2023, aucune metrique par post n'existe, et rien ici n'en fabrique.

/**
 * Produire le post d'un creneau, une fois, ce tick.
 *
 * Le creneau est DEJA reclame quand cette fonction demarre : elle ne reclame
 * rien, ne compte aucune tentative, et se contente de traduire un rapport en
 * etat de creneau.
 */
async function processGbpPostSlot(
  slot: EditorialSlot,
  campaign: Campaign,
  attempt: number,
  config: JobConfig,
): Promise<void> {
  const startTime = Date.now()
  const context = { campaignId: campaign.id, slotId: slot.id, attempt }

  // LE PLAFOND HEBDOMADAIRE, AVANT TOUT TRAVAIL ET AVANT TOUT RESEAU.
  //
  // Verifie ici et pas seulement a la planification : entre le jour ou le
  // creneau a ete pose et celui-ci, un operateur a pu composer des posts a la
  // main depuis l'ecran. Sans cette relecture la semaine deborderait sans que
  // personne n'ait desobei — et le quota reellement accorde par Google est
  // inconnu depuis ce produit (docs/gbp-acces-api.md).
  const capReason = campaign.site_id
    ? await gbpWeeklyCapReached(campaign.site_id).catch(error => {
      // Ne jamais arreter le moteur parce qu'une source manque : un plafond
      // illisible laisse passer, et `runGbpPostNow` reste la barriere qui
      // compte.
      log('WARN', 'gbp_post_slot', `Plafond hebdomadaire illisible pour le slot ${slot.id}`, context,
        error instanceof Error ? error : new Error(String(error)))
      return null
    })
    : null

  if (capReason) {
    await postponeGbpSlot(slot, capReason, context)
    await logJobExecution({
      job_type: 'gbp_post_slot',
      job_id: slot.id,
      campaign_id: campaign.id,
      status: 'skipped',
      error_message: capReason,
      duration_ms: Date.now() - startTime,
    })
    return
  }

  try {
    const report = await withTimeout(
      runGbpPostNow({ campaignId: campaign.id, calendarSlotId: slot.id }),
      config.timeoutMs,
      'gbp_post_slot',
    )

    for (const problem of report.problems) {
      log('WARN', 'gbp_post_slot', `Slot ${slot.id} : ${problem}`, context)
    }

    const patch = decideGbpSlotOutcome(slot, report)
    await applyGbpSlotPatch(slot.id, patch, context)

    if (!report.postId) {
      // UN REPORT N'EST PAS UN ECHEC : rien n'a ete produit, rien n'a ete paye,
      // aucun modele n'a ete appele. Le creneau garde sa tentative — sans quoi
      // trois reports d'affilee tueraient un creneau auquel il n'est rien arrive
      // — et repart au lendemain avec son motif visible dans le calendrier.
      log('WARN', 'gbp_post_slot', `Slot ${slot.id} reporté — aucune tentative consommée`, {
        ...context,
        reason: patch.error_message,
        replannedFor: patch.scheduled_date,
      })
    } else if (report.published) {
      log('INFO', 'gbp_post_slot', `Slot ${slot.id} publié sur la fiche`, {
        ...context,
        gbpPostId: report.postId,
        duration: Date.now() - startTime,
      })
    } else {
      // Terminal, et volontairement : le chemin de composition insere toujours
      // une ligne NEUVE, donc rejouer paierait une seconde redaction et
      // risquerait un second post sur la fiche. La reprise d'une ligne
      // existante est une decision humaine, depuis l'ecran.
      log('ERROR', 'gbp_post_slot', `Slot ${slot.id} : post écrit mais pas en ligne — décision humaine requise`, {
        ...context,
        gbpPostId: report.postId,
        refusalKind: report.refusalKind,
      })
    }

    await logJobExecution({
      job_type: 'gbp_post_slot',
      job_id: slot.id,
      campaign_id: campaign.id,
      status: jobStatusFor(patch),
      error_message: patch.error_message,
      duration_ms: Date.now() - startTime,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur scheduler'
    const timedOut = error instanceof JobTimeoutError

    // Un delai depasse ne dit RIEN de ce que le run a fait — il peut etre en
    // train d'ecrire sur la fiche. Le creneau reste en 'generating' pour le
    // reaper, qui decidera quand le resultat sera connaissable plutot que de
    // deviner maintenant.
    if (timedOut) {
      log('WARN', 'gbp_post_slot', `Slot ${slot.id} timed out — left to the reaper`, {
        ...context,
        staleAfterMinutes: STALE_GENERATING_MINUTES,
      })
    } else if (attempt >= config.maxAttempts) {
      await failEditorialSlot(slot.id, message).catch(() => null)
      log('ERROR', 'gbp_post_slot', `Slot ${slot.id} failed after ${attempt} attempt(s) — giving up`, context,
        error instanceof Error ? error : new Error(message))
    } else {
      // Une panne, elle, consomme bien sa tentative : c'est ce qui distingue un
      // report (rien n'a echoue) d'une base injoignable.
      await releaseEditorialSlot(slot.id, message).catch(() => null)
      log('WARN', 'gbp_post_slot', `Slot ${slot.id} failed (attempt ${attempt}/${config.maxAttempts}) — retried next tick`, context,
        error instanceof Error ? error : new Error(message))
    }

    await logJobExecution({
      job_type: 'gbp_post_slot',
      job_id: slot.id,
      campaign_id: campaign.id,
      status: timedOut ? 'timeout' : 'failed',
      error_message: message,
      duration_ms: Date.now() - startTime,
    })
  }
}

/**
 * Rendre le creneau ET la tentative.
 *
 * `releaseEditorialSlot` ne saurait pas le faire : elle repose le statut et le
 * motif, jamais `attempt_count`. Le faire en deux ecritures ouvrirait une fenetre
 * pendant laquelle un autre tick reclame le creneau, et la seconde ecriture lui
 * volerait son compteur.
 */
async function postponeGbpSlot(
  slot: EditorialSlot,
  reason: string,
  context: Record<string, unknown>,
): Promise<void> {
  const patch = decideGbpSlotOutcome(slot, { published: false, reported: reason, problems: [] })
  await applyGbpSlotPatch(slot.id, patch, context)
  log('WARN', 'gbp_post_slot', `Slot ${slot.id} reporté — aucune tentative consommée`, {
    ...context,
    reason,
    replannedFor: patch.scheduled_date,
  })
}

async function applyGbpSlotPatch(
  slotId: string,
  patch: GbpSlotPatch,
  context: Record<string, unknown>,
): Promise<void> {
  await updateEditorialSlot(slotId, patch).catch(error => {
    // Jamais fatal — le post, lui, a deja vecu sa vie — mais jamais silencieux :
    // un creneau qui reste en 'generating' sort de toutes les files jusqu'a ce
    // que le reaper le ramasse.
    log('ERROR', 'gbp_post_slot', `Slot ${slotId} : état non enregistré`, context,
      error instanceof Error ? error : new Error(String(error)))
  })
}

/** Le statut du journal d'execution, derive de ce qu'est devenu le creneau. */
function jobStatusFor(patch: GbpSlotPatch): string {
  if (patch.status === 'published') return 'published'
  return patch.status === 'planned' ? 'skipped' : 'failed'
}

// ─── Publishing Job ─────────────────────────────────────────────────────────────

async function publishPendingGenerations(): Promise<void> {
  const config = JOB_CONFIGS.publish
  const pending = await listPendingPublishGenerations()

  log('INFO', 'publish', `Found ${pending.length} pending publications`)

  // The catch-up cap for this job lives in listPendingPublishGenerations (oldest
  // first, LIMIT). A full page therefore means "there may be more waiting", and
  // that has to be said out loud — from here a drained queue and a saturated one
  // look identical.
  if (pending.length >= PUBLISH_PAGE_SIZE) {
    log('WARN', 'publish', `Publication queue returned a full page (${PUBLISH_PAGE_SIZE}) — the rest is deferred to the next tick`)
  }

  // One page at a time PER SITE, sites in parallel. Three pages pushed at once
  // to the same GitHub branch race on its tip: the first commit lands, the two
  // others are refused with "409 is at <sha> but expected <sha>" and come back
  // next tick as errors. WordPress has no such race, but nothing is gained by
  // flooding one site either.
  const bySite = new Map<string, typeof pending>()
  for (const gen of pending) {
    const key = gen.site_id ?? gen.id
    bySite.set(key, [...(bySite.get(key) ?? []), gen])
  }
  const sites = [...bySite.values()]
  for (let i = 0; i < sites.length; i += config.concurrency) {
    await Promise.allSettled(
      sites.slice(i, i + config.concurrency).map(async (queue) => {
        for (const gen of queue) await publishGeneration(gen, config)
      })
    )
  }
}

/**
 * Carry to production the pages a previous tick left on the publication branch.
 *
 * A Next.js page is committed to the site's branch, and merged into the branch
 * the host deploys only once the host's build is green. When the verdict was
 * still pending at the end of the wait, the page stayed on the branch — written,
 * not live. This reads the verdict again, one call per site since the branch
 * tip is shared, and finishes the job. A red build leaves the page where it is,
 * with the reason on the row.
 */
async function promotePendingPublications(): Promise<void> {
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from('generations')
    .select('id, slug, publish_notes, site:sites!inner(*)')
    .eq('status', 'published')
    .eq('publish_live', false)
    .eq('site.type', 'nextjs')
    .eq('site.auto_promote', true)
    .not('site.github_branch', 'is', null)
  if (error) throw new Error(error.message)

  type Row = { id: string; slug: string | null; publish_notes: string[] | null; site: Site }
  const rows = (data ?? []) as unknown as Row[]
  if (rows.length === 0) return

  const bySite = new Map<string, Row[]>()
  for (const row of rows) bySite.set(row.site.id, [...(bySite.get(row.site.id) ?? []), row])

  for (const queue of bySite.values()) {
    const site = queue[0].site
    const branch = site.github_branch as string
    const promotion = await promoteToProduction({
      repoApi: `https://api.github.com/repos/${site.github_repo}`,
      headers: {
        Authorization: `token ${site.github_token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      head: branch,
      slug: queue.map((row) => row.slug ?? row.id).join(' /'),
      wait: NO_WAIT,
    })

    if (promotion.pending) continue

    for (const row of queue) {
      const kept = (row.publish_notes ?? []).filter((note) => !note.startsWith('Commitee sur'))
      if (promotion.promoted) {
        await updateGeneration(row.id, {
          publish_live: true,
          publish_notes: [...kept, `Mise en ligne au passage du ${new Date().toISOString().slice(0, 16)} apres build vert sur « ${branch} »`],
        }).catch(() => null)
      } else {
        const note = `Commitee sur « ${branch} » mais pas en ligne : ${promotion.reason ?? 'fusion refusee'}`
        await updateGeneration(row.id, { publish_notes: [...kept, note] }).catch(() => null)
      }
    }
    log(promotion.promoted ? 'INFO' : 'WARN', 'promote',
      `${site.name} : ${queue.length} page(s) ${promotion.promoted ? 'mise(s) en ligne' : `toujours sur « ${branch} » — ${promotion.reason}`}`,
      { siteId: site.id })
  }
}

type PendingPublishGeneration = Awaited<ReturnType<typeof listPendingPublishGenerations>>[number]

/**
 * Rebuild a publishable page from the scalar columns alone.
 *
 * Only reachable for rows generated before `page_payload` existed. The JSON-LD
 * schemas, FAQ items and internal links were never persisted for those rows and
 * cannot be recovered after the fact, so they are emitted empty — the caller
 * warns so these publications are visible rather than silently degraded.
 */
function buildLegacyPageFallback(gen: PendingPublishGeneration, content: string): GeneratedPage {
  // Counted on the text, not on the markup: the previous split counted every
  // tag as a word and reported a 400-word page as a 900-word one.
  const wordCount = countHtmlWords(content)

  return {
    title: gen.title || '',
    metaDescription: gen.meta_description || '',
    slug: gen.slug || '',
    focusKeyword: gen.focus_keyword || '',
    secondaryKeywords: [],
    ogTitle: gen.title || '',
    ogDescription: gen.meta_description || '',
    twitterTitle: gen.title || '',
    twitterDescription: gen.meta_description || '',
    htmlContent: content,
    schemaLocalBusiness: '{}',
    schemaFaqPage: '{}',
    schemaBreadcrumb: '{}',
    internalLinks: [],
    internalLinksHtml: [],
    faqItems: [],
    imageAlts: gen.image_alts || [],
    ctaText: '',
    targetLength: gen.campaign?.target_length || 800,
    estimatedWordCount: wordCount,
    readingTimeMinutes: Math.max(1, Math.ceil(wordCount / 200)),
  }
}

/**
 * Publish one generation, exactly once.
 *
 * The claim is a compare-and-swap, not the status test this job used to do: a
 * status read once at query time cannot protect anything, and a second push to
 * WordPress creates a second page rather than failing.
 */
async function publishGeneration(gen: PendingPublishGeneration, config: JobConfig): Promise<void> {
  if (!gen.site || !gen.content) return

  const claimed = await claimGenerationForPublishing(gen.id)
  if (!claimed) {
    log('DEBUG', 'publish', `Generation ${gen.id} already claimed by another run — skipped`)
    return
  }

  const site = gen.site
  const content = gen.content
  const startTime = Date.now()

  // Republish exactly what was generated. The scalar columns cannot carry
  // the JSON-LD schemas, the FAQ or the internal links, so rebuilding from
  // them means publishing a page stripped of all of them.
  const storedPage = gen.page_payload ?? buildLegacyPageFallback(gen, content)

  if (!gen.page_payload) {
    log('WARN', 'publish', 'No page_payload — publishing without schema/FAQ/internal links', {
      generationId: gen.id,
    })
  }

  // Last gate before an HTTP push, and the reason it exists here as well as at
  // generation time: a row can reach this job without ever having met the
  // pipeline — generated before it existed, or generated while one of its steps
  // was degraded. Cheap by construction (no model call, two indexed reads) and
  // it does not re-link: the page was already linked, injecting again would
  // append a second "see also" block to every page that waited a tick.
  const gate = await runPrePublishGate({
    page: storedPage,
    generationId: gen.id,
    pageType: (gen.page_type as PageType) ?? 'child',
    siteId: gen.site_id,
    siteUrl: site.url,
    campaign: gen.campaign,
  }).catch((error: unknown) => (error instanceof Error ? error : new Error(String(error))))

  // A crashed check keeps the page; it never publishes it (GEN-5). This used to
  // fail open — « publishing unchecked » — on the grounds that stranding the
  // claimed row would lose a finished page. Handing it back to `generated` loses
  // nothing: the next tick claims it again and re-runs this check, which costs
  // no model call. A check that crashes on every tick is a bug to fix, and the
  // execution log says so each time; it is never a reason to push unchecked.
  if (gate instanceof Error) {
    const message = `Contrôle avant publication indisponible, page gardée : ${gate.message}`.slice(0, 2000)
    log('ERROR', 'publish', `Pre-publish gate crashed for generation ${gen.id} — page kept, not published`, {
      siteId: gen.site_id,
    }, gate)

    await updateGeneration(gen.id, { status: 'generated' }).catch(() => null)
    await logJobExecution({
      job_type: 'publish',
      job_id: gen.id,
      campaign_id: gen.campaign_id || undefined,
      generation_id: gen.id,
      status: 'failed',
      error_message: message,
      duration_ms: Date.now() - startTime,
    })
    return
  }

  logPipelineReport('publish', gate, { generationId: gen.id, siteId: gen.site_id })

  if (!gate.publishable) {
    const outcome = await markGenerationRejected(gen.id, gate.reasons).catch(async error => {
      log('ERROR', 'publish', `Generation ${gen.id} refused but could not be marked rejected`, {
        reasons: gate.reasons,
      }, error instanceof Error ? error : new Error(String(error)))

      // The claim left the row in `publishing`, a status this job never reads
      // back. Handing it to `generated` keeps it in the queue: the next tick
      // re-runs the same gate and tries to record the rejection again, instead
      // of the row vanishing from every list in the product.
      await updateGeneration(gen.id, {
        status: 'generated',
        error_message: gate.reasons.join(' | ').slice(0, 2000),
      }).catch(() => null)

      return null
    })

    await logJobExecution({
      job_type: 'publish',
      job_id: gen.id,
      campaign_id: gen.campaign_id || undefined,
      generation_id: gen.id,
      status: outcome?.status ?? 'rejected',
      error_message: gate.reasons.join(' | ').slice(0, 2000),
      duration_ms: Date.now() - startTime,
    })
    return
  }

  const page = gate.page

  // Deliberately ONE attempt, only a timeout — no retry loop around the push.
  // A retry loop cannot tell "the push failed" from "the push worked and the
  // status write failed", and re-pushing the second case creates a duplicate
  // page that nothing will ever clean up. The tick itself is the retry.
  //
  // The gate already ran above, on this exact page: `publishPage` is told so
  // rather than paying for it twice and risking a different verdict.
  const { outcome, record } = await publishPage({
    site,
    page,
    pageType: (gen.page_type as PageType) ?? undefined,
    intent: (gen.campaign?.publish_status || 'draft') === 'publish' ? 'publie' : 'brouillon',
    generationId: gen.id,
    // Tells "the page we already wrote" from "a page belonging to the owner".
    // Without it a republication is refused as an occupied slug.
    knownRemoteId: gen.published_page_id ?? undefined,
    recovering: (gen.error_message ?? '').startsWith(RECOVERY_MARK),
    gateAlreadyRan: true,
  }).catch((error): { outcome: PublishOutcome; record?: undefined } => ({
    outcome: {
      ok: false,
      error: error instanceof Error ? error.message : 'Erreur publication',
      // Unknown, and the safe reading of unknown is "nothing was written" only
      // because the connectors report `written` themselves when they got
      // through. A throw here is a bug in our own code, not a half-push.
      written: false,
      live: false,
      discoverable: false,
      notes: [],
    },
  }))

  if (!outcome.ok) {
    const message = outcome.refusal?.message ?? outcome.error ?? 'Erreur publication'

    // THE anti-duplicate rule.
    //
    // Back to `generated` ONLY when nothing reached the destination. If the
    // content is already there, requeuing is how a second page appears — and on
    // WordPress, where a create is not idempotent, that second page is real,
    // numbered `-2`, and nothing ever cleans it up. `publishPage` has already
    // recorded the row in that case.
    //
    // A deliberate REFUSAL is not a transient failure either. An occupied slug
    // or a redirected URL will be just as occupied in fifteen minutes: requeuing
    // turns a decision into a log line every quarter of an hour, forever. It
    // needs a human to change the slug, so it goes to `failed` with the reason.
    if (outcome.refusal) {
      await updateGeneration(gen.id, { status: 'failed', error_message: message }).catch(() => null)
      log('WARN', 'publish', `Generation ${gen.id} refusee (${outcome.refusal.kind}) — intervention requise`, {
        siteId: gen.site_id,
      })
    } else if (!outcome.written) {
      await updateGeneration(gen.id, { status: 'generated', error_message: message }).catch(() => null)
    } else {
      log('ERROR', 'publish', `Generation ${gen.id} a atteint la destination mais la suite a echoue — PAS de nouvelle tentative`, {
        siteId: gen.site_id,
        pageUrl: outcome.pageUrl,
      })
    }

    log('ERROR', 'publish', `Generation ${gen.id} could not be published`, {
      siteId: gen.site_id,
      written: outcome.written,
    }, new Error(message))

    await logJobExecution({
      job_type: 'publish',
      job_id: gen.id,
      campaign_id: gen.campaign_id || undefined,
      generation_id: gen.id,
      status: 'failed',
      error_message: message,
      duration_ms: Date.now() - startTime,
    })
    return
  }

  const publishedUrl = outcome.pageUrl

  // Said out loud rather than inferred from a green log line: a page committed
  // to an unpromoted branch, or saved as a WordPress draft, is published from
  // the engine's side and invisible from a visitor's.
  if (!outcome.live) {
    log('WARN', 'publish', `Generation ${gen.id} publiee mais PAS en ligne`, {
      siteId: gen.site_id,
      mode: outcome.mode,
      notes: outcome.notes,
    })
  }
  for (const problem of record?.problems ?? []) {
    log('WARN', 'publish', `Generation ${gen.id} : ${problem}`, { siteId: gen.site_id })
  }

  await logJobExecution({
    job_type: 'publish',
    job_id: gen.id,
    campaign_id: gen.campaign_id || undefined,
    generation_id: gen.id,
    status: 'published',
    published_url: publishedUrl,
    duration_ms: Date.now() - startTime,
  })
}

// ─── Campaign Job ────────────────────────────────────────────────────────────────

async function runDueCampaigns(): Promise<void> {
  const config = JOB_CONFIGS.campaign
  const allCampaigns = await listDueCampaigns()

  log('INFO', 'campaign', `Found ${allCampaigns.length} due campaigns`)

  // Oldest due date first, so a backlog drains in the order it accumulated.
  const campaigns = [...allCampaigns]
    .sort((a, b) => (a.next_run_at || '').localeCompare(b.next_run_at || ''))
    .slice(0, MAX_CAMPAIGNS_PER_RUN)

  if (allCampaigns.length > campaigns.length) {
    log('WARN', 'campaign', `Catch-up capped: ${campaigns.length}/${allCampaigns.length} campaigns this run`, {
      deferredToNextTick: allCampaigns.length - campaigns.length,
      cap: MAX_CAMPAIGNS_PER_RUN,
    })
  }

  // Kept sequential — campaign concurrency is 1 by configuration — but each
  // campaign is isolated. A failed run used to throw its way out of this loop
  // and skip every campaign queued behind the failing one: one broken site
  // silently froze all the others.
  //
  // One attempt per tick, like the editorial slots and for the same reason: a
  // generation cannot be cancelled, so an in-tick retry races the attempt it was
  // meant to replace. A failed run leaves `next_run_at` untouched, so the
  // campaign simply stays due and is picked up again at the next tick.
  for (const campaign of campaigns) {
    try {
      await runWithConcurrencyControl(`campaign_${campaign.id}`, async () => {
        const generationId = await openGeneration(campaign)
        await withTimeout(runCampaignNow(campaign, { generationId }), config.timeoutMs, `campaign_${campaign.id}`)
      })
    } catch (error) {
      log('ERROR', 'campaign', `Campaign ${campaign.id} failed — remaining campaigns unaffected, retried next tick`, {
        campaignId: campaign.id,
      }, error instanceof Error ? error : new Error(String(error)))
    }
  }
}

// ─── Main Campaign Runner ───────────────────────────────────────────────────────

interface RunOverride {
  targetKeyword?: string
  targetCity?: string
  planBrief?: PlanItemBrief
  /**
   * Write into this `generations` row instead of creating one.
   *
   * The scheduler opens the row itself, before starting the run: it needs the id
   * to link the slot even when the run never returns, and it must be the one
   * deciding how many rows a slot may create. Left out, this function creates its
   * own row — the manual "run now" path.
   */
  generationId?: string
  /**
   * The site as the scheduler just read it, to check the slot's subject before
   * opening the row (L13). Handed down so the run does not read it twice.
   */
  inventory?: SiteInventory
}

/**
 * Resolved the same way by the caller that opens the row and by the run itself.
 *
 * Through lib/geo/scope.ts: a national campaign runs with no town — never its
 * department, never « Aube ». Every run writes a page (M2, TYP-1): the type a
 * slot or a campaign still carries is history, not an instruction.
 */
function resolveRunTarget(campaign: Campaign, override?: RunOverride): { city: string; pageType: PageType } {
  return {
    city: resolveTargetCity(campaign, override?.targetCity),
    pageType: NEW_PAGE_TYPE,
  }
}

/**
 * Open the single `generations` row a scheduled run is allowed to fill.
 *
 * Called before the run starts so the id exists whatever happens next: the slot
 * can be linked to it immediately, and a run that dies mid-flight still leaves a
 * traceable row instead of a new one on every attempt.
 */
async function openGeneration(campaign: Campaign, override?: RunOverride): Promise<string> {
  const { city, pageType } = resolveRunTarget(campaign, override)

  const generation = await createGeneration({
    campaign_id: campaign.id,
    site_id: campaign.site_id,
    city,
    page_type: pageType,
    status: 'generating',
    ai_model: campaign.ai_model,
  })

  return generation.id
}

/**
 * The research sheet in one line of the log: what reached the writer, and what
 * could not be read. A WARN when a source failed, so a missing SerpApi key or
 * an exhausted quota shows up on every page instead of on none.
 */
function logSearchResearch(research: SearchResearch, context: Record<string, unknown>): void {
  log(research.failures.length > 0 ? 'WARN' : 'INFO', 'campaign', 'Fiche de recherche de la page', {
    ...context,
    query: research.query,
    questions: research.questions.length,
    questionsSetAside: research.setAside?.map((question) => `${question.reason}: ${question.text}`) ?? [],
    relatedSearches: research.relatedSearches.length,
    suggestions: research.suggestions.length,
    vocabulary: research.vocabulary.length,
    form: formOfResearch(research)?.dominant ?? null,
    commonSections: research.commonSections?.length ?? 0,
    competitors: research.competitors.length,
    medianWordCount: research.medianWordCount,
    failures: research.failures.map((failure) => `${failure.source}: ${failure.cause}`),
  })
}

export interface RunCampaignResult {
  generationId: string
  city: string
  publishedUrl?: string
  /**
   * Present when the post-generation pipeline refused the page — after its
   * regenerations, when the refusal comes from the gate (the first reason then
   * opens with « Refusée après N tentatives : »).
   *
   * Deliberately a return value rather than a thrown error: throwing would put
   * the slot back in the retry budget and pay for yet more generations of a page
   * that has already had its attempts and needs a human. The page itself is
   * stored and the generation row carries the same reasons.
   */
  rejected?: {
    reasons: string[]
    status: 'rejected' | 'failed'
    /**
     * Set when the refusal says the SUBJECT is taken on the site (L13): the
     * slot can then change subject instead of waiting for a human.
     */
    subjectTaken?: TakenSubject
  }
}

/**
 * How many times a page the gate refused is written again, with the refusal
 * reasons as its correction list, before it is parked for a human: 2, i.e.
 * three attempts in all. Each one is a full generation (1-3 minutes, the bulk of
 * a page's token cost), which is what JOB_CONFIGS' 15-minute timeouts budget for.
 */
const MAX_REGENERATIONS = 2

/**
 * No new attempt starts once the run is this old.
 *
 * Ten minutes leaves a full generation's worth of margin under the 15-minute
 * scheduler timeout: a regeneration started later would most likely outlive it,
 * and a timed-out run leaves its slot in `generating` for the reaper instead of
 * closing it with its verdict.
 */
const REGENERATION_DEADLINE_MS = 10 * 60_000

/** The refusal reasons, the first one saying how many attempts were spent. */
function withAttemptCount(reasons: readonly string[], attempts: number): string[] {
  const prefix = `Refusée après ${attempts} tentative${attempts > 1 ? 's' : ''} : `
  if (reasons.length === 0) return [prefix.trimEnd()]
  return [`${prefix}${reasons[0]}`, ...reasons.slice(1)]
}

/**
 * What a refusal says about the SUBJECT, when it says it is taken (L13): the
 * planned keyword, the identity codes, the pages that hold it, and the
 * research sheet already read — the first place to look for another query.
 * Undefined for a refusal about how the page was written.
 */
function takenSubjectOf(
  keyword: string,
  report: Pick<PipelineReport, 'reasons' | 'duplicateVerdict'>,
  research: SearchResearch
): TakenSubject | undefined {
  const codes = subjectTakenCodes(report.reasons)
  if (codes.length === 0) return undefined

  const pages = (report.duplicateVerdict?.matches ?? [])
    .filter((match) => SUBJECT_TAKEN_CODES.has(match.code))
    .map((match) => match.entryPath)
    .filter(Boolean)

  return {
    keyword,
    codes,
    pages: [...new Set(pages)],
    research: {
      relatedSearches: research.relatedSearches,
      suggestions: research.suggestions,
      questions: research.questions.map((question) => question.text),
    },
  }
}

/**
 * Close a run that never reached the model, because the address was taken.
 *
 * The ONLY new refusal in this file, and the cheapest one it can make: it
 * happens before the first token, so it costs a row update and a log line
 * instead of a page. `failed` rather than `rejected` because nothing was
 * produced — there is no content to review, only an address to change — and
 * `refusal_kind` is what tells this deliberate decision apart from a breakage:
 * a breakage retries itself, a refusal waits for a human.
 *
 * Never throws. A refusal that could not be recorded is still a refusal, and
 * turning it into an exception would put the slot back in the retry budget to
 * hit the same occupied address fifteen minutes later.
 */
async function refuseBeforeGenerating(
  campaign: Campaign,
  generationId: string,
  city: string,
  startTime: number,
  message: string,
  subjectTaken: TakenSubject
): Promise<RunCampaignResult> {
  await updateGeneration(generationId, {
    status: 'failed',
    refusal_kind: 'occupe',
    error_message: message.slice(0, 2000),
  }).catch(() => null)

  log('WARN', 'campaign', 'Adresse occupee — aucune generation demandee au modele', {
    campaignId: campaign.id,
    generationId,
    siteId: campaign.site_id,
    reason: message,
  })

  // The schedule still advances: this run happened, it decided, and leaving the
  // campaign due would replay the same refusal on the next tick.
  await updateCampaignSchedule(campaign.id, {
    last_run_at: new Date().toISOString(),
    next_run_at: computeNextRunAt(campaign) || undefined,
  }).catch(() => null)

  await logJobExecution({
    job_type: 'campaign',
    job_id: campaign.id,
    generation_id: generationId,
    status: 'refused',
    error_message: message.slice(0, 2000),
    duration_ms: Date.now() - startTime,
  })

  return { generationId, city, rejected: { reasons: [message], status: 'failed', subjectTaken } }
}

export async function runCampaignNow(
  campaign: Campaign,
  override?: RunOverride
): Promise<RunCampaignResult> {
  const { city, pageType } = resolveRunTarget(campaign, override)
  const startTime = Date.now()

  // ONE read of what the site already carries, before anything is spent.
  //
  // This replaces `getSiteContext`, which pulled the full HTML of every
  // generation over the wire to extract three arrays of strings. It never
  // throws: an unreadable site comes back blind, and a blind inventory still
  // generates — it just says so, and pays for a probe below.
  const inventory: SiteInventory = override?.inventory ?? (campaign.site_id
    ? await loadSiteInventory(campaign.site_id)
    : blindInventory('', 'jamais-analyse'))

  // The scheduler opens the row itself (see openGeneration); only the manual
  // "run now" path arrives here without one.
  const generationId = override?.generationId ?? (await createGeneration({
    campaign_id: campaign.id,
    site_id: campaign.site_id,
    city,
    page_type: pageType,
    status: 'generating',
    ai_model: campaign.ai_model,
  })).id

  /** Set once the page is in the row: from there on, a failure must not give the address back. */
  let contentStored = false

  try {
    const mainKeyword = override?.planBrief?.target_keyword
      || override?.targetKeyword
      || `${campaign.business_type} ${city}`

    // ─── The address, decided BEFORE the first token ──────────────────────
    //
    // The slug used to be an output of the model, written in the same UPDATE as
    // the HTML at the end of this function. `updateGeneration` throws on a
    // Supabase error, so a slug collision failed the WHOLE update and lost a
    // page that had already been paid for. Now it is written alone, first, and
    // the partial unique index (site_id, slug) arbitrates: the loser learns it
    // lost before spending a cent.
    const reservation = await reserveSlug({
      siteId: campaign.site_id || '',
      generationId,
      city,
      slugInput: {
        proposed: override?.planBrief?.proposed_slug,
        focusKeyword: mainKeyword,
        title: override?.planBrief?.proposed_title,
        city,
        businessType: campaign.business_type,
      },
      inventory,
      // Editorial order, not technical order: a district named by the brief
      // tells two sibling pages apart far better than the trade does, and the
      // trade is the same word on every page of the campaign.
      //
      // Never the search intent: « informationnelle » is a label of the brief,
      // not a word anyone types, and it gave /informationnelle-demoussage-… (30/11).
      disambiguators: [
        override?.planBrief?.required_entities?.[0] ?? '',
        campaign.business_type,
      ].filter(Boolean),
    })

    if (!reservation.ok) {
      return await refuseBeforeGenerating(campaign, generationId, city, startTime, reservation.message, {
        keyword: mainKeyword,
        codes: ['SLUG_COLLISION'],
        pages: [reservation.occupiedBy],
      })
    }

    // ─── The probe, only when our memory is not enough ────────────────────
    //
    // The inventory answers "is this address taken?" without touching the
    // network, and that is the right answer while it is FRESH. Past that it
    // describes a site that no longer exists — the owner published, renamed,
    // redirected — so the question is asked of the site itself. Two or three
    // HTTP requests against the price of a page written on top of one that
    // ranks.
    //
    // A probe that fails answers `free: true`: absence of evidence is not
    // evidence of occupancy, and the engine is never stopped because an
    // external source is missing.
    if (inventory.freshness.state !== 'fresh' && campaign.site) {
      const probe = await probeSlugFree(campaign.site, reservation.slug)
      if (!probe.free) {
        return await refuseBeforeGenerating(
          campaign,
          generationId,
          city,
          startTime,
          probe.message
            ?? `/${reservation.slug} est deja occupee sur le site (inventaire ${inventory.freshness.state}).`,
          { keyword: mainKeyword, codes: ['SLUG_COLLISION'], pages: [`/${reservation.slug}`] }
        )
      }
      if (probe.reason === 'inconnu') {
        log('WARN', 'campaign', "Sonde d'occupation sans reponse — generation poursuivie", {
          generationId,
          siteId: campaign.site_id,
          slug: reservation.slug,
        })
      }
    }

    // The pages of the site closest to this subject, in the model's own words.
    //
    // On the REAL focus keyword, never on an empty topic: `findSimilar` returns
    // nothing at all for empty content, so a blank subject would silently show
    // the model no neighbour and prove nothing.
    const inventoryNeighbours = campaign.site_id
      ? await nearestExistingEntries(campaign.site_id, mainKeyword, inventory, MAX_PROMPT_NEIGHBOURS)
      : []

    // Get Google context if available
    const googleContext = campaign.site_id
      ? await getGoogleContext(campaign.site_id).catch(() => null)
      : null

    // What the business sells, validated by its owner (M1, OFF-3). A draft or a
    // missing sheet reads as null, and the page is written as before M1.
    const offer = await getValidatedOffer(campaign.id)

    // The department of THIS town, not the one typed in the campaign form: a
    // campaign over Troyes and Reims writes « Reims (Marne) » (lib/geo/departments.ts).
    const department = await resolveCityDepartment(campaign, city)

    // ─── What people search for, on THIS page's keyword (SERP-1 à SERP-4) ─
    //
    // Google, the search boxes and the pages that rank, read on the final
    // keyword just before writing (décision 33) — never on the plan's root
    // queries; the questions that do not concern the page or the offer are set
    // aside before the writer sees them (R7). Read ONCE: every regeneration
    // below is written from the same sheet. It never throws (§ 3.10): a page is
    // never held back because Google or Bing did not answer; it is written with
    // what was read, and the sheet says what was not.
    const searchResearch = await readSearchResearch({
      keyword: mainKeyword,
      city,
      communes: targetCommunes(campaign.communes),
      department,
      siteUrl: campaign.site?.url || '',
      businessName: campaign.business_name,
      businessType: campaign.business_type,
      offer,
    })
    logSearchResearch(searchResearch, { generationId, campaignId: campaign.id })

    // What every attempt at this page is generated from. Built ONCE: a
    // regeneration differs from the first attempt by its `revisionFeedback` and
    // by nothing else — same reserved slug, same neighbours, same brief, same
    // Google context — so the page it produces is the same page, corrected.
    const generationOptions: PageTypeGenerateOptions = {
      pageType,
      city,
      department,
      businessType: campaign.business_type,
      businessName: campaign.business_name,
      keywords: override?.targetKeyword
        ? [override.targetKeyword, ...campaign.keywords]
        : campaign.keywords,
      siteUrl: campaign.site?.url || '',
      targetLength: campaign.target_length,
      model: campaign.ai_model,
      enableExternalLinks: campaign.enable_external_links ?? true,
      externalLinkCount: campaign.external_link_count ?? 3,
      reservedSlug: reservation.slug,
      inventoryNeighbours,
      inventoryFreshness: inventory.freshness,
      // Always a creation on this path today. A refresh is decided by the
      // planner, not by the runner, and it never reaches the generator without
      // a human having asked for it.
      action: { kind: 'create' },
      planBrief: override?.planBrief,
      googleContext,
      // Without these two the RAG context is never built: generateSeoPage gates
      // the whole retrieval step on `siteId` being present. Omitting them here
      // is what made the taxonomy, competitor, Google and vector-store context
      // dead weight on the scheduled path — the one path that matters.
      siteId: campaign.site_id,
      campaignId: campaign.id,
      searchResearch,
      offer,
    }

    const logGeneration = (candidate: GeneratedSeoPage, attempt: number): void => {
      if (candidate.ragStats) {
        log('INFO', 'campaign', 'RAG context used for generation', {
          generationId,
          attempt,
          sources: candidate.ragStats.sourcesUsed,
          keywords: candidate.ragStats.keywordsIncluded,
          links: candidate.ragStats.linksSuggested,
          buildMs: candidate.ragStats.buildTimeMs,
        })
      } else {
        log('WARN', 'campaign', 'Generated without RAG context', {
          generationId,
          attempt,
          siteId: campaign.site_id,
        })
      }
    }

    // ─── Post-generation pipeline ─────────────────────────────────────────
    //
    // Everything between "the model answered" and "the page goes online":
    // the length is measured instead of believed, the internal mesh is built
    // and then proven against the pages that really exist, and a blocking gate
    // decides. `page` from here on is the vetted page, and it is the only one
    // that is stored or pushed.
    //
    // The `catch` is the last line of defence for the rule that governs this
    // whole file: an unexpected failure must never lose a page that has already
    // been generated and paid for. If the pipeline itself breaks on the FIRST
    // attempt, the raw page is stored — and NOT published from here (GEN-5): it
    // waits in `generated` for the publishing job, whose own check runs before
    // any push. It used to go online unchecked.
    const judge = (candidate: GeneratedSeoPage, attempt: number) => runPostGenerationPipeline({
      page: candidate,
      generationId,
      pageType,
      siteId: campaign.site_id,
      siteUrl: campaign.site?.url || '',
      campaign,
      planBrief: override?.planBrief,
      city,
      // Whether a phone number and a street address may appear at all: without
      // a profile, the generator was told to write none, and the audit holds it
      // to that (INVENTED_NAP).
      hasGoogleBusinessProfile: Boolean(googleContext?.gbp),
      // Handed down rather than re-read: it was loaded at the top of this
      // function to reserve the address, and the pipeline needs exactly the
      // same rows for the internal mesh. The SAME object for every attempt,
      // which is also what lets the pipeline buy the duplicate neighbours once.
      inventory,
      intent: 'create',
    }).catch(error => {
      log('ERROR', 'campaign', 'Post-generation pipeline crashed — page kept as generated', {
        generationId,
        campaignId: campaign.id,
        attempt,
      }, error instanceof Error ? error : new Error(String(error)))
      return null
    })

    let generated = await generateSeoPage(generationOptions)
    logGeneration(generated, 1)
    let report = await judge(generated, 1)
    if (report) logPipelineReport('campaign', report, { generationId, campaignId: campaign.id, attempt: 1 })
    let attempts = 1

    // ─── Regeneration with feedback ───────────────────────────────────────
    //
    // The owner's decision of 2026-10-17: a page that does not pass every SEO
    // and GEO rule is not parked, it is REWRITTEN. The model gets the blocking
    // reasons of the attempt it just made — each one an instruction (see
    // lib/pipeline/seo-audit.ts) — and writes the page again, at the same
    // reserved address, on the same keyword, judged by the same pipeline against
    // the same inventory. Only a page refused 1 + MAX_REGENERATIONS times goes to
    // the rejection path below and waits for a human. Since L12b, a page refused
    // only for what it lacks is COMPLETED instead of rewritten (targeted
    // revision, below), within the same budget.
    //
    // Three ways out of the loop besides success, none of which loses a page:
    //   - the regeneration itself throws (provider down, unusable JSON): the last
    //     refused version is kept and rejected, as before this loop existed;
    //   - its pipeline crashes: the refused predecessor is kept rather than the
    //     newcomer stored UNCHECKED — the fallback above keeps a first attempt
    //     that has nothing else, not a correction of a refused page;
    //   - the run is past REGENERATION_DEADLINE_MS: a new attempt would most
    //     likely outlive the scheduler's timeout and leave the slot to the reaper.
    //
    // A targeted revision that came back unusable is not tried again: the next
    // attempt is a full rewrite (§ 3.12).
    let targetedRevisionFailed = false

    while (report && !report.publishable && attempts <= MAX_REGENERATIONS) {
      if (!isRegenerable(report.reasons)) {
        log('WARN', 'campaign', 'Page refusée pour une raison que la réécriture ne corrige pas — pas de régénération', {
          generationId,
          campaignId: campaign.id,
          reasons: report.reasons,
        })
        break
      }

      if (Date.now() - startTime > REGENERATION_DEADLINE_MS) {
        log('WARN', 'campaign', 'Page refusée — plus de temps pour une nouvelle régénération', {
          generationId,
          campaignId: campaign.id,
          attempts,
          elapsedMs: Date.now() - startTime,
        })
        break
      }

      // ─── Targeted revision (SERP-6, décision 37) ──────────────────────
      //
      // A page refused only for what it LACKS — its length, and from L12d the
      // questions it leaves unanswered — gets the missing sections, inserted
      // where they belong; the rest of the page does not move. It counts as
      // one attempt of the same budget. Anything else (duplicate, title or meta
      // too close, broken schema) is a full rewrite, as before.
      const gaps = targetedRevisionFailed
        ? null
        : planTargetedRevision({
          reasons: report.reasons,
          measurement: report.measurement,
          coverage: report.coverage,
          html: generated.htmlContent,
          faqQuestions: (generated.faqItems ?? []).map(item => item.q),
        })

      let candidate: GeneratedSeoPage
      if (gaps) {
        log('WARN', 'campaign', `Page refusée — révision ciblée ${attempts}/${MAX_REGENERATIONS}`, {
          generationId,
          campaignId: campaign.id,
          reasons: report.reasons,
          missingWords: gaps.missingWords,
          thinSections: gaps.thinSections,
          questions: gaps.questions,
        })

        const revision = await reviseMissingSections({ page: generated, gaps, options: generationOptions })
        attempts++

        if (!revision.usable) {
          targetedRevisionFailed = true
          log('WARN', 'campaign', 'Révision ciblée inexploitable — la tentative suivante réécrit la page', {
            generationId,
            campaignId: campaign.id,
            attempts,
            cause: revision.cause,
          })
          continue
        }

        log('INFO', 'campaign', `Révision ciblée : ${revision.inserted.length} section(s) ajoutée(s)`, {
          generationId,
          campaignId: campaign.id,
          attempts,
          inserted: revision.inserted.map(section => `${section.placement}: ${section.heading}`),
          refused: revision.refused.map(entry => `${entry.after || '?'}: ${entry.reason}`),
        })
        candidate = revision.page
      } else {
        const revisionFeedback = report.reasons
        log('WARN', 'campaign', `Page refusée — régénération ${attempts}/${MAX_REGENERATIONS}`, {
          generationId,
          campaignId: campaign.id,
          reasons: revisionFeedback,
        })

        try {
          candidate = await generateSeoPage({ ...generationOptions, revisionFeedback })
        } catch (error) {
          log('ERROR', 'campaign', `Régénération ${attempts}/${MAX_REGENERATIONS} impossible — la dernière version refusée est conservée`, {
            generationId,
            campaignId: campaign.id,
          }, error instanceof Error ? error : new Error(String(error)))
          break
        }

        attempts++
        logGeneration(candidate, attempts)
      }

      const candidateReport = await judge(candidate, attempts)
      if (!candidateReport) {
        log('ERROR', 'campaign', 'Régénération non vérifiable — la dernière version refusée est conservée', {
          generationId,
          campaignId: campaign.id,
          attempts,
        })
        break
      }

      logPipelineReport('campaign', candidateReport, { generationId, campaignId: campaign.id, attempt: attempts })
      generated = candidate
      report = candidateReport
    }

    const page = report?.page ?? generated

    // What the generator itself flagged, said out loud. The gate decides what
    // blocks (see BLOCKING_ANOMALY_FIELDS); this line exists so a model that
    // starts dropping a field is visible in the logs before it is visible in the
    // rejection rate.
    if (generated.anomalies && generated.anomalies.length > 0) {
      const blocking = generated.anomalies.filter(anomaly => anomaly.severity === 'blocking')
      log(blocking.length > 0 ? 'WARN' : 'DEBUG', 'campaign', `Generateur : ${generated.anomalies.length} anomalie(s) signalee(s)`, {
        generationId,
        campaignId: campaign.id,
        anomalies: generated.anomalies.map(anomaly => `${anomaly.severity}/${anomaly.field}: ${anomaly.reason}`),
      })
    }

    // What the duplicate check concluded, filed as evidence.
    //
    // Written whether or not it blocked: an observation that found nothing is
    // still proof that the check ran, and a rejection rate computed on rows that
    // only exist when they blocked would read 100 % for ever.
    //
    // The FINAL attempt's verdict, and only that one — it describes the page
    // that is stored. Filing an earlier attempt's would also leave
    // `refusal_kind = 'duplicat'` behind (persistDuplicateVerdict sets it and
    // never clears it) on a row whose corrected page shipped clean.
    if (report?.duplicateVerdict) {
      await persistDuplicateVerdict(generationId, report.duplicateVerdict)
    }

    // Update generation with generated content.
    // `page_payload` carries the schemas, FAQ and internal links that have no
    // scalar column of their own; the deferred publishing job reads it back
    // instead of rebuilding a stripped-down page.
    //
    // NO `slug` HERE. This is the line the whole change turns on.
    //
    // The slug was written in this very update, alongside the HTML, and
    // `updateGeneration` throws on a Supabase error (lib/db.ts): a collision on
    // the unique index therefore failed the ENTIRE update and threw away a page
    // that had already been generated and paid for. The address is reserved at
    // the top of this function, alone, before a single token is spent. Putting
    // it back here "for safety" would undo all of it.
    await updateGeneration(generationId, {
      title: page.title,
      meta_description: page.metaDescription,
      focus_keyword: page.focusKeyword,
      content: page.htmlContent,
      external_links: page.externalLinks as unknown as Generation['external_links'],
      image_alts: page.imageAlts,
      page_payload: page,
      // The model that really wrote it: Claude, when OpenAI could not answer.
      ...(page.standInWriter ? { ai_model: page.standInWriter } : {}),
      // Always `generated` first, even when auto-publishing: it is the state the
      // publishing claim below transitions from, and the state the deferred job
      // needs to find if anything goes wrong from here on.
      status: 'generated',
    })
    contentStored = true

    if (page.standInWriter) {
      log('WARN', 'campaign', `Page rédigée par ${page.standInWriter} à la place de ${campaign.ai_model} : OpenAI ne répondait pas`, {
        generationId,
        campaignId: campaign.id,
      })
    }

    // Refused, every attempt spent: the content of the LAST attempt is already
    // stored above, so nothing is lost — the row only changes status. It is
    // moved OUT of `generated` on purpose: that is the status the deferred
    // publishing job reads, and leaving it there would publish, fifteen minutes
    // later, exactly what was just refused.
    if (report && !report.publishable) {
      const reasons = withAttemptCount(report.reasons, attempts)

      const outcome = await markGenerationRejected(generationId, reasons).catch(error => {
        log('ERROR', 'campaign', 'Page refused but the rejection could not be recorded', {
          generationId,
          campaignId: campaign.id,
          reasons,
        }, error instanceof Error ? error : new Error(String(error)))
        return null
      })

      // The schedule still advances: this run happened and was paid for, and a
      // campaign left due would generate the same page again on the next tick.
      await updateCampaignSchedule(campaign.id, {
        last_run_at: new Date().toISOString(),
        next_run_at: computeNextRunAt(campaign) || undefined,
      }).catch(() => null)

      await logJobExecution({
        job_type: 'campaign',
        job_id: campaign.id,
        generation_id: generationId,
        status: outcome?.status ?? 'rejected',
        error_message: reasons.join(' | ').slice(0, 2000),
        duration_ms: Date.now() - startTime,
      })

      return {
        generationId,
        city,
        rejected: {
          reasons,
          status: outcome?.status ?? 'rejected',
          subjectTaken: takenSubjectOf(mainKeyword, report, searchResearch),
        },
      }
    }

    let publishedUrl: string | undefined
    let publishClaimed = false
    /** `publishPage` already closed the row and handled indexing. */
    let recorded = false

    // Auto-publish if enabled.
    //
    // Guarded by the same compare-and-swap the deferred job uses, because this
    // row can have more than one candidate publisher: a generation that overran
    // its timeout is still running while the tick moved on. Only the winner of
    // the claim pushes.
    //
    // A publishing error is deliberately NOT rethrown either: the page exists and
    // is stored, so re-running the caller would pay for a second generation and
    // risk a second article. Leaving the row in `generated` hands it to the
    // deferred publishing job, which retries the push alone.
    if (campaign.auto_publish && campaign.site && report) {
      publishClaimed = await claimGenerationForPublishing(generationId).catch(() => false)
    } else if (campaign.auto_publish && campaign.site) {
      log('WARN', 'campaign', 'Contrôle planté à la rédaction — page gardée, contrôlée avant publication par la tâche de publication', {
        generationId,
        campaignId: campaign.id,
      })
    }

    if (publishClaimed && campaign.site) {
      const site = campaign.site
      try {
        // The gate ran on this page a few lines above, inside the generation
        // pipeline. `publishPage` also records the row and submits the page for
        // indexing — but only if it is actually reachable.
        const { outcome, record } = await publishPage({
          site,
          page,
          pageType,
          intent: campaign.publish_status === 'publish' ? 'publie' : 'brouillon',
          generationId,
          gateAlreadyRan: true,
        })

        if (outcome.ok) {
          publishedUrl = outcome.pageUrl
          recorded = true
          if (!outcome.live) {
            log('WARN', 'campaign', 'Page publiee mais PAS en ligne', {
              generationId,
              mode: outcome.mode,
              notes: outcome.notes,
            })
          }
          for (const problem of record?.problems ?? []) {
            log('WARN', 'campaign', problem, { generationId })
          }
        } else if (outcome.written) {
          // Reached the destination and failed afterwards. The deferred job must
          // NOT pick this up: a second push creates a second page.
          recorded = true
          log('ERROR', 'campaign', 'Page ecrite mais la suite a echoue — pas de nouvelle tentative', {
            generationId,
            pageUrl: outcome.pageUrl,
          })
        } else {
          throw new Error(outcome.refusal?.message ?? outcome.error ?? 'Erreur publication')
        }
      } catch (publishError) {
        log('ERROR', 'campaign', 'Inline publish failed — handed over to the deferred publishing job', {
          generationId,
          campaignId: campaign.id,
        }, publishError instanceof Error ? publishError : new Error(String(publishError)))
      }
    } else if (campaign.auto_publish && campaign.site) {
      log('WARN', 'campaign', 'Publishing claim not obtained — inline publish skipped', {
        generationId,
        campaignId: campaign.id,
      })
    }

    // Update generation and campaign schedule.
    //
    // Past this point the expensive, irreversible work is done. A database error
    // here must not send the caller back for another full generation, so it is
    // logged rather than thrown — at worst the row keeps its intermediate status
    // while the page itself is intact.
    //
    // The status is only rewritten when this run owns the row: the content write
    // above already left it in `generated`, and overwriting a status held by
    // whoever won the publishing claim would release their claim mid-push.
    const nextRunAt = computeNextRunAt(campaign)

    try {
      // Only when nothing wrote the row already. `publishPage` owns the status,
      // the publication date and the indexing whenever it ran; rewriting them
      // here would re-date the page and, worse, hand a written page back to the
      // deferred job as `generated`.
      if (publishClaimed && !recorded) {
        await updateGeneration(generationId, {
          status: 'generated',
          error_message: 'Publication non aboutie — reprise par le job de publication differee',
        })
      }

      await updateCampaignSchedule(campaign.id, {
        last_run_at: new Date().toISOString(),
        next_run_at: nextRunAt || undefined,
      })
    } catch (bookkeepingError) {
      log('ERROR', 'campaign', 'Page produced but its status could not be recorded', {
        generationId,
        campaignId: campaign.id,
        publishedUrl,
      }, bookkeepingError instanceof Error ? bookkeepingError : new Error(String(bookkeepingError)))
    }

    await logJobExecution({
      job_type: 'campaign',
      job_id: campaign.id,
      generation_id: generationId,
      status: publishedUrl ? 'published' : 'generated',
      published_url: publishedUrl,
      duration_ms: Date.now() - startTime,
    })

    return { generationId, city, publishedUrl }
  } catch (error) {
    // Swallowed on purpose: if the status write fails too, the caller still has
    // to see the original error rather than a database error masking it. A run
    // that died before its page was stored gives its address back (failed-run.ts).
    await updateGeneration(generationId, failedRunUpdate(error, contentStored)).catch(() => null)

    await logJobExecution({
      job_type: 'campaign',
      job_id: campaign.id,
      generation_id: generationId,
      status: 'failed',
      error_message: error instanceof Error ? error.message : 'Unknown error',
      duration_ms: Date.now() - startTime,
    })

    throw error
  }
}

// ─── Job Execution Logging ─────────────────────────────────────────────────────

interface JobExecutionLog {
  job_type: string
  job_id: string
  campaign_id?: string
  generation_id?: string
  status: string
  published_url?: string
  error_message?: string
  /** Elapsed milliseconds. Not a timestamp — it used to be `Date.now()`. */
  duration_ms: number
}

async function logJobExecution(entry: JobExecutionLog): Promise<void> {
  const supabase = createServiceClient()
  const { error } = await supabase.from('job_executions').insert({
    job_type: entry.job_type,
    job_id: entry.job_id,
    campaign_id: entry.campaign_id,
    generation_id: entry.generation_id,
    status: entry.status,
    published_url: entry.published_url,
    error_message: entry.error_message,
    duration_ms: entry.duration_ms,
    executed_at: new Date().toISOString(),
  })

  // Never fatal — but never silent either: supabase-js returns the error instead
  // of throwing, so a missing table or a schema drift would erase the whole audit
  // trail without a single line anywhere.
  if (error) {
    log('WARN', 'job_executions', 'Could not record job execution', {
      jobType: entry.job_type,
      jobId: entry.job_id,
      reason: error.message,
    })
  }
}

// ─── Log Management ────────────────────────────────────────────────────────────

function cleanupOldLogs(): void {
  const cutoff = new Date()
  cutoff.setDate(cutoff.getDate() - 7) // Keep 7 days of logs

  const supabase = createServiceClient()
  supabase.from('job_executions')
    .delete()
    .lt('executed_at', cutoff.toISOString())
    .then(() => {
      log('INFO', 'cleanup', `Cleaned up job executions older than ${cutoff.toISOString()}`)
    })

  // Clear in-memory logs older than 1 hour
  const oneHourAgo = Date.now() - 3600000
  while (jobLogs.length > 0 && new Date(jobLogs[0].timestamp).getTime() < oneHourAgo) {
    jobLogs.shift()
  }
}

export function getJobLogs(limit = 100): LogEntry[] {
  return jobLogs.slice(-limit)
}

export function getRunningJobs(): Array<{ jobId: string; startTime: number; pid: string }> {
  return Array.from(runningJobs.entries()).map(([jobId, data]) => ({ jobId, ...data }))
}

// ─── Manual Trigger ────────────────────────────────────────────────────────────

export async function triggerJob(jobName: string, options?: Record<string, unknown>): Promise<void> {
  log('INFO', 'manual', `Triggering job: ${jobName}`, options)

  switch (jobName) {
    case 'editorial':
      await runDueEditorialSlots()
      break
    case 'publish':
      await publishPendingGenerations()
      break
    case 'campaigns':
      await runDueCampaigns()
      break
    case 'gsc':
      await syncAllGsc()
      break
    case 'gbp':
      await syncAllGbp()
      break
    case 'gbpPlan':
      await planGbpPostSlotsForAll()
      break
    case 'indexCheck':
      await checkAllSitesIndexing()
      break
    case 'indexRequest':
      await requestIndexingForAllSites()
      break
    case 'keywordResearch':
      await processKeywordResearchQueue()
      break
    case 'keywordSubjects':
      await buildReadyResearches()
      break
    case 'cycle':
      await checkCycleCompletion()
      break
    case 'reaper':
      await reapStaleSlots()
      break
    default:
      throw new Error(`Unknown job: ${jobName}`)
  }
}
