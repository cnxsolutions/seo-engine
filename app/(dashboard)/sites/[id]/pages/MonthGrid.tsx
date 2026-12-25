import { longDay } from '@/lib/keywords/labels'
import { monthWeeks } from '@/lib/pages/month'
import { PAGE_BADGES, type SitePage } from '@/lib/pages/state'
import { parisTime } from '@/src/core/domain/keywords/queue'

const WEEKDAYS = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.']
const PER_DAY = 3

/** A month at a glance; each page leads to its line, below. A phone shows the lines only (pages.css). */
export function MonthGrid({ month, pages, now }: { month: string; pages: readonly SitePage[]; now: Date }) {
  const byDay = Map.groupBy(pages, ({ day }) => day ?? '')
  const today = parisTime(now).day
  return (
    <table className="month panel">
      <thead>
        <tr>{WEEKDAYS.map((label) => <th key={label} scope="col">{label}</th>)}</tr>
      </thead>
      <tbody>
        {monthWeeks(month).map((week) => (
          <tr key={week[0]}>
            {week.map((day) => {
              const ofDay = byDay.get(day) ?? []
              return (
                <td key={day} className={day.startsWith(month) ? undefined : 'month__out'} aria-current={day === today ? 'date' : undefined}>
                  <span className="month__day"><span aria-hidden="true">{Number(day.slice(8))}</span><span className="sr-only">{longDay(day)}</span></span>
                  {ofDay.slice(0, PER_DAY).map(({ id, title, state }) => (
                    <a key={id} href={`#page-${id}`} className={`month__page month__page--${PAGE_BADGES[state].tone}`} title={`${title} (${PAGE_BADGES[state].label})`}>{title}</a>
                  ))}
                  {ofDay.length > PER_DAY && <a href={`#page-${ofDay[PER_DAY].id}`} className="month__more">et {ofDay.length - PER_DAY} de plus</a>}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
