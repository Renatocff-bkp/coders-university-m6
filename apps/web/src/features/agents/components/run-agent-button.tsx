import { PlayIcon } from 'lucide-react';
import { lazy, Suspense, useId, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

import { findModel } from '../models';
import type { Agent, RunnableReason } from '../types';

// O diálogo só é baixado quando a pessoa clica em "Executar" (RNF7).
const RunDialog = lazy(async () => {
  const { RunDialog } = await import('@/features/runs/components/run-dialog');
  return { default: RunDialog };
});

/** Por que "Executar" está desabilitado (RF23). */
export function runBlockedMessage(
  reason: RunnableReason,
  model: string,
): string {
  switch (reason) {
    case 'archived':
      return 'Agentes arquivados não podem ser executados.';
    case 'endpoint_disabled':
      return 'A execução manual está desligada. Ligue-a em Editar.';
    case 'model_not_allowed':
      return 'O modelo deste agente não está mais disponível. Escolha outro em Editar.';
    case 'provider_key_missing': {
      const provider =
        findModel(model)?.provider ??
        (model.startsWith('openai/') ? 'OpenAI' : 'Anthropic');
      return `A chave do provedor ${provider} não está configurada na API.`;
    }
  }
}

export function RunAgentButton({
  agent,
  variant = 'outline',
}: {
  agent: Agent;
  variant?: 'outline' | 'default';
}) {
  const [open, setOpen] = useState(false);
  const [requested, setRequested] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { runnable } = agent;

  // O diálogo fica montado mesmo se o agente deixar de ser executável com ele
  // aberto (ex.: 422 seguido do refetch), para a mensagem continuar visível.
  const dialog = requested && (
    <Suspense fallback={null}>
      <RunDialog
        agent={agent}
        open={open}
        onOpenChange={setOpen}
        returnFocusTo={triggerRef}
      />
    </Suspense>
  );

  // O gatilho muda com `runnable`; o diálogo fica sempre na mesma posição.
  return (
    <>
      {runnable.manual ? (
        <Button
          ref={triggerRef}
          variant={variant}
          onClick={() => {
            setRequested(true);
            setOpen(true);
          }}
        >
          <PlayIcon data-icon="inline-start" aria-hidden="true" />
          Executar
        </Button>
      ) : (
        <BlockedRunButton
          variant={variant}
          message={runBlockedMessage(runnable.reason, agent.model)}
        />
      )}
      {dialog}
    </>
  );
}

function BlockedRunButton({
  variant,
  message,
}: {
  variant: 'outline' | 'default';
  message: string;
}) {
  const descriptionId = useId();
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          {/* `aria-disabled` (não `disabled`): continua focável e mostra a dica. */}
          <Button
            variant={variant}
            aria-disabled="true"
            aria-describedby={descriptionId}
            className="cursor-not-allowed opacity-60"
            onClick={(event) => event.preventDefault()}
          >
            <PlayIcon data-icon="inline-start" aria-hidden="true" />
            Executar
          </Button>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs">{message}</TooltipContent>
      </Tooltip>
      <span id={descriptionId} className="sr-only">
        {message}
      </span>
    </>
  );
}
