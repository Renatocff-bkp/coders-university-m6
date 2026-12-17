// Schema Zod do formulário de criação/edição de agentes. Só o formulário
// (rota carregada sob demanda) importa este arquivo.
import { z } from 'zod';

import { MODEL_IDS } from './models';
import {
  KNOWLEDGE_TOOL_ID,
  MAX_KNOWLEDGE_COLLECTIONS,
  TOOL_IDS,
} from './tools';
import {
  DESCRIPTION_MAX,
  INSTRUCTIONS_MAX,
  NAME_MAX,
  EXECUTION_MODES,
  OBJECTIVE_MAX,
  parseTemperature,
  TEMPERATURE_MAX,
  TEMPERATURE_MIN,
} from './types';

export * from './types';

/**
 * Schema do formulário. `validateCron` vem das bibliotecas de cron carregadas
 * sob demanda; enquanto não carregam, só a obrigatoriedade é verificada (a API
 * valida de novo).
 */
export function createAgentFormSchema(
  timeZones: ReadonlySet<string>,
  validateCron?: (expression: string) => { valid: boolean; message?: string },
) {
  return z
    .object({
      name: z
        .string()
        .trim()
        .min(1, 'Informe o nome do agente.')
        .max(NAME_MAX, `Use no máximo ${NAME_MAX} caracteres.`),
      description: z
        .string()
        .trim()
        .max(DESCRIPTION_MAX, `Use no máximo ${DESCRIPTION_MAX} caracteres.`),
      instructions: z
        .string()
        .refine(
          (value) => value.trim().length > 0,
          'Escreva as instruções do agente.',
        )
        .refine(
          (value) => value.length <= INSTRUCTIONS_MAX,
          'As instruções passam do limite de 20.000 caracteres.',
        ),
      objective: z
        .string()
        .trim()
        .max(OBJECTIVE_MAX, `Use no máximo ${OBJECTIVE_MAX} caracteres.`),
      temperature: z
        .string()
        .trim()
        .refine((value) => {
          if (value === '') return true;
          const number = parseTemperature(value);
          return (
            number !== null &&
            number >= TEMPERATURE_MIN &&
            number <= TEMPERATURE_MAX
          );
        }, `Use um número de ${TEMPERATURE_MIN} a ${TEMPERATURE_MAX} (ex.: 0,7) ou deixe vazio.`),
      executionMode: z.enum(EXECUTION_MODES),
      model: z.enum(MODEL_IDS, { error: 'Escolha um modelo disponível.' }),
      memoryEnabled: z.boolean(),
      endpointEnabled: z.boolean(),
      cronEnabled: z.boolean(),
      cronExpression: z.string(),
      cronTimezone: z.string(),
      tools: z.array(z.enum(TOOL_IDS, { error: 'Ferramenta desconhecida.' })),
      knowledgeCollectionIds: z.array(z.string()),
      requiresApproval: z.boolean(),
      agentTriggerEnabled: z.boolean(),
      agentTriggerTargetId: z.string(),
    })
    .superRefine((values, ctx) => {
      if (values.tools.includes(KNOWLEDGE_TOOL_ID)) {
        const count = values.knowledgeCollectionIds.length;
        if (count === 0 || count > MAX_KNOWLEDGE_COLLECTIONS) {
          ctx.addIssue({
            code: 'custom',
            path: ['knowledgeCollectionIds'],
            message:
              count === 0
                ? 'Escolha ao menos uma coleção para a base de conhecimento.'
                : `Escolha no máximo ${MAX_KNOWLEDGE_COLLECTIONS} coleções.`,
          });
        }
      }
      if (values.cronEnabled) {
        const expression = values.cronExpression.trim();
        const result =
          expression === ''
            ? { valid: false, message: 'Informe a expressão da agenda.' }
            : validateCron?.(expression);
        if (result && !result.valid) {
          ctx.addIssue({
            code: 'custom',
            path: ['cronExpression'],
            message: result.message ?? 'Expressão cron inválida.',
          });
        }
      }
      if (values.agentTriggerEnabled && values.agentTriggerTargetId === '') {
        ctx.addIssue({
          code: 'custom',
          path: ['agentTriggerTargetId'],
          message: 'Escolha o agente que será executado ao final.',
        });
      }
      if (values.cronEnabled && !timeZones.has(values.cronTimezone)) {
        ctx.addIssue({
          code: 'custom',
          path: ['cronTimezone'],
          message: 'Escolha um fuso horário da lista.',
        });
      }
    });
}
