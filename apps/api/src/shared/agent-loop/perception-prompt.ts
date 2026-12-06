import { stringify } from './agent-loop.js';
import {
  MAX_OPTIONS_PER_QUESTION,
  MAX_QUESTIONS_PER_ROUND,
  type GoalStatus,
  type Perception,
} from './agent-loop.types.js';

const GOAL_STATUS_TEXT: Record<GoalStatus, string> = {
  pending: 'pendente (ainda não avaliado)',
  in_progress: 'em andamento',
  achieved: 'alcançado',
  blocked: 'bloqueado',
};

/**
 * Converte a percepção no texto enviado ao modelo em cada volta. As
 * instruções do agente vão como prompt de sistema; aqui entram a tarefa, o
 * objetivo, o estado atual, as transições possíveis, as tools e o histórico.
 * Sem estado entre chamadas: tudo é reenviado.
 */
export function renderPerception(perception: Perception): string {
  const sections: string[] = [];
  const { current } = perception;

  sections.push(`# Tarefa\n${perception.task}`);

  sections.push(
    [
      '# Objetivo',
      perception.objective,
      'Só encerre como alcançado quando este objetivo estiver cumprido. Se ele for impossível com o que você tem, encerre como bloqueado e explique o motivo na resposta.',
    ].join('\n'),
  );

  sections.push(
    [
      '# Estado atual',
      `- Volta: ${perception.iteration} de ${perception.maxIterations}`,
      `- Objetivo: ${GOAL_STATUS_TEXT[current.goalStatus]}`,
      `- Progresso: ${current.progress || 'nenhum registrado ainda'}`,
      `- Ferramentas usadas: ${current.toolCalls} (${current.failedToolCalls} com erro)`,
    ].join('\n'),
  );

  const transitions =
    perception.tools.length > 0
      ? [
          '- action "use_tool" → Agir (executa UMA ferramenta) → Observar → nova volta;',
          '- action "final_answer" com goalStatus "achieved" → Concluído (objetivo alcançado);',
          '- action "final_answer" com goalStatus "blocked" → Concluído (objetivo bloqueado).',
        ]
      : [
          '- action "final_answer" → Concluído (alcançado ou bloqueado);',
          '- action "use_tool" não é permitida agora: a execução seria interrompida.',
        ];
  transitions.push(
    perception.canAsk
      ? '- action "ask_user" → Aguardando o usuário (a execução pausa e volta com as respostas).'
      : '- action "ask_user" não é permitida agora: a execução seria interrompida.',
  );
  sections.push(
    ['# Transições possíveis a partir daqui', ...transitions].join('\n'),
  );

  sections.push(
    [
      '# Como responder',
      'Em cada volta, responda com:',
      '- `thought`: seu raciocínio curto sobre o que já sabe e o que falta;',
      '- `goalStatus`: "in_progress", "achieved" ou "blocked", avaliando o objetivo;',
      '- `progress`: resumo atualizado do que já foi feito e do que falta;',
      '- `action`: "use_tool", "ask_user" ou "final_answer";',
      '- `tool` e `toolInput` (JSON em texto, seguindo o schema da ferramenta) quando usar uma ferramenta;',
      '- `questions` quando perguntar ao usuário: lista de { question, options };',
      '- `answer`: a resposta final completa para a tarefa, quando encerrar.',
      'Não invente resultados de ferramentas: use as observações. Se uma ferramenta falhar, ajuste a entrada ou siga sem ela.',
    ].join('\n'),
  );

  if (perception.canAsk) {
    sections.push(
      [
        '# Quando perguntar ao usuário',
        'Use action "ask_user" quando faltar informação essencial, a tarefa for ambígua ou você não tiver entendido o que é pedido: não chute.',
        `- Faça no máximo ${MAX_QUESTIONS_PER_ROUND} perguntas objetivas, uma decisão por pergunta;`,
        `- Dê de 2 a ${MAX_OPTIONS_PER_QUESTION} opções curtas e mutuamente exclusivas em \`options\` (o usuário também pode digitar outra resposta);`,
        '- Para perguntas abertas (ex.: um nome ou um valor), deixe `options` vazio;',
        '- Não pergunte o que dá para descobrir com as ferramentas ou o que já foi respondido no histórico.',
      ].join('\n'),
    );
  }

  if (perception.tools.length > 0) {
    const tools = perception.tools.map(
      (tool) =>
        `## ${tool.id}\n${tool.description}\nEntrada (JSON Schema): ${JSON.stringify(tool.inputSchema)}`,
    );
    sections.push(`# Ferramentas disponíveis\n${tools.join('\n\n')}`);
  } else {
    sections.push('# Ferramentas disponíveis\nNenhuma nesta volta.');
  }

  if (perception.history.length > 0) {
    const history = perception.history.map((item) => {
      const lines = [`## Volta ${item.index}`, `Pensamento: ${item.thought}`];
      if (item.action) {
        lines.push(
          `Ação: ${item.action.tool} com ${stringify(item.action.input)}`,
        );
      }
      if (item.observation) {
        const status = item.observation.ok ? 'sucesso' : 'erro';
        const repeated = item.observation.repeated
          ? ' (ação idêntica à volta anterior)'
          : '';
        lines.push(
          `Observação (${status}${repeated}):\n${item.observation.content}`,
        );
      }
      if (item.questions) {
        lines.push(
          'Perguntas ao usuário e respostas dele:',
          ...item.questions.map(
            (question) =>
              `- ${question.question}\n  Resposta: ${question.answer ?? '(aguardando)'}`,
          ),
        );
      }
      return lines.join('\n');
    });
    sections.push(`# Histórico\n${history.join('\n\n')}`);
  }

  const status = [
    `# Agora`,
    `Volta ${perception.iteration} de ${perception.maxIterations}.`,
  ];
  if (perception.mustAnswer === 'iteration_limit') {
    status.push(
      'Esta é a última volta: responda com action "final_answer" usando o que já observou.',
    );
  } else if (perception.mustAnswer === 'repeated_action') {
    status.push(
      'Você repetiu a mesma ação sem progresso: responda agora com action "final_answer" usando o que já observou.',
    );
  }
  sections.push(status.join('\n'));

  return sections.join('\n\n');
}
