// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — what a site's robots.txt lets us read
// docs/cadrage-leads.md QUAL-1 to QUAL-3 (P3), RFC 9309
// ─────────────────────────────────────────────────────────────────────────────
//
// The reader of prospects' sites is a robot, and says so in its User-Agent: a
// site that closes a page to it is not read there. The group for our product
// token if there is one, else the group for `*`; the longest matching rule
// wins, and an Allow wins a tie. `*` matches any run of characters, a final `$`
// the end of the path.

export interface RobotsRule {
  allow: boolean
  pattern: string
}

/** The rules of `robotsTxt` that apply to the robot named `agent`. */
export function robotsRules(robotsTxt: string, agent: string): RobotsRule[] {
  const groups: Array<{ agents: string[]; rules: RobotsRule[] }> = []
  let current: { agents: string[]; rules: RobotsRule[] } | null = null
  let readingAgents = false

  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim()
    const colon = line.indexOf(':')
    if (colon < 0) continue
    const key = line.slice(0, colon).trim().toLowerCase()
    const value = line.slice(colon + 1).trim()
    if (key === 'user-agent') {
      // Consecutive User-agent lines share the rules that follow them.
      if (!current || !readingAgents) {
        current = { agents: [], rules: [] }
        groups.push(current)
      }
      current.agents.push(value.toLowerCase())
      readingAgents = true
    } else if (key === 'allow' || key === 'disallow') {
      readingAgents = false
      // An empty Disallow closes nothing.
      if (current && value) current.rules.push({ allow: key === 'allow', pattern: value })
    }
  }

  const token = agent.toLowerCase()
  const own = groups.filter((group) => group.agents.includes(token))
  return (own.length > 0 ? own : groups.filter((group) => group.agents.includes('*'))).flatMap((group) => group.rules)
}

/** Whether `path` (with its query) may be read under `rules`. */
export function robotsAllows(rules: readonly RobotsRule[], path: string): boolean {
  let best: RobotsRule | null = null
  for (const rule of rules) {
    if (!matches(rule.pattern, path)) continue
    if (!best || rule.pattern.length > best.pattern.length || (rule.pattern.length === best.pattern.length && rule.allow)) best = rule
  }
  return best?.allow ?? true
}

function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$')
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  return new RegExp(`^${body}${anchored ? '$' : ''}`).test(path)
}
