// Provider registry for all supported external tool gateways:
// Composio, Scalekit, Nango, and Arcade.
import { arcadeGatewayProvider } from './arcade.js'
import { composioGatewayProvider } from './composio.js'
import { nangoGatewayProvider } from './nango.js'
import { scalekitGatewayProvider } from './scalekit.js'
import {
  GATEWAY_PROVIDER_IDS,
  type GatewayConnection,
  type GatewayProviderAdapter,
  type GatewayProviderId,
  type GatewayToolInfo,
} from './types.js'

const PROVIDERS: Record<GatewayProviderId, GatewayProviderAdapter> = {
  composio: composioGatewayProvider,
  scalekit: scalekitGatewayProvider,
  nango: nangoGatewayProvider,
  arcade: arcadeGatewayProvider,
}

export function getGatewayProvider(id: GatewayProviderId): GatewayProviderAdapter {
  const provider = PROVIDERS[id]
  if (!provider) {
    throw new Error(`Unknown gateway tool provider '${String(id)}'. Supported providers: ${GATEWAY_PROVIDER_IDS.join(', ')}.`)
  }
  return provider
}

export function listGatewayProviders(): GatewayProviderAdapter[] {
  return GATEWAY_PROVIDER_IDS.map((id) => PROVIDERS[id])
}

export async function listGatewayConnections(providerId: GatewayProviderId, options?: { cliCommand?: string }): Promise<GatewayConnection[]> {
  return getGatewayProvider(providerId).listConnections(options)
}

export async function listGatewayTools(providerId: GatewayProviderId, toolkit: string, options?: { cliCommand?: string }): Promise<GatewayToolInfo[]> {
  return getGatewayProvider(providerId).listTools(toolkit, options)
}
