import { maskSecrets } from '../security/mask-secrets.js';
import {
  MAX_NOTE_KEY_LENGTH,
  MAX_NOTE_VALUE_LENGTH,
  MAX_NOTES,
  MAX_NOTES_TOTAL_LENGTH,
  type AgentMemory,
  type ToolBox,
  type ToolOutcome,
  type ToolSpec,
} from './agent-loop.types.js';

// O loop não depende do Zod (ver "arquitetura do loop"): a validação é manual
// e os JSON Schemas são escritos à mão.

export const MEMORY_TOOL_IDS = [
  'memory_save',
  'memory_search',
  'memory_forget',
  'note_set',
  'note_remove',
] as const;
export type MemoryToolId = (typeof MEMORY_TOOL_IDS)[number];

export const MAX_MEMORY_CONTENT_LENGTH = 1_000;
export const DEFAULT_SEARCH_LIMIT = 5;
export const MAX_SEARCH_LIMIT = 20;

const NOTE_KEY = /^[a-z0-9_.-]+$/;

const SPECS: Record<MemoryToolId, Omit<ToolSpec, 'id'>> = {
  memory_save: {
    description:
      'Guarda na memória de longo prazo um fato que vale lembrar em execuções futuras deste agente (preferência de quem usa, decisão tomada, resultado reaproveitável). Um fato por chamada, até 1000 caracteres. Não guarde segredos nem dados que mudam a cada execução.',
    inputSchema: {
      type: 'object',
      properties: {
        content: {
          type: 'string',
          minLength: 1,
          maxLength: MAX_MEMORY_CONTENT_LENGTH,
        },
      },
      required: ['content'],
    },
  },
  memory_search: {
    description:
      'Busca por texto nas memórias de longo prazo deste agente, inclusive as que não aparecem na lista da percepção.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1 },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: MAX_SEARCH_LIMIT,
          default: DEFAULT_SEARCH_LIMIT,
        },
      },
      required: ['query'],
    },
  },
  memory_forget: {
    description:
      'Apaga uma memória de longo prazo deste agente (desatualizada ou errada). Use o id mostrado entre colchetes.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', minLength: 1 } },
      required: ['id'],
    },
  },
  note_set: {
    description: `Anota algo no bloco de notas desta execução (some quando ela termina): o que já descobriu ou decidiu, para não perder entre as voltas. Até ${MAX_NOTES} notas, ${MAX_NOTE_VALUE_LENGTH} caracteres cada. Repetir a chave substitui o valor.`,
    inputSchema: {
      type: 'object',
      properties: {
        key: {
          type: 'string',
          minLength: 1,
          maxLength: MAX_NOTE_KEY_LENGTH,
          pattern: '^[A-Za-z0-9_.-]+$',
        },
        value: {
          type: 'string',
          minLength: 1,
          maxLength: MAX_NOTE_VALUE_LENGTH,
        },
      },
      required: ['key', 'value'],
    },
  },
  note_remove: {
    description: 'Remove uma nota do bloco de notas desta execução.',
    inputSchema: {
      type: 'object',
      properties: {
        key: {
          type: 'string',
          minLength: 1,
          maxLength: MAX_NOTE_KEY_LENGTH,
          pattern: '^[A-Za-z0-9_.-]+$',
        },
      },
      required: ['key'],
    },
  },
};

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

function fail(id: string, message: string): ToolOutcome {
  return { ok: false, error: `Entrada inválida para "${id}": ${message}` };
}

function record(input: unknown): Record<string, unknown> {
  return typeof input === 'object' && input !== null
    ? (input as Record<string, unknown>)
    : {};
}

function text(
  input: Record<string, unknown>,
  field: string,
  max?: number,
): Parsed<string> {
  const raw = input[field];
  if (typeof raw !== 'string') {
    return { ok: false, error: `"${field}" deve ser um texto.` };
  }
  const value = raw.trim();
  if (value.length === 0) {
    return { ok: false, error: `"${field}" não pode ser vazio.` };
  }
  if (max !== undefined && value.length > max) {
    return { ok: false, error: `"${field}" aceita até ${max} caracteres.` };
  }
  return { ok: true, value };
}

function noteKey(input: Record<string, unknown>): Parsed<string> {
  const parsed = text(input, 'key', MAX_NOTE_KEY_LENGTH);
  if (!parsed.ok) return parsed;
  const key = parsed.value.toLowerCase();
  return NOTE_KEY.test(key)
    ? { ok: true, value: key }
    : {
        ok: false,
        error: '"key" aceita só letras, números, ponto, hífen e sublinhado.',
      };
}

/**
 * Tools de memória e de notas, executadas pelo próprio loop (`Agir`). As notas
 * são o objeto do estado do loop: alterá-las aqui as altera para as próximas
 * voltas, para o checkpoint e para o progresso.
 */
export class MemoryToolBox implements ToolBox {
  constructor(
    private readonly memory: AgentMemory,
    private readonly notes: Record<string, string>,
  ) {}

  has(id: string): boolean {
    return (MEMORY_TOOL_IDS as readonly string[]).includes(id);
  }

  specs(): ToolSpec[] {
    return MEMORY_TOOL_IDS.map((id) => ({ id, ...SPECS[id] }));
  }

  async execute(id: string, input: unknown): Promise<ToolOutcome> {
    if (!this.has(id)) {
      return { ok: false, error: `Ferramenta "${id}" não está disponível.` };
    }
    const args = record(input);
    try {
      switch (id as MemoryToolId) {
        case 'memory_save': {
          const content = text(args, 'content', MAX_MEMORY_CONTENT_LENGTH);
          if (!content.ok) return fail(id, content.error);
          return fromMemory(await this.memory.save(content.value));
        }
        case 'memory_search': {
          const query = text(args, 'query');
          if (!query.ok) return fail(id, query.error);
          const limit = args.limit ?? DEFAULT_SEARCH_LIMIT;
          if (
            typeof limit !== 'number' ||
            !Number.isInteger(limit) ||
            limit < 1 ||
            limit > MAX_SEARCH_LIMIT
          ) {
            return fail(
              id,
              `"limit" deve ser um inteiro de 1 a ${MAX_SEARCH_LIMIT}.`,
            );
          }
          const found = await this.memory.search(query.value, limit);
          return found.ok
            ? {
                ok: true,
                output: {
                  results: found.value.map((item) => ({
                    id: item.id,
                    content: item.content,
                    createdAt: item.createdAt.toISOString(),
                  })),
                },
              }
            : { ok: false, error: found.error };
        }
        case 'memory_forget': {
          const memoryId = text(args, 'id');
          if (!memoryId.ok) return fail(id, memoryId.error);
          return fromMemory(await this.memory.forget(memoryId.value));
        }
        case 'note_set': {
          const key = noteKey(args);
          if (!key.ok) return fail(id, key.error);
          if (typeof args.value !== 'string' || args.value.length === 0) {
            return fail(id, '"value" deve ser um texto não vazio.');
          }
          if (args.value.length > MAX_NOTE_VALUE_LENGTH) {
            return fail(
              id,
              `"value" aceita até ${MAX_NOTE_VALUE_LENGTH} caracteres.`,
            );
          }
          return this.setNote(key.value, args.value);
        }
        case 'note_remove': {
          const key = noteKey(args);
          if (!key.ok) return fail(id, key.error);
          if (!(key.value in this.notes)) {
            return { ok: false, error: `Não existe a nota "${key.value}".` };
          }
          delete this.notes[key.value];
          return { ok: true, output: { key: key.value } };
        }
      }
    } catch {
      // Detalhes técnicos (banco) não voltam ao modelo.
      return {
        ok: false,
        error: `A ferramenta "${id}" falhou. Tente de novo ou siga sem ela.`,
      };
    }
  }

  private setNote(key: string, raw: string): ToolOutcome {
    const value = maskSecrets(raw);
    if (!(key in this.notes) && Object.keys(this.notes).length >= MAX_NOTES) {
      return {
        ok: false,
        error: `Limite de ${MAX_NOTES} notas atingido: remova alguma com note_remove.`,
      };
    }
    const others = Object.entries(this.notes)
      .filter(([existing]) => existing !== key)
      .reduce((sum, [, note]) => sum + note.length, 0);
    if (others + value.length > MAX_NOTES_TOTAL_LENGTH) {
      return {
        ok: false,
        error: `As notas passariam de ${MAX_NOTES_TOTAL_LENGTH} caracteres no total: remova ou encurte alguma.`,
      };
    }
    this.notes[key] = value;
    return { ok: true, output: { key, notes: Object.keys(this.notes).length } };
  }
}

function fromMemory<T>(
  outcome: { ok: true; value: T } | { ok: false; error: string },
): ToolOutcome {
  return outcome.ok
    ? { ok: true, output: outcome.value }
    : { ok: false, error: outcome.error };
}

/** Junta duas caixas de ferramentas; a `extra` responde primeiro pelos ids dela. */
export function composeToolBoxes(base: ToolBox, extra: MemoryToolBox): ToolBox {
  return {
    specs: () => [...base.specs(), ...extra.specs()],
    execute: (id, input, signal) =>
      extra.has(id)
        ? extra.execute(id, input)
        : base.execute(id, input, signal),
  };
}
