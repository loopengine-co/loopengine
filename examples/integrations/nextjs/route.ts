// Next.js App Router: app/api/loopengine/[...path]/route.ts
// Mounts LoopEngine directly inside Next.js with the E-Commerce Reference Pack,
// durable approvals (ToolPreview), conditional ActAuth thresholds, and OpenAPI.
//
// Swap `createMockEcommerceBackend()` for your live Shopify/Stripe adapter in
// production, or point `createLoopEngineClient` at LoopEngine Cloud instead.
import {
  buildPackRuntime,
  createAnthropicModelCall,
  createEcommercePack,
  createLoopEngineHandler,
  createMockEcommerceBackend,
} from 'loopengine'

const backend = createMockEcommerceBackend()
const pack = createEcommercePack(backend)
const runtime = buildPackRuntime(pack, {
  agentName: 'shop-ops',
  features: ['order-support', 'refunds', 'returns-exchanges'],
  config: {
    storeName: process.env.STORE_NAME ?? 'Acme Store',
    currency: 'USD',
    refundAutoLimit: 50,
    refundHardCap: 500,
  },
})

const engine = createLoopEngineHandler({
  basePath: '/api/loopengine',
  durableApprovals: true,
  packs: [pack],
  authorize: (req) => {
    const expected = process.env.LOOPENGINE_API_KEY
    return !expected || req.headers.authorization === `Bearer ${expected}`
  },
  agents: {
    'shop-ops': {
      config: {
        name: runtime.agentName,
        displayName: 'E-Commerce Ops',
        systemPrompt: runtime.systemPrompt,
        tools: runtime.tools,
        rules: runtime.rules,
        defaultDecision: runtime.defaultDecision,
        hooks: runtime.hooks,
      },
      modelCall: createAnthropicModelCall({ apiKey: process.env.ANTHROPIC_API_KEY }),
    },
  },
})

export const GET = engine.fetchHandler
export const POST = engine.fetchHandler
export const PUT = engine.fetchHandler
export const PATCH = engine.fetchHandler
export const DELETE = engine.fetchHandler
