import { AlertCircleIcon, RotateCwIcon } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';

interface QueryErrorProps {
  title: string;
  description: string;
  onRetry: () => void;
  retrying?: boolean;
}

/** Erro ao carregar dados, com "Tentar de novo". */
export function QueryError({
  title,
  description,
  onRetry,
  retrying,
}: QueryErrorProps) {
  return (
    <Alert variant="destructive">
      <AlertCircleIcon aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-3">
        <p>{description}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          disabled={retrying}
        >
          {retrying ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <RotateCwIcon data-icon="inline-start" aria-hidden="true" />
          )}
          {retrying ? 'Tentando…' : 'Tentar de novo'}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
