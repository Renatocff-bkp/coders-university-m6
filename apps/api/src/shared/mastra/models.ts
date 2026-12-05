// Modelos de LLM permitidos para um agente, no formato `provider/model` do
// model router da Mastra. Incluir ou remover um modelo é só editar esta lista
// (e o teste correspondente).
export const ALLOWED_MODELS = [
  'anthropic/claude-opus-5-5',
  'anthropic/claude-sonnet-5-5',
  'anthropic/claude-haiku-5-5',
  'openai/gpt-5.6',
  'openai/gpt-5.5',
  'openai/gpt-5.4-mini',
] as const;

export type AllowedModel = (typeof ALLOWED_MODELS)[number];

const allowedModels: ReadonlySet<string> = new Set(ALLOWED_MODELS);

export function isAllowedModel(model: string): model is AllowedModel {
  return allowedModels.has(model);
}
