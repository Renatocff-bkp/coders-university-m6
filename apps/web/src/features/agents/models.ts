// Modelos permitidos (espelha apps/api/src/shared/mastra/models.ts) com os
// nomes exibidos na interface.

export const MODEL_PROVIDERS = ['Anthropic', 'OpenAI'] as const;
export type ModelProvider = (typeof MODEL_PROVIDERS)[number];

export interface ModelOption {
  id: string;
  label: string;
  provider: ModelProvider;
}

export const MODELS = [
  {
    id: 'anthropic/claude-opus-5-5',
    label: 'Claude Opus 5.5',
    provider: 'Anthropic',
  },
  {
    id: 'anthropic/claude-sonnet-5-5',
    label: 'Claude Sonnet 5.5',
    provider: 'Anthropic',
  },
  {
    id: 'anthropic/claude-haiku-5-5',
    label: 'Claude Haiku 5.5',
    provider: 'Anthropic',
  },
  { id: 'openai/gpt-5.6-sol', label: 'GPT-5.6 Sol', provider: 'OpenAI' },
  {
    id: 'openai/gpt-5.6-terra',
    label: 'GPT-5.6 Terra',
    provider: 'OpenAI',
  },
  {
    id: 'openai/gpt-5.6-luna',
    label: 'GPT-5.6 Luna',
    provider: 'OpenAI',
  },
  { id: 'openai/gpt-5.5', label: 'GPT-5.5', provider: 'OpenAI' },
  { id: 'openai/gpt-5.4-mini', label: 'GPT-5.4 mini', provider: 'OpenAI' },
] as const satisfies readonly ModelOption[];

export type ModelId = (typeof MODELS)[number]['id'];

export const MODEL_IDS = MODELS.map((model) => model.id) as [
  ModelId,
  ...ModelId[],
];

const byId: ReadonlyMap<string, ModelOption> = new Map(
  MODELS.map((model) => [model.id, model]),
);

export function findModel(id: string): ModelOption | undefined {
  return byId.get(id);
}

export function isKnownModel(id: string): id is ModelId {
  return byId.has(id);
}

export function modelsByProvider(provider: ModelProvider): ModelOption[] {
  return MODELS.filter((model) => model.provider === provider);
}
