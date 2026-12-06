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

import { useArchiveAgent } from '../hooks';
import type { Agent } from '../types';

interface ArchiveAgentDialogProps {
  agent: Pick<Agent, 'id' | 'name'>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ArchiveAgentDialog({
  agent,
  open,
  onOpenChange,
}: ArchiveAgentDialogProps) {
  const archive = useArchiveAgent(agent.id);

  function confirm() {
    archive.mutate(undefined, {
      onSuccess: () => {
        onOpenChange(false);
        toast.success('Agente arquivado');
      },
      onError: () => {
        toast.error('Não foi possível arquivar o agente. Tente de novo.');
      },
    });
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!archive.isPending) onOpenChange(next);
      }}
    >
      <AlertDialogContent className="overscroll-contain">
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">
            Arquivar “{agent.name}”?
          </AlertDialogTitle>
          <AlertDialogDescription>
            O agente deixa de aparecer na lista de ativos e não poderá mais ser
            editado. O histórico dele é mantido.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={archive.isPending}>
            Cancelar
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={archive.isPending}
            onClick={(event) => {
              // Mantém o diálogo aberto até a API responder.
              event.preventDefault();
              confirm();
            }}
          >
            {archive.isPending && <Spinner data-icon="inline-start" />}
            {archive.isPending ? 'Arquivando…' : 'Arquivar agente'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
