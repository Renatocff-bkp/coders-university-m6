// Modelos de LLM permitidos para um agente, no formato `provider/model` do
// model router da Mastra. Incluir ou remover um modelo é só editar esta lista
// (e o teste correspondente). Os preços (USD por 1M tokens) servem para
// estimar o custo de cada execução e foram conferidos em 2026-12-05 nas páginas
// oficiais dos provedores (ver .plans/002-agent-runs-plan.md, I3).

export const PROVIDERS = ['anthropic', 'openai'] as const;
export type Provider = (typeof PROVIDERS)[number];

export interface ModelPricing {
  /** USD por milhão de tokens de entrada. */
  inputPerMTok: number;
  /** USD por milhão de tokens de saída. */
  outputPerMTok: number;
}

const MODEL_PRICING = {
  'anthropic/claude-opus-5-5': { inputPerMTok: 4, outputPerMTok: 20 },
  'anthropic/claude-sonnet-5-5': { inputPerMTok: 2, outputPerMTok: 10 },
  'anthropic/claude-haiku-5-5': { inputPerMTok: 0.1, outputPerMTok: 0.5 },
  'openai/gpt-5.6-sol': { inputPerMTok: 5, outputPerMTok: 30 },
  'openai/gpt-5.6-terra': { inputPerMTok: 2, outputPerMTok: 12 },
  'openai/gpt-5.6-luna': { inputPerMTok: 0.2, outputPerMTok: 1.2 },
  'openai/gpt-5.5': { inputPerMTok: 5, outputPerMTok: 30 },
  'openai/gpt-5.4-mini': { inputPerMTok: 0.75, outputPerMTok: 4.5 },
} as const satisfies Record<string, ModelPricing>;

export type AllowedModel = keyof typeof MODEL_PRICING;

export const ALLOWED_MODELS = Object.keys(MODEL_PRICING) as AllowedModel[];

const allowedModels: ReadonlySet<string> = new Set(ALLOWED_MODELS);

export function isAllowedModel(model: string): model is AllowedModel {
  return allowedModels.has(model);
}

/** Provedor pelo prefixo do id (`anthropic/...`). `null` se desconhecido. */
export function providerOf(model: string): Provider | null {
  const prefix = model.split('/', 1)[0];
  return (PROVIDERS as readonly string[]).includes(prefix)
    ? (prefix as Provider)
    : null;
}

export const PROVIDER_LABELS: Record<Provider, string> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
};

export function pricingOf(model: string): ModelPricing | null {
  return isAllowedModel(model) ? MODEL_PRICING[model] : null;
}

/**
 * Custo estimado em USD, arredondado para 6 casas. `null` quando o modelo não
 * tem preço ou os tokens não foram informados.
 */
export function estimateCostUsd(
  model: string,
  inputTokens: number | null | undefined,
  outputTokens: number | null | undefined,
): number | null {
  const pricing = pricingOf(model);
  if (!pricing || inputTokens == null || outputTokens == null) {
    return null;
  }
  const cost =
    (inputTokens * pricing.inputPerMTok +
      outputTokens * pricing.outputPerMTok) /
    1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}
