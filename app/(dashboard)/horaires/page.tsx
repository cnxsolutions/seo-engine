// ─────────────────────────────────────────────────────────────────────────────
// « Horaires » — everything the tool does on its own, and when
// docs/design.md § 9.8
// ─────────────────────────────────────────────────────────────────────────────
//
// The hours are the scheduler's own (src/core/domain/schedule/agenda.ts). They
// still show when the database does not answer: only what is stopped is unknown.

import { Clock } from 'lucide-react'
import { ScheduleList } from '@/components/ScheduleList'
import { Notice, PageHeader } from '@/components/ui'
import { readScheduleState } from '@/lib/schedule/read'
import { scheduleLines, TASK_GROUPS, type ScheduleState } from '@/lib/schedule/tasks'

export const dynamic = 'force-dynamic'

async function readState(now: Date): Promise<ScheduleState | null> {
  try {
    return await readScheduleState(now)
  } catch (error) {
    console.warn('[horaires] état illisible :', error instanceof Error ? error.message : error)
    return null
  }
}

export default async function SchedulePage() {
  const now = new Date()
  const state = await readState(now)
  return (
    <div className="schedule-page">
      <PageHeader icon={Clock} badge="Horaires" title="Ce que l’outil fait seul, et quand" subtitle="Chaque tâche, son prochain passage et son rythme. Toutes les heures sont celles de Paris." />
      {state === null && (
        <Notice tone="warning" title="Impossible de dire ce qui est à l’arrêt" body="Les heures ci-dessous sont justes, mais l’outil n’a pas pu vérifier que chaque tâche peut tourner. Rechargez la page." />
      )}
      {TASK_GROUPS.map(({ id, title, tasks }) => (
        <section key={id} aria-labelledby={`h-${id}`}>
          <h2 id={`h-${id}`} className="schedule-page__title">{title}</h2>
          <ScheduleList lines={scheduleLines(tasks, state ?? { stops: {}, last: {} }, now)} />
        </section>
      ))}
    </div>
  )
}
