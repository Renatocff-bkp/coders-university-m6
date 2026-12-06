import { CircleAlertIcon } from 'lucide-react';
import { useId, useState, type KeyboardEvent, type RefObject } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { agentKeys } from '@/features/agents/hooks';
import type { Agent } from '@/features/agents/types';
import { isApiError } from '@/lib/api-client';
import { formatCount } from '@/lib/format';

import { useCreateRun } from '../hooks';
import { DEFAULT_RUN_INPUT, RUN_INPUT_MAX } from '../types';

const NETWORK_ERROR =
  'Não foi possível iniciar a execução. Verifique se a API está rodando e tente de novo.';

/** Diálogo "Executar {nome}" (RF24). */
export function RunDialog({
  agent,
  open,
  onOpenChange,
  returnFocusTo,
}: {
  agent: Agent;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Quem recebe o foco ao fechar (o botão "Executar"). */
  returnFocusTo?: RefObject<HTMLElement | null>;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const createRun = useCreateRun(agent.id);
  const [input, setInput] = useState('');
  const [alert, setAlert] = useState<string | null>(null);
  const inputId = useId();
  const hintId = useId();
  const counterId = useId();
  const tooLong = input.length > RUN_INPUT_MAX;

  async function submit() {
    if (createRun.isPending || tooLong) return;
    setAlert(null);
    try {
      const run = await createRun.mutateAsync(input);
      onOpenChange(false);
      setInput('');
      void navigate(`/runs/${run.id}`);
    } catch (error) {
      if (isApiError(error) && !error.isNetworkError) {
        setAlert(error.message);
        if (error.status === 409 || error.status === 422) {
          // O motivo pode ter mudado (arquivado, chave removida…).
          void queryClient.invalidateQueries({
            queryKey: agentKeys.detail(agent.id),
          });
        }
        return;
      }
      setAlert(NETWORK_ERROR);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void submit();
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (createRun.isPending) return;
        if (!next) setAlert(null);
        onOpenChange(next);
      }}
    >
      <DialogContent
        className="overscroll-contain sm:max-w-xl"
        onCloseAutoFocus={(event) => {
          // Aberto sem DialogTrigger: devolve o foco ao botão explicitamente.
          const target = returnFocusTo?.current;
          if (target?.isConnected) {
            event.preventDefault();
            target.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle className="break-words">
            Executar {agent.name}
          </DialogTitle>
          <DialogDescription>
            A execução roda em segundo plano. Você acompanha o resultado na
            página da execução.
          </DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {alert && (
            <Alert variant="destructive">
              <CircleAlertIcon aria-hidden="true" />
              <AlertDescription>{alert}</AlertDescription>
            </Alert>
          )}
          <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3">
              <Label htmlFor={inputId}>Entrada (opcional)</Label>
              <span
                id={counterId}
                className={
                  tooLong
                    ? 'text-xs text-destructive tabular-nums'
                    : 'text-xs text-muted-foreground tabular-nums'
                }
              >
                {formatCount(input.length)} / {formatCount(RUN_INPUT_MAX)}
              </span>
            </div>
            <Textarea
              id={inputId}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={onKeyDown}
              rows={6}
              aria-describedby={`${hintId} ${counterId}`}
              aria-invalid={tooLong || undefined}
              className="max-h-[40vh] min-h-32"
            />
            <p id={hintId} className="text-xs text-muted-foreground">
              Se ficar vazio, o agente recebe: {DEFAULT_RUN_INPUT}
            </p>
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button
                type="button"
                variant="outline"
                disabled={createRun.isPending}
              >
                Cancelar
              </Button>
            </DialogClose>
            <Button type="submit" disabled={createRun.isPending || tooLong}>
              {createRun.isPending && <Spinner data-icon="inline-start" />}
              {createRun.isPending ? 'Iniciando…' : 'Executar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
