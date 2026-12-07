// Tasks are what the console calls workflows, and their addresses say so:
// /tasks…, /agents/:name/tasks…, /hooks/tasks/<token>. Each is read as the
// workflow address it stands for, so every route, permission check and
// audit label below works unchanged, and the old addresses keep working
// for links, integrations and webhooks set up before the rename.
export function taskPathToWorkflowPath(url: string): string {
  const q = url.indexOf('?')
  const path = q === -1 ? url : url.slice(0, q)
  const rest = q === -1 ? '' : url.slice(q)
  const mapped = path
    .replace(/^\/hooks\/tasks(?=\/|$)/, '/hooks/workflows')
    .replace(/^\/agents\/([^/]+)\/tasks(?=\/|$)/, '/agents/$1/workflows')
    .replace(/^\/tasks(?=\/|$)/, '/workflows')
  return mapped + rest
}
