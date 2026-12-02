// The page a signed rollback link opens (GET /rollback/<token>, from the
// alert a Self-Improve version that got worse sends to the messaging
// app): what happened, and one button to put the version before back live
// (POST, the link is the permission). A GET never changes anything, so a
// messaging app previewing the link can't roll it back.
import { devUiCss, themeHeadHtml } from './dev-ui-styles.js'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

export function rollbackPageHtml(view:
  | { state: 'ask'; title: string; from: number; to: number; why?: string }
  | { state: 'done'; title: string; to: number; version?: number }
  | { state: 'gone'; title: string; message: string }
  | { state: 'invalid' }): string {
  const page = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
${themeHeadHtml}<style>${devUiCss}
  body { background: var(--canvas); }
  .rb { max-width: 560px; margin: 8vh auto 40px; padding: 0 16px; }
  .rb-card { background: var(--bg); border: 1px solid var(--line); border-radius: 16px; padding: 26px 26px; display: grid; gap: 14px; box-shadow: 0 2px 10px rgba(0, 0, 0, .04); text-align: center; }
  .rb h1 { margin: 0; font-size: 22px; font-weight: 500; letter-spacing: -0.02em; }
  .rb p { margin: 0; color: var(--ink-muted); font-size: 14.5px; line-height: 1.5; }
  .rb .why { color: var(--bad); }
  .rb button { height: 44px; border-radius: 11px; border: 0; background: var(--primary); color: var(--on-primary); font-size: 15px; font-weight: 600; }
  .rb .big { font-size: 38px; }
</style></head><body><main class="rb">${body}</main></body></html>`
  if (view.state === 'invalid') return page('Rollback link', '<div class="rb-card"><div class="big">⌛</div><h1>This link has expired</h1><p>Rollback links last 7 days. Restore the version from the workflow\'s Activity tab instead.</p></div>')
  if (view.state === 'gone') return page(view.title, `<div class="rb-card"><h1>${esc(view.title)}</h1><p>${esc(view.message)}</p></div>`)
  if (view.state === 'done') return page(view.title, `<div class="rb-card"><div class="big">↩︎</div><h1>v${view.to} is live again</h1><p>${esc(view.title)} runs as v${view.to} did${view.version ? ` (saved as v${view.version})` : ''} from now on. You can close this page.</p></div>`)
  return page(`Restore v${view.to}`, `<form class="rb-card" method="post"><h1>Restore v${view.to} of ${esc(view.title)}?</h1>
    ${view.why ? `<p class="why">${esc(view.why)}</p>` : ''}
    <p>v${view.to} goes back live for every run from now on, in place of v${view.from}. A draft someone is working on stays as it is.</p>
    <button type="submit">Restore v${view.to}</button></form>`)
}
