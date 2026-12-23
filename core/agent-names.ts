// An agent's folder name from whatever a person typed: lower case, words
// joined by "-", at most 36 characters. Used by Build an agent and Duplicate.
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/

export function slugifyAgentName(raw: string): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 36)
    .replace(/-+$/g, '')
  return cleaned && SLUG_RE.test(cleaned) ? cleaned : 'custom-agent'
}
