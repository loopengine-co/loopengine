// Workflows live at /workflows…, /agents/:name/workflows…, /hooks/workflows/<token>.
// Earlier /tasks…, /agents/:name/tasks…, /hooks/tasks/<token> addresses are
// normalized to their workflow addresses so existing links, scripts and
// webhooks keep working seamlessly.
export function normalizeWorkflowPath(url: string): string {
  const q = url.indexOf('?')
  const path = q === -1 ? url : url.slice(0, q)
  const rest = q === -1 ? '' : url.slice(q)
  const mapped = path
    .replace(/^\/hooks\/tasks(?=\/|$)/, '/hooks/workflows')
    .replace(/^\/agents\/([^/]+)\/tasks(?=\/|$)/, '/agents/$1/workflows')
    .replace(/^\/tasks(?=\/|$)/, '/workflows')
  return mapped + rest
}
