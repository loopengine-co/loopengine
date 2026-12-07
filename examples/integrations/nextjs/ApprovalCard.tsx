// React / Next.js Client Component rendering LoopEngine ToolPreview approval cards
// and resolving them via `createLoopEngineClient`.
'use client'

import React, { useEffect, useState } from 'react'
import { createLoopEngineClient, type PendingDurableItemView } from 'loopengine'

const client = createLoopEngineClient({ baseUrl: '/api/loopengine' })

export function ApprovalQueue({ agent = 'shop-ops', reviewerEmail }: { agent?: string; reviewerEmail: string }) {
  const [items, setItems] = useState<PendingDurableItemView[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)

  async function refresh() {
    const res = await client.agents.listPending(agent)
    setItems(res.pending)
  }

  useEffect(() => {
    void refresh()
  }, [agent])

  async function decide(pendingId: string, decision: 'approve' | 'deny') {
    setBusyId(pendingId)
    try {
      await client.approvals.resolve(pendingId, { decision, by: reviewerEmail })
      await refresh()
    } finally {
      setBusyId(null)
    }
  }

  if (!items.length) return <p>No approvals waiting.</p>

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {items.map((item) => (
        <section key={item.pendingId} style={{ border: '1px solid #e5e7eb', borderRadius: 10, padding: 16 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {item.preview?.impact && (
              <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>
                [{item.preview.impact} impact]
              </span>
            )}
            <strong>{item.preview?.summary ?? `Run ${item.tool}`}</strong>
          </div>

          {item.preview?.fields && (
            <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 12px', marginTop: 10 }}>
              {item.preview.fields.map((f) => (
                <React.Fragment key={f.label}>
                  <dt style={{ color: '#6b7280' }}>{f.label}</dt>
                  <dd style={{ margin: 0 }}>{f.value}</dd>
                </React.Fragment>
              ))}
            </dl>
          )}

          {item.preview?.diff && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
              <pre style={{ background: '#f9fafb', padding: 8 }}>{item.preview.diff.before}</pre>
              <pre style={{ background: '#f0fdf4', padding: 8 }}>{item.preview.diff.after}</pre>
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button disabled={busyId === item.pendingId} onClick={() => void decide(item.pendingId, 'approve')}>
              Approve
            </button>
            <button disabled={busyId === item.pendingId} onClick={() => void decide(item.pendingId, 'deny')}>
              Deny
            </button>
          </div>
        </section>
      ))}
    </div>
  )
}
