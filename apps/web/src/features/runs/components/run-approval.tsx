import { CircleAlertIcon, ClipboardCheckIcon } from 'lucide-react';
import { useId, useRef, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { Button } from '@/components/ui/button';
import { FieldError, FieldLabel } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ToolList } from '@/features/agents/components/tool-list';
import { isApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';

import { useDecideRunApproval } from '../hooks';
import {
  APPROVAL_FEEDBACK_MAX,
  type ApprovalDecision,
  type RunApproval as RunApprovalRound,
  type RunPlanStep,
} from '../types';

const NETWORK_ERROR =
  'Não foi possível enviar a decisão. Verifique se a API está rodando e tente de novo.';

const DECISION_LABELS: Record<ApprovalDecision, string> = {
  approve: 'Aprovado',
  revise: 'Ajustes pedidos',
  cancel: 'Cancelado',
};

/**
 * Revisão do plano (spec 007): o agente não executa nada até alguém aprovar.
 * Aprovar segue com as ferramentas; pedir ajustes exige um comentário e o
 * agente planeja de novo; cancelar (com confirmação) encerra a execução.
 */
export function RunApproval({
  runId,
  approval,
}: {
  runId: string;
  approval: RunApprovalRound;
}) {
  const decide = useDecideRunApproval(runId);
  const [revising, setRevising] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [missing, setMissing] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const [sending, setSending] = useState<ApprovalDecision | null>(null);
  const feedbackRef = useRef<HTMLTextAreaElement>(null);
  const headingId = useId();
  const feedbackId = useId();
  const errorId = useId();
  const busy = decide.isPending;

  async function send(decision: ApprovalDecision) {
    if (busy) return;
    const comment = feedback.trim();
    if (decision === 'revise' && !comment) {
      setMissing(true);
      feedbackRef.current?.focus();
      return;
    }
    setAlert(null);
    setSending(decision);
    try {
      await decide.mutateAsync(
        decision === 'revise' ? { decision, feedback: comment } : { decision },
      );
    } catch (error) {
      setAlert(
        isApiError(error) && !error.isNetworkError
          ? error.message
          : NETWORK_ERROR,
      );
    } finally {
      setSending(null);
      setConfirmCancel(false);
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-5 rounded-xl border border-primary/40 bg-primary/5 p-4 sm:p-5"
    >
      <header className="flex items-start gap-3">
        <ClipboardCheckIcon
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 text-primary"
        />
        <div className="flex flex-col gap-1">
          <h2 id={headingId} className="text-xl font-semibold">
            Revisar plano
          </h2>
          <p className="text-sm text-muted-foreground">
            Este agente exige aprovação: nenhuma ferramenta roda até você
            aprovar.
            {approval.round > 1 &&
              ` Plano revisado (rodada ${approval.round}).`}
          </p>
        </div>
      </header>

      {alert && (
        <Alert variant="destructive">
          <CircleAlertIcon aria-hidden="true" />
          <AlertDescription>{alert}</AlertDescription>
        </Alert>
      )}

      <PlanBody summary={approval.summary} steps={approval.steps} />

      {revising && (
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor={feedbackId}>O que precisa mudar?</FieldLabel>
          <Textarea
            id={feedbackId}
            ref={feedbackRef}
            value={feedback}
            rows={3}
            maxLength={APPROVAL_FEEDBACK_MAX}
            disabled={busy}
            placeholder="Ex.: não apague arquivos; só liste."
            aria-invalid={missing || undefined}
            aria-describedby={missing ? errorId : undefined}
            onChange={(event) => {
              setFeedback(event.target.value);
              setMissing(false);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                void send('revise');
              }
            }}
          />
          {missing && (
            <FieldError id={errorId}>
              Escreva o que precisa mudar no plano.
            </FieldError>
          )}
        </div>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
        <Button
          type="button"
          variant="ghost"
          className="text-destructive hover:text-destructive"
          disabled={busy}
          onClick={() => setConfirmCancel(true)}
        >
          Cancelar execução
        </Button>
        {revising ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void send('revise')}
          >
            {sending === 'revise' && <Spinner aria-hidden="true" />}
            {sending === 'revise' ? 'Enviando…' : 'Enviar ajustes'}
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setRevising(true);
              // O campo aparece no próximo render: foco logo depois.
              requestAnimationFrame(() => feedbackRef.current?.focus());
            }}
          >
            Pedir ajustes
          </Button>
        )}
        <Button
          type="button"
          disabled={busy}
          onClick={() => void send('approve')}
        >
          {sending === 'approve' && <Spinner aria-hidden="true" />}
          {sending === 'approve' ? 'Aprovando…' : 'Aprovar e executar'}
        </Button>
      </div>

      <AlertDialog
        open={confirmCancel}
        onOpenChange={(open) => !busy && setConfirmCancel(open)}
      >
        <AlertDialogContent className="overscroll-contain">
          <AlertDialogHeader>
            <AlertDialogTitle>Cancelar esta execução?</AlertDialogTitle>
            <AlertDialogDescription>
              O plano não será executado e a execução termina como cancelada.
              Não dá para desfazer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Voltar</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                void send('cancel');
              }}
            >
              {sending === 'cancel' && <Spinner aria-hidden="true" />}
              {sending === 'cancel' ? 'Cancelando…' : 'Cancelar execução'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function PlanBody({
  summary,
  steps,
}: {
  summary: string;
  steps: RunPlanStep[];
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="font-serif text-base leading-relaxed break-words whitespace-pre-wrap [overflow-wrap:anywhere]">
        {summary}
      </p>
      <ol className="flex flex-col divide-y rounded-lg border bg-card">
        {steps.map((step, index) => (
          <li key={index} className="flex gap-3 p-3 text-sm">
            <span className="text-muted-foreground tabular-nums">
              {index + 1}.
            </span>
            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="break-words [overflow-wrap:anywhere]">
                {step.description}
              </p>
              {step.tools.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span>Ferramentas:</span>
                  <ToolList tools={step.tools} />
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Rodadas já decididas: o plano, a decisão e o comentário de quem revisou. */
export function RunApprovalHistory({
  approvals,
}: {
  approvals: RunApprovalRound[];
}) {
  const decided = approvals.filter((approval) => approval.decision !== null);
  if (decided.length === 0) return null;

  return (
    <section aria-labelledby="run-approvals">
      <h2 id="run-approvals" className="mb-3 text-xl font-semibold">
        Revisões do plano
      </h2>
      <ol className="flex flex-col divide-y rounded-xl border bg-card">
        {decided.map((approval) => (
          <li key={approval.round} className="flex flex-col gap-3 p-4">
            <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-muted-foreground">
              <span>
                Rodada {approval.round} ·{' '}
                <span className="font-medium text-foreground">
                  {approval.decision && DECISION_LABELS[approval.decision]}
                </span>
              </span>
              {approval.decidedAt && (
                <time dateTime={approval.decidedAt} className="tabular-nums">
                  {formatDateTime(approval.decidedAt)}
                </time>
              )}
            </p>
            <PlanBody summary={approval.summary} steps={approval.steps} />
            {approval.feedback && (
              <p className="text-sm break-words whitespace-pre-wrap [overflow-wrap:anywhere]">
                <span className="text-muted-foreground">Comentário: </span>
                {approval.feedback}
              </p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
