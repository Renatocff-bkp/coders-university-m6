import { useNavigate } from 'react-router';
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
import { formatCount } from '@/lib/format';

import { useDeleteCollection } from '../hooks';
import type { KnowledgeCollectionDetail } from '../types';

export function DeleteCollectionDialog({
  collection,
  open,
  onOpenChange,
}: {
  collection: KnowledgeCollectionDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const remove = useDeleteCollection(collection.id);
  const { versions, agents } = collection.usage;

  function confirm() {
    remove.mutate(undefined, {
      onSuccess: () => {
        onOpenChange(false);
        toast.success('Coleção excluída');
        void navigate('/rag');
      },
      onError: () =>
        toast.error('Não foi possível excluir a coleção. Tente de novo.'),
    });
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!remove.isPending) onOpenChange(next);
      }}
    >
      <AlertDialogContent className="overscroll-contain">
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">
            Excluir “{collection.name}”?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {formatCount(collection.documents.total)}{' '}
            {collection.documents.total === 1 ? 'documento' : 'documentos'} e os
            trechos indexados serão apagados. Não dá para desfazer.
          </AlertDialogDescription>
          {versions > 0 && (
            <p className="text-sm font-medium text-destructive">
              {formatCount(versions)} {versions === 1 ? 'versão' : 'versões'} de{' '}
              {formatCount(agents)} {agents === 1 ? 'agente' : 'agentes'}{' '}
              {versions === 1 ? 'consulta' : 'consultam'} esta coleção. A busca
              desses agentes deixa de encontrar esses documentos.
            </p>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>
            Cancelar
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={remove.isPending}
            onClick={(event) => {
              event.preventDefault();
              confirm();
            }}
          >
            {remove.isPending && <Spinner data-icon="inline-start" />}
            {remove.isPending ? 'Excluindo…' : 'Excluir coleção'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
