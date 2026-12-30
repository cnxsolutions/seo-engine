import Link from 'next/link'
import type { ScheduleLine } from '@/lib/schedule/tasks'
import './schedule.css'

/** What the tool does on its own, one line per task: what, when next, and how often (docs/design.md § 9.8). */
export function ScheduleList({ lines }: { lines: readonly ScheduleLine[] }) {
  return (
    <ul className="panel schedule">
      {lines.map(({ id, title, body, rhythm, next, stop, last }) => (
        <li key={id} className="schedule__row">
          <div className="schedule__task">
            <h3 className="schedule__title">{title}</h3>
            <p className="schedule__text">{body}</p>
          </div>
          <div className="schedule__when">
            {stop ? (
              <p className="schedule__next">
                <span className="badge badge-warning">À l’arrêt</span>{' '}
                {stop.href ? <Link href={stop.href}>{stop.reason}</Link> : stop.reason}
              </p>
            ) : (
              <p className="schedule__next">{next ? `Prochain passage ${next}` : capitalized(rhythm)}</p>
            )}
            {(next || stop) && <p className="meta">{capitalized(rhythm)}</p>}
            {last !== undefined && <p className="meta">{last ? `Dernier résultat ${last}` : 'Aucun résultat pour l’instant'}</p>}
          </div>
        </li>
      ))}
    </ul>
  )
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
