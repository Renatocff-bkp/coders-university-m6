import { stringify } from './agent-loop.js';
import type { Perception } from './agent-loop.types.js';

/**
 * Converte a percepção no texto enviado ao modelo em cada volta. As
 * instruções do agente vão como prompt de sistema; aqui entram a tarefa, o
 * protocolo do loop, as tools e o histórico. Sem estado entre chamadas: o
 * histórico inteiro é reenviado.
 */
export function renderPerception(perception: Perception): string {
  const sections: string[] = [];

  sections.push(`# Tarefa\n${perception.task}`);

  sections.push(
    [
      '# Como trabalhar',
      'Você trabalha em voltas: pensa, escolhe uma ação, recebe a observação e repete.',
      'Em cada volta, responda com:',
      '- `thought`: seu raciocínio curto sobre o que já sabe e o que falta;',
      '- `action`: "use_tool" para usar UMA ferramenta, ou "final_answer" para encerrar;',
      '- `tool` e `toolInput` (JSON em texto, seguindo o schema da ferramenta) quando usar uma ferramenta;',
      '- `answer`: a resposta final completa para a tarefa, quando encerrar.',
      'Não invente resultados de ferramentas: use as observações. Se uma ferramenta falhar, ajuste a entrada ou siga sem ela.',
    ].join('\n'),
  );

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
