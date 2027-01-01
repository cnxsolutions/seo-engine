import type { AuditReport } from './audit'
import { emailGaps } from './comparison'
import { shopReasons } from './shop-comparison'

/**
 * How many things an e-mail can be written on, kept with the audit: the night
 * prepares nothing on zero (A5). A site about to open is one by itself (P10); a
 * shop has its own (P9f).
 */
export const reasonsToWrite = (report: AuditReport): number => (report.launch ? 1 : 0) + (report.shop ? shopReasons(report) : emailGaps(report).length)
