import type { QueueMessage } from '@/lib/leads/messages'

/** The rows clicked, each with the state it had then. */
export type ClickedRows = ReadonlyMap<string, string>

type Row = Pick<QueueMessage, 'id' | 'status' | 'outcome'>

export const rowState = ({ status, outcome }: Row): string => `${status}/${outcome ?? ''}`

/**
 * A row leaves the list at the click, without waiting for the server. Once read
 * again it has moved on, and shows where it now belongs: hidden by its id alone,
 * a validated e-mail was missing from « Validés » until the page was reloaded.
 */
export function shownRows<T extends Row>(items: readonly T[], clicked: ClickedRows): T[] {
  return items.filter((item) => clicked.get(item.id) !== rowState(item))
}
