import { CircleAlertIcon, MessageCircleQuestionIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FieldError, FieldLegend, FieldSet } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { isApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';

import { useAnswerRun } from '../hooks';
import { RUN_ANSWER_MAX, type RunQuestion } from '../types';

/** Valor do radio "Outra resposta" (texto livre). */
const OTHER = '__other__';
const NETWORK_ERROR =
  'Não foi possível enviar as respostas. Verifique se a API está rodando e tente de novo.';

interface Draft {
  choice: string | null;
  other: string;
}

function answerOf(question: RunQuestion, draft: Draft): string {
  if (question.options.length === 0 || draft.choice === OTHER) {
    return draft.other.trim();
  }
  return draft.choice ?? '';
}

/**
 * Perguntas do agente quando falta esclarecimento (estilo feature-concept):
 * cada pergunta com as opções sugeridas e, sempre, a opção de escrever.
 */
export function RunQuestions({
  runId,
  questions,
}: {
  runId: string;
  questions: RunQuestion[];
}) {
  const answer = useAnswerRun(runId);
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    questions.map(() => ({ choice: null, other: '' })),
  );
  const [missing, setMissing] = useState<number[]>([]);
  const [alert, setAlert] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const headingId = useId();

  const update = (index: number, patch: Partial<Draft>) => {
    setDrafts((current) =>
      current.map((draft, i) => (i === index ? { ...draft, ...patch } : draft)),
    );
    setMissing((current) => current.filter((i) => i !== index));
  };

  async function submit() {
    if (answer.isPending) return;
    const answers = questions.map((question, i) =>
      answerOf(question, drafts[i]),
    );
    const empty = answers.flatMap((value, i) => (value ? [] : [i]));
    setMissing(empty);
    if (empty.length > 0) {
      formRef.current
        ?.querySelector<HTMLElement>(
          `[data-question="${empty[0]}"] input, [data-question="${empty[0]}"] textarea`,
        )
        ?.focus();
      return;
    }
    setAlert(null);
    try {
      await answer.mutateAsync(answers);
    } catch (error) {
      setAlert(
        isApiError(error) && !error.isNetworkError
          ? error.message
          : NETWORK_ERROR,
      );
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-5 rounded-xl border border-primary/40 bg-primary/5 p-4 sm:p-5"
    >
      <header className="flex items-start gap-3">
        <MessageCircleQuestionIcon
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 text-primary"
        />
        <div className="flex flex-col gap-1">
          <h2 id={headingId} className="text-xl font-semibold">
            O agente precisa de você
          </h2>
          <p className="text-sm text-muted-foreground">
            Responda para a execução continuar. Escolha uma opção ou escreva sua
            própria resposta.
          </p>
        </div>
      </header>

      <form
        ref={formRef}
        noValidate
        className="flex flex-col gap-6"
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

        {questions.map((question, i) => (
          <QuestionField
            key={`${question.round}-${question.index}`}
            number={i + 1}
            question={question}
            draft={drafts[i]}
            invalid={missing.includes(i)}
            disabled={answer.isPending}
            onChange={(patch) => update(i, patch)}
          />
        ))}

        <div className="flex justify-end">
          <Button type="submit" disabled={answer.isPending}>
            {answer.isPending && <Spinner aria-hidden="true" />}
            {answer.isPending ? 'Enviando…' : 'Enviar respostas'}
          </Button>
        </div>
      </form>
    </section>
  );
}

function QuestionField({
  number,
  question,
  draft,
  invalid,
  disabled,
  onChange,
}: {
  number: number;
  question: RunQuestion;
  draft: Draft;
  invalid: boolean;
  disabled: boolean;
  onChange: (patch: Partial<Draft>) => void;
}) {
  const name = useId();
  const errorId = useId();
  const freeOnly = question.options.length === 0;
  const showText = freeOnly || draft.choice === OTHER;
  const textRef = useRef<HTMLTextAreaElement>(null);
  const focusText = useRef(false);

  // Ao escolher "Outra resposta", leva o foco ao campo que acabou de aparecer.
  useEffect(() => {
    if (showText && focusText.current) {
      focusText.current = false;
      textRef.current?.focus();
    }
  }, [showText]);

  return (
    <FieldSet
      data-question={number - 1}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? errorId : undefined}
      className="gap-3"
    >
      <FieldLegend className="text-base font-medium leading-snug break-words [overflow-wrap:anywhere]">
        <span className="mr-1.5 text-muted-foreground tabular-nums">
          {number}.
        </span>
        {question.question}
      </FieldLegend>

      {!freeOnly && (
        <div role="radiogroup" className="flex flex-col gap-2">
          {[...question.options, OTHER].map((option) => {
            const checked = draft.choice === option;
            return (
              <label
                key={option}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-lg border bg-card px-3 py-2.5 text-sm transition-colors hover:bg-accent has-focus-visible:ring-2 has-focus-visible:ring-ring',
                  checked && 'border-primary bg-primary/10 hover:bg-primary/10',
                  disabled && 'cursor-not-allowed opacity-60',
                )}
              >
                <input
                  type="radio"
                  name={name}
                  value={option}
                  checked={checked}
                  disabled={disabled}
                  onChange={() => {
                    focusText.current = option === OTHER;
                    onChange({ choice: option });
                  }}
                  className="size-4 shrink-0 accent-primary focus-visible:outline-none"
                />
                <span className="break-words [overflow-wrap:anywhere]">
                  {option === OTHER ? 'Outra resposta…' : option}
                </span>
              </label>
            );
          })}
        </div>
      )}

      {showText && (
        <div className="flex flex-col gap-1.5">
          <Textarea
            aria-label={
              freeOnly
                ? `Resposta para: ${question.question}`
                : 'Escreva sua resposta'
            }
            placeholder="Escreva sua resposta"
            value={draft.other}
            disabled={disabled}
            maxLength={RUN_ANSWER_MAX}
            rows={2}
            ref={textRef}
            onChange={(event) => onChange({ other: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
        </div>
      )}

      {invalid && <FieldError id={errorId}>Responda esta pergunta.</FieldError>}
    </FieldSet>
  );
}

/** Perguntas já respondidas, por rodada, para entender o que guiou o agente. */
export function RunAnsweredQuestions({
  questions,
}: {
  questions: RunQuestion[];
}) {
  const answered = questions.filter((question) => question.answer !== null);
  if (answered.length === 0) return null;

  return (
    <section aria-labelledby="run-answers">
      <h2 id="run-answers" className="mb-3 text-xl font-semibold">
        Perguntas e respostas
      </h2>
      <ol className="flex flex-col divide-y rounded-xl border bg-card">
        {answered.map((question) => (
          <li
            key={`${question.round}-${question.index}`}
            className="flex flex-col gap-1.5 p-4"
          >
            <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-muted-foreground">
              <span>Rodada {question.round}</span>
              {question.answeredAt && (
                <time dateTime={question.answeredAt} className="tabular-nums">
                  {formatDateTime(question.answeredAt)}
                </time>
              )}
            </p>
            <p className="font-medium break-words [overflow-wrap:anywhere]">
              {question.question}
            </p>
            <p className="whitespace-pre-wrap break-words text-foreground [overflow-wrap:anywhere]">
              <span className="sr-only">Resposta: </span>
              {question.answer}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}
