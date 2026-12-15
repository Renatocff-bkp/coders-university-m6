import { toast } from 'sonner';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Spinner } from '@/components/ui/spinner';

import { useForgetMemory } from '../hooks';
import type { AgentMemory } from '../types';

interface ForgetMemoryDialogProps {
  agentId: string;
  /** Memória a esquecer; nula com o diálogo fechado. */
  memory: AgentMemory | null;
  onClose: () => void;
  /**
   * Para onde o foco volta ao fechar (o botão que abriu). Se ele sumiu (a
   * memória foi esquecida), volta para `fallbackFocus`.
   */
  returnFocus?: () => HTMLElement | null;
  fallbackFocus?: () => HTMLElement | null;
}

export function ForgetMemoryDialog({
  agentId,
  memory,
  onClose,
  returnFocus,
  fallbackFocus,
}: ForgetMemoryDialogProps) {
  const forget = useForgetMemory(agentId);

  function confirm() {
    if (!memory) return;
    forget.mutate(memory.id, {
      onSuccess: () => {
        onClose();
        toast.success('Memória esquecida');
      },
      onError: () => {
        toast.error('Não foi possível esquecer a memória. Tente de novo.');
      },
    });
  }

  return (
    <AlertDialog
      open={memory !== null}
      onOpenChange={(next) => {
        if (!next && !forget.isPending) onClose();
      }}
    >
      <AlertDialogContent
        className="overscroll-contain"
        onCloseAutoFocus={(event) => {
          const target = returnFocus?.();
          const next = target?.isConnected ? target : fallbackFocus?.();
          if (next) {
            event.preventDefault();
            next.focus();
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Esquecer esta memória?</AlertDialogTitle>
          <AlertDialogDescription>
            O agente deixa de lembrar disto nas próximas execuções. Não dá para
            desfazer.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {memory && (
          <blockquote className="max-h-40 overflow-y-auto rounded-lg border bg-muted/40 p-3 text-sm break-words whitespace-pre-wrap">
            {memory.content}
          </blockquote>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={forget.isPending}>
            Cancelar
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={forget.isPending}
            onClick={(event) => {
              // Mantém o diálogo aberto até a API responder.
              event.preventDefault();
              confirm();
            }}
          >
            {forget.isPending && <Spinner data-icon="inline-start" />}
            {forget.isPending ? 'Esquecendo…' : 'Esquecer memória'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
