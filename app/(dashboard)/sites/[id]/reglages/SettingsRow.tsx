import type { ReactNode } from 'react'
import type { ConnectionLine } from '@/lib/google/connection-state'

const BADGES: Readonly<Record<ConnectionLine['tone'], string>> = {
  good: 'badge badge-success',
  info: 'badge badge-info',
  warning: 'badge badge-warning',
  critical: 'badge badge-danger',
  neutral: 'badge badge-muted',
}

/** Its heading does not wait for what it holds: an address ending in `#analyse` lands on it at once. */
export function SettingsSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="settings-section" aria-labelledby={`h-${id}`}>
      <div className="settings-section__head"><h3 id={`h-${id}`} className="settings-section__title">{title}</h3></div>
      {children}
    </section>
  )
}

/** One thing of a settings section: its name, where it stands, what that changes, and its buttons. */
export function SettingsRow({ title, state, children, actions }: {
  title: string
  state?: Pick<ConnectionLine, 'tone' | 'label'>
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="settings-row">
      <div className="settings-row__main">
        <h4 className="settings-row__title">
          {title}
          {state && <span className={BADGES[state.tone]}>{state.label}</span>}
        </h4>
        <p className="settings-row__text">{children}</p>
      </div>
      {actions && <div className="settings-row__actions">{actions}</div>}
    </div>
  )
}

/** What was read, one line each: looked at only when something is wrong. */
export function SettingsFacts({ facts }: { facts: ReadonlyArray<{ label: string; value: string }> }) {
  return (
    <dl className="settings-facts">
      {facts.map(({ label, value }) => (
        <div key={label} className="settings-fact">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
