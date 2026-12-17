import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircleIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Controller,
  useForm,
  useWatch,
  type UseFormSetError,
} from 'react-hook-form';
import { Link, useBlocker, useNavigate } from 'react-router';
import { toast } from 'sonner';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useCronTools } from '@/hooks/use-cron-tools';
import { isApiError, type FieldError } from '@/lib/api-client';
import { formatCount } from '@/lib/format';
import { timeZoneSet } from '@/lib/time-zones';
import { cn } from '@/lib/utils';

import {
  agentToFormValues,
  emptyFormValues,
  toCreateRequest,
  toUpdateRequest,
} from '../form-values';
import {
  useActiveAgentOptions,
  useCreateAgent,
  useFetchAgent,
  useUpdateAgent,
} from '../hooks';
import { isKnownModel, MODEL_PROVIDERS, modelsByProvider } from '../models';
import {
  API_PATH_TO_FIELD,
  createAgentFormSchema,
  EXECUTION_MODES,
  EXECUTION_MODE_LABELS,
  TEMPERATURE_MAX,
  TEMPERATURE_MIN,
  type ExecutionMode,
  INSTRUCTIONS_MAX,
  isFormFieldPath,
  type Agent,
  type AgentFormField,
  type AgentFormValues,
} from '../schemas';
import { KNOWLEDGE_TOOL_ID, TOOLS } from '../tools';
import { CollectionPicker } from './collection-picker';
import { FieldMessage } from './field-message';
import { SchedulePreview } from './schedule-preview';
import { TimeZoneCombobox } from './time-zone-combobox';

const NAME_CONFLICT =
  'Já existe um agente ativo com este nome. Escolha outro nome.';
const NETWORK_ERROR =
  'Não foi possível salvar. Verifique sua conexão e tente de novo.';
const UNAVAILABLE_MODEL = 'Escolha um modelo disponível.';

const MODE_DESCRIPTIONS: Record<ExecutionMode, string> = {
  loop: 'Trabalha em voltas (perceber, raciocinar, agir, observar) até cumprir o objetivo. Usa ferramentas e pode fazer perguntas.',
  single_shot:
    'Uma chamada ao modelo com as instruções e a entrada. Mais rápido e barato, sem ferramentas nem perguntas.',
};

/** Ordem dos campos no formulário: o foco vai para o primeiro com erro. */
const FIELD_ORDER: AgentFormField[] = [
  'name',
  'description',
  'instructions',
  'executionMode',
  'objective',
  'model',
  'temperature',
  'tools',
  'knowledgeCollectionIds',
  'cronExpression',
  'cronTimezone',
  'agentTriggerTargetId',
];

export const CRON_SHORTCUTS = [
  { label: 'A cada hora', expression: '0 * * * *' },
  { label: 'Todo dia às 9h', expression: '0 9 * * *' },
  { label: 'Dias úteis às 9h', expression: '0 9 * * 1-5' },
  { label: 'Toda segunda às 9h', expression: '0 9 * * 1' },
] as const;

interface AgentFormProps {
  /** Ausente na criação. */
  agent?: Agent;
}

export function AgentForm({ agent }: AgentFormProps) {
  const editing = agent !== undefined;
  const navigate = useNavigate();
  const createMutation = useCreateAgent();
  const updateMutation = useUpdateAgent(agent?.id ?? '');
  const fetchAgent = useFetchAgent();
  const { tools } = useCronTools();
  const [formAlert, setFormAlert] = useState<string[] | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  /** Liga após um envio bem-sucedido para não bloquear a navegação. */
  const leavingRef = useRef(false);

  const schema = useMemo(
    () =>
      createAgentFormSchema(
        timeZoneSet(),
        tools ? (expression) => tools.validateCron(expression) : undefined,
      ),
    [tools],
  );
  const [defaultValues] = useState<AgentFormValues>(() =>
    agent ? agentToFormValues(agent) : emptyFormValues(),
  );

  const form = useForm<AgentFormValues>({
    resolver: zodResolver(schema) as never,
    defaultValues,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const {
    control,
    register,
    handleSubmit,
    setError,
    setValue,
    setFocus,
    formState: { errors, isDirty, isSubmitting },
  } = form;

  const [
    cronEnabled,
    cronExpression,
    cronTimezone,
    instructions,
    agentTriggerEnabled,
    executionMode,
  ] = useWatch({
    control,
    name: [
      'cronEnabled',
      'cronExpression',
      'cronTimezone',
      'instructions',
      'agentTriggerEnabled',
      'executionMode',
    ],
  });

  // Agentes ativos para o trigger Agent (só carrega quando ligado).
  const targetOptions = useActiveAgentOptions(agentTriggerEnabled);
  const chainTargets = useMemo(() => {
    const options = (targetOptions.data ?? [])
      .filter((option) => option.id !== agent?.id)
      .map((option) => ({ ...option, archived: false }));
    // Alvo salvo que foi arquivado: aparece marcado, sem poder ser escolhido de novo.
    const saved = agent?.triggers.agent.target;
    if (saved && !options.some((option) => option.id === saved.id)) {
      options.push({ id: saved.id, name: saved.name, archived: true });
    }
    return options;
  }, [targetOptions.data, agent]);

  // Modelo fora da lista: o Select abre vazio já com o erro (RF17.1).
  useEffect(() => {
    if (agent && !isKnownModel(agent.model)) {
      setError('model', { type: 'manual', message: UNAVAILABLE_MODEL });
    }
  }, [agent, setError]);

  const pending =
    createMutation.isPending || updateMutation.isPending || isSubmitting;
  useUnsavedChangesGuard(isDirty);
  const blocker = useBlocker(
    useCallback(
      ({ currentLocation, nextLocation }) =>
        isDirty &&
        !leavingRef.current &&
        currentLocation.pathname !== nextLocation.pathname,
      [isDirty],
    ),
  );

  // Erro inline da expressão já enquanto digita (sem esperar o envio).
  const liveCronError = useMemo(() => {
    if (!tools || !cronEnabled || cronExpression.trim() === '')
      return undefined;
    const result = tools.validateCron(cronExpression);
    return result.valid ? undefined : result.message;
  }, [tools, cronEnabled, cronExpression]);

  function leaveTo(path: string) {
    leavingRef.current = true;
    void navigate(path);
  }

  async function onSubmit(values: AgentFormValues) {
    setFormAlert(null);
    try {
      if (agent) {
        const body = toUpdateRequest(agent, values);
        if (Object.keys(body).length === 0) {
          toast.info('Nenhuma alteração para salvar.');
          return;
        }
        const saved = await updateMutation.mutateAsync(body);
        toast.success(
          saved.currentVersion > agent.currentVersion
            ? `Alterações salvas — versão ${saved.currentVersion} criada`
            : 'Alterações salvas',
        );
        leaveTo(`/agents/${saved.id}`);
      } else {
        const saved = await createMutation.mutateAsync(toCreateRequest(values));
        toast.success('Agente criado');
        leaveTo(`/agents/${saved.id}`);
      }
    } catch (error) {
      await handleApiError(error);
    }
  }

  async function handleApiError(error: unknown) {
    if (!isApiError(error) || error.isNetworkError) {
      toast.error(NETWORK_ERROR);
      return;
    }
    if (error.status === 409) {
      // Dois 409 possíveis no PATCH: nome em uso ou agente arquivado. O GET
      // seguinte decide, sem depender do texto da mensagem.
      if (agent) {
        try {
          const fresh = await fetchAgent(agent.id);
          if (fresh.status === 'archived') {
            toast.error(
              'Este agente foi arquivado e não pode mais ser editado.',
            );
            leaveTo(`/agents/${agent.id}`);
            return;
          }
        } catch {
          // Sem como confirmar: trata como conflito de nome.
        }
      }
      setError(
        'name',
        { type: 'server', message: NAME_CONFLICT },
        { shouldFocus: true },
      );
      return;
    }
    if (error.status === 400) {
      showFieldErrors(error.fieldErrors, error.message, setError);
      return;
    }
    showAlert([error.message]);
  }

  function showFieldErrors(
    issues: FieldError[] | undefined,
    message: string,
    set: UseFormSetError<AgentFormValues>,
  ) {
    if (!issues || issues.length === 0) {
      showAlert([message]);
      return;
    }
    const general: string[] = [];
    const fields = new Set<AgentFormField>();
    for (const issue of issues) {
      if (isFormFieldPath(issue.path)) {
        const field = API_PATH_TO_FIELD[issue.path];
        set(field, { type: 'server', message: capitalize(issue.message) });
        fields.add(field);
      } else {
        general.push(capitalize(issue.message));
      }
    }
    const first = FIELD_ORDER.find((field) => fields.has(field));
    if (general.length > 0) showAlert(general, { focus: !first });
    if (first) setFocus(first);
  }

  /** Alert do topo; recebe o foco quando nenhum campo recebeu. */
  function showAlert(messages: string[], { focus = true } = {}) {
    setFormAlert(messages);
    if (focus) requestAnimationFrame(() => alertRef.current?.focus());
  }

  const cronError = errors.cronExpression?.message ?? liveCronError;

  return (
    <>
      <form
        noValidate
        onSubmit={(event) => void handleSubmit(onSubmit)(event)}
        className="flex flex-col gap-8"
        aria-busy={pending}
      >
        {formAlert && (
          <Alert
            variant="destructive"
            ref={alertRef}
            tabIndex={-1}
            className="outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <AlertCircleIcon aria-hidden="true" />
            <AlertTitle>Não foi possível salvar o agente.</AlertTitle>
            <AlertDescription>
              {formAlert.length === 1 ? (
                <p>{formAlert[0]}</p>
              ) : (
                <ul className="ml-4 list-disc">
                  {formAlert.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              )}
            </AlertDescription>
          </Alert>
        )}

        <FormSection
          title="Identidade"
          description="Como o agente aparece na lista e nos detalhes."
        >
          <Field data-invalid={!!errors.name || undefined}>
            <FieldLabel htmlFor="agent-name">Nome</FieldLabel>
            <Input
              id="agent-name"
              autoComplete="off"
              placeholder="Ex.: Resumidor de PRs…"
              aria-invalid={!!errors.name || undefined}
              aria-describedby="agent-name-error"
              {...register('name')}
            />
            <FieldMessage
              id="agent-name-error"
              message={errors.name?.message}
            />
          </Field>
          <Field data-invalid={!!errors.description || undefined}>
            <FieldLabel htmlFor="agent-description">
              Descrição{' '}
              <span className="font-normal text-muted-foreground">
                (opcional)
              </span>
            </FieldLabel>
            <Textarea
              id="agent-description"
              autoComplete="off"
              rows={2}
              className="min-h-16"
              placeholder="Ex.: Resume pull requests abertos e aponta riscos…"
              aria-invalid={!!errors.description || undefined}
              aria-describedby="agent-description-error"
              {...register('description')}
            />
            <FieldMessage
              id="agent-description-error"
              message={errors.description?.message}
            />
          </Field>
        </FormSection>

        <FormSection
          title="Instruções"
          description="O que o agente faz, em texto corrido. É o prompt de sistema do agente."
        >
          <Field data-invalid={!!errors.instructions || undefined}>
            <div className="flex items-baseline justify-between gap-3">
              <FieldLabel htmlFor="agent-instructions">Instruções</FieldLabel>
              <span
                id="agent-instructions-count"
                className={cn(
                  'text-xs text-muted-foreground tabular-nums',
                  instructions.length > INSTRUCTIONS_MAX && 'text-destructive',
                )}
              >
                {formatCount(instructions.length)} /{' '}
                {formatCount(INSTRUCTIONS_MAX)}
              </span>
            </div>
            <Textarea
              id="agent-instructions"
              autoComplete="off"
              className="min-h-64 font-serif text-base leading-relaxed"
              placeholder="Ex.: Você é um assistente que lê cada pull request aberto e escreve um resumo…"
              aria-invalid={!!errors.instructions || undefined}
              aria-describedby="agent-instructions-error agent-instructions-count"
              {...register('instructions')}
            />
            <FieldMessage
              id="agent-instructions-error"
              message={errors.instructions?.message}
            />
          </Field>
        </FormSection>

        <FormSection
          title="Modo de execução"
          description="Como o agente trabalha em cada execução. Mudar o modo cria uma nova versão."
        >
          <Controller
            control={control}
            name="executionMode"
            render={({ field }) => (
              <div
                role="radiogroup"
                aria-label="Modo de execução"
                className="grid gap-3 sm:grid-cols-2"
              >
                {EXECUTION_MODES.map((mode) => {
                  const checked = field.value === mode;
                  return (
                    <label
                      key={mode}
                      className={cn(
                        'grid cursor-pointer grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl border bg-card p-4 transition-colors hover:bg-accent has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50',
                        checked &&
                          'border-primary bg-primary/5 hover:bg-primary/5',
                      )}
                    >
                      <input
                        type="radio"
                        name={field.name}
                        value={mode}
                        checked={checked}
                        onChange={() => field.onChange(mode)}
                        onBlur={field.onBlur}
                        ref={checked ? field.ref : undefined}
                        aria-describedby={`agent-mode-${mode}-description`}
                        className="row-span-2 mt-0.5 size-4 shrink-0 accent-primary focus-visible:outline-none"
                      />
                      <span className="font-medium">
                        {EXECUTION_MODE_LABELS[mode]}
                      </span>
                      <span
                        id={`agent-mode-${mode}-description`}
                        className="text-sm text-muted-foreground"
                      >
                        {MODE_DESCRIPTIONS[mode]}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          />
        </FormSection>

        <FormSection
          title="Objetivo"
          description="O que conta como terminado. O agente trabalha em voltas (perceber, raciocinar, agir, observar) até alcançar o objetivo ou concluir que ele é impossível. Em branco, a entrada da execução é o objetivo."
        >
          <Field data-invalid={!!errors.objective || undefined}>
            <FieldLabel htmlFor="agent-objective">
              Objetivo{' '}
              <span className="font-normal text-muted-foreground">
                (opcional)
              </span>
            </FieldLabel>
            <Textarea
              id="agent-objective"
              autoComplete="off"
              className="min-h-24"
              placeholder="Ex.: Entregar um resumo com os 3 pull requests mais urgentes e o motivo de cada um."
              aria-invalid={!!errors.objective || undefined}
              aria-describedby="agent-objective-error"
              {...register('objective')}
            />
            <FieldMessage
              id="agent-objective-error"
              message={errors.objective?.message}
            />
          </Field>
        </FormSection>

        <FormSection
          title="Modelo"
          description="O modelo de linguagem que executa o agente."
        >
          <Controller
            control={control}
            name="model"
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid || undefined}>
                <FieldLabel htmlFor="agent-model">Modelo</FieldLabel>
                <Select
                  name={field.name}
                  value={field.value || undefined}
                  onValueChange={field.onChange}
                >
                  <SelectTrigger
                    id="agent-model"
                    ref={field.ref}
                    onBlur={field.onBlur}
                    className="w-full sm:w-80"
                    aria-invalid={fieldState.invalid || undefined}
                    aria-describedby="agent-model-error"
                  >
                    <SelectValue placeholder="Escolha um modelo…" />
                  </SelectTrigger>
                  <SelectContent>
                    {MODEL_PROVIDERS.map((provider) => (
                      <SelectGroup key={provider}>
                        <SelectLabel>{provider}</SelectLabel>
                        {modelsByProvider(provider).map((model) => (
                          <SelectItem
                            key={model.id}
                            value={model.id}
                            translate="no"
                          >
                            {model.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
                <FieldMessage
                  id="agent-model-error"
                  message={fieldState.error?.message}
                />
              </Field>
            )}
          />
          <Field data-invalid={!!errors.temperature || undefined}>
            <FieldLabel htmlFor="agent-temperature">
              Temperatura{' '}
              <span className="font-normal text-muted-foreground">
                (opcional)
              </span>
            </FieldLabel>
            <Input
              id="agent-temperature"
              inputMode="decimal"
              autoComplete="off"
              className="w-full sm:w-32 tabular-nums"
              placeholder="Padrão"
              aria-invalid={!!errors.temperature || undefined}
              aria-describedby="agent-temperature-description agent-temperature-error"
              {...register('temperature')}
            />
            <FieldDescription id="agent-temperature-description">
              De {TEMPERATURE_MIN} a {TEMPERATURE_MAX}. Mais baixa, respostas
              mais previsíveis; mais alta, mais variadas. Vazio usa o padrão do
              provedor. Alguns modelos de raciocínio ignoram a temperatura.
            </FieldDescription>
            <FieldMessage
              id="agent-temperature-error"
              message={errors.temperature?.message}
            />
          </Field>
        </FormSection>

        <FormSection
          title="Ferramentas"
          description="O que o agente pode usar durante a execução, além do modelo. Mudar as ferramentas cria uma nova versão."
        >
          {executionMode === 'single_shot' && (
            <p className="text-sm text-muted-foreground">
              No modo single shot o agente não usa ferramentas: as escolhidas
              ficam salvas e voltam a valer no modo loop.
            </p>
          )}
          <Controller
            control={control}
            name="requiresApproval"
            render={({ field }) => (
              <Field orientation="horizontal">
                <Switch
                  id="agent-requires-approval"
                  name={field.name}
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  onBlur={field.onBlur}
                  ref={field.ref}
                  aria-describedby="agent-requires-approval-description"
                />
                <FieldContent>
                  <FieldLabel htmlFor="agent-requires-approval">
                    Exige aprovação
                  </FieldLabel>
                  <FieldDescription id="agent-requires-approval-description">
                    O agente propõe um plano e não executa nenhuma ferramenta
                    até alguém aprovar.
                    {executionMode === 'single_shot' &&
                      ' No modo single shot não há plano a aprovar: a opção volta a valer no modo loop.'}
                  </FieldDescription>
                </FieldContent>
              </Field>
            )}
          />
          <Controller
            control={control}
            name="tools"
            render={({ field }) => (
              <div
                role="group"
                aria-label="Ferramentas"
                className="flex flex-col gap-5"
              >
                {TOOLS.map((tool) => {
                  const id = `agent-tool-${tool.id}`;
                  const checked = field.value.includes(tool.id);
                  return (
                    <Field key={tool.id} orientation="horizontal">
                      <Switch
                        id={id}
                        checked={checked}
                        onCheckedChange={(on) =>
                          field.onChange(
                            on
                              ? [...field.value, tool.id]
                              : field.value.filter((item) => item !== tool.id),
                          )
                        }
                        onBlur={field.onBlur}
                        aria-describedby={`${id}-description`}
                      />
                      <FieldContent>
                        <FieldLabel htmlFor={id}>{tool.label}</FieldLabel>
                        <FieldDescription id={`${id}-description`}>
                          {tool.description}
                        </FieldDescription>
                        {tool.id === KNOWLEDGE_TOOL_ID && checked && (
                          <Controller
                            control={control}
                            name="knowledgeCollectionIds"
                            render={({ field: collections, fieldState }) => (
                              <CollectionPicker
                                value={collections.value}
                                onChange={collections.onChange}
                                onBlur={collections.onBlur}
                                buttonRef={collections.ref}
                                error={fieldState.error?.message}
                              />
                            )}
                          />
                        )}
                      </FieldContent>
                    </Field>
                  );
                })}
              </div>
            )}
          />
        </FormSection>

        <FormSection
          title="Memória"
          description="O que o agente lembra entre execuções e anota durante cada uma. Ligar ou desligar não cria uma nova versão."
        >
          <Controller
            control={control}
            name="memoryEnabled"
            render={({ field }) => (
              <Field orientation="horizontal">
                <Switch
                  id="agent-memory"
                  name={field.name}
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  onBlur={field.onBlur}
                  ref={field.ref}
                  aria-describedby="agent-memory-description"
                />
                <FieldContent>
                  <FieldLabel htmlFor="agent-memory">Memória ligada</FieldLabel>
                  <FieldDescription id="agent-memory-description">
                    O agente guarda fatos que valem para as próximas execuções e
                    mantém um bloco de notas durante cada uma.
                    {executionMode === 'single_shot' &&
                      ' No modo single shot a memória não é usada.'}
                  </FieldDescription>
                </FieldContent>
              </Field>
            )}
          />
        </FormSection>

        <FormSection
          title="Como o agente roda"
          description="Defina se ele pode ser executado manualmente, se roda sozinho em uma agenda e se dispara outro agente ao terminar."
        >
          <Controller
            control={control}
            name="endpointEnabled"
            render={({ field }) => (
              <Field orientation="horizontal">
                <Switch
                  id="agent-endpoint"
                  name={field.name}
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  onBlur={field.onBlur}
                  ref={field.ref}
                  aria-describedby="agent-endpoint-description"
                />
                <FieldContent>
                  <FieldLabel htmlFor="agent-endpoint">
                    Permitir execução manual
                  </FieldLabel>
                  <FieldDescription id="agent-endpoint-description">
                    Quem usa a plataforma pode executar o agente pela página
                    dele.
                  </FieldDescription>
                </FieldContent>
              </Field>
            )}
          />
          <Controller
            control={control}
            name="cronEnabled"
            render={({ field }) => (
              <Field orientation="horizontal">
                <Switch
                  id="agent-cron"
                  name={field.name}
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  onBlur={field.onBlur}
                  ref={field.ref}
                  aria-describedby="agent-cron-description"
                  aria-controls="agent-schedule"
                  aria-expanded={field.value}
                />
                <FieldContent>
                  <FieldLabel htmlFor="agent-cron">
                    Executar em uma agenda
                  </FieldLabel>
                  <FieldDescription id="agent-cron-description">
                    O agente roda sozinho nos horários definidos.
                  </FieldDescription>
                </FieldContent>
              </Field>
            )}
          />

          {cronEnabled && (
            <div
              id="agent-schedule"
              className="grid gap-6 rounded-xl border bg-canvas/60 p-4 animate-in fade-in-0 slide-in-from-top-1 duration-200 md:grid-cols-[minmax(0,1fr)_minmax(0,16rem)] md:p-5"
            >
              <FieldGroup className="gap-5">
                <Field data-invalid={!!cronError || undefined}>
                  <FieldLabel htmlFor="agent-cron-expression">
                    Expressão da agenda (cron)
                  </FieldLabel>
                  <Input
                    id="agent-cron-expression"
                    autoComplete="off"
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    translate="no"
                    className="font-mono"
                    placeholder="0 9 * * 1-5…"
                    aria-invalid={!!cronError || undefined}
                    aria-describedby="agent-cron-expression-help agent-cron-expression-error"
                    {...register('cronExpression')}
                  />
                  <FieldDescription id="agent-cron-expression-help">
                    Cinco campos: minuto, hora, dia do mês, mês e dia da semana.
                  </FieldDescription>
                  <FieldMessage
                    id="agent-cron-expression-error"
                    message={cronError}
                  />
                  <div
                    className="flex flex-wrap gap-2"
                    role="group"
                    aria-label="Atalhos de agenda"
                  >
                    {CRON_SHORTCUTS.map((shortcut) => (
                      <Button
                        key={shortcut.expression}
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() =>
                          setValue('cronExpression', shortcut.expression, {
                            shouldDirty: true,
                            shouldValidate: !!errors.cronExpression,
                          })
                        }
                      >
                        {shortcut.label}
                      </Button>
                    ))}
                  </div>
                </Field>
                <Controller
                  control={control}
                  name="cronTimezone"
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid || undefined}>
                      <FieldLabel htmlFor="agent-cron-timezone">
                        Fuso horário
                      </FieldLabel>
                      <TimeZoneCombobox
                        id="agent-cron-timezone"
                        ref={field.ref}
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                        invalid={fieldState.invalid}
                        describedBy="agent-cron-timezone-error"
                      />
                      <FieldMessage
                        id="agent-cron-timezone-error"
                        message={fieldState.error?.message}
                      />
                    </Field>
                  )}
                />
              </FieldGroup>
              <div className="flex min-w-0 flex-col gap-2 border-t pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-5">
                <p className="text-xs font-medium text-muted-foreground">
                  Pré-visualização
                </p>
                <div aria-live="polite">
                  {cronExpression.trim() !== '' && !cronError ? (
                    <SchedulePreview
                      expression={cronExpression}
                      timeZone={cronTimezone}
                    />
                  ) : (
                    <p className="text-muted-foreground">
                      Escreva uma expressão ou escolha um atalho para ver quando
                      o agente roda.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          <Controller
            control={control}
            name="agentTriggerEnabled"
            render={({ field }) => (
              <Field orientation="horizontal">
                <Switch
                  id="agent-chain"
                  name={field.name}
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  onBlur={field.onBlur}
                  ref={field.ref}
                  aria-describedby="agent-chain-description"
                  aria-controls="agent-chain-target-panel"
                  aria-expanded={field.value}
                />
                <FieldContent>
                  <FieldLabel htmlFor="agent-chain">
                    Disparar outro agente ao terminar
                  </FieldLabel>
                  <FieldDescription id="agent-chain-description">
                    Quando uma execução termina com sucesso, o agente escolhido
                    roda em seguida, recebendo a saída como entrada.
                  </FieldDescription>
                </FieldContent>
              </Field>
            )}
          />

          {agentTriggerEnabled && (
            <div
              id="agent-chain-target-panel"
              className="rounded-xl border bg-canvas/60 p-4 animate-in fade-in-0 slide-in-from-top-1 duration-200 md:p-5"
            >
              <Controller
                control={control}
                name="agentTriggerTargetId"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid || undefined}>
                    <FieldLabel htmlFor="agent-chain-target">
                      Agente a executar ao final
                    </FieldLabel>
                    <Select
                      name={field.name}
                      value={field.value || undefined}
                      onValueChange={field.onChange}
                      disabled={targetOptions.isPending}
                    >
                      <SelectTrigger
                        id="agent-chain-target"
                        ref={field.ref}
                        onBlur={field.onBlur}
                        className="w-full sm:w-80"
                        aria-invalid={fieldState.invalid || undefined}
                        aria-describedby="agent-chain-target-help agent-chain-target-error"
                      >
                        <SelectValue
                          placeholder={
                            targetOptions.isPending
                              ? 'Carregando agentes…'
                              : 'Escolha um agente ativo…'
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {chainTargets.map((option) => (
                          <SelectItem
                            key={option.id}
                            value={option.id}
                            disabled={option.archived}
                          >
                            {option.archived
                              ? `${option.name} (arquivado)`
                              : option.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FieldDescription id="agent-chain-target-help">
                      {targetOptions.isError
                        ? 'Não foi possível carregar os agentes. Recarregue a página.'
                        : chainTargets.length === 0 && !targetOptions.isPending
                          ? 'Nenhum outro agente ativo. Crie um agente para poder encadear.'
                          : 'Lista os agentes ativos, exceto este.'}
                    </FieldDescription>
                    <FieldMessage
                      id="agent-chain-target-error"
                      message={fieldState.error?.message}
                    />
                  </Field>
                )}
              />
            </div>
          )}
        </FormSection>

        <div className="flex flex-col-reverse gap-2 border-t pt-6 sm:flex-row sm:justify-end">
          <Button variant="ghost" asChild>
            <Link to={editing ? `/agents/${agent.id}` : '/agents'}>
              Cancelar
            </Link>
          </Button>
          <Button type="submit" disabled={pending}>
            {pending && <Spinner data-icon="inline-start" />}
            {pending
              ? editing
                ? 'Salvando…'
                : 'Criando…'
              : editing
                ? 'Salvar alterações'
                : 'Criar agente'}
          </Button>
        </div>
      </form>

      <AlertDialog open={blocker.state === 'blocked'}>
        <AlertDialogContent className="overscroll-contain">
          <AlertDialogHeader>
            <AlertDialogTitle>Descartar alterações?</AlertDialogTitle>
            <AlertDialogDescription>
              Você tem alterações que ainda não foram salvas. Se sair agora,
              elas serão perdidas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => blocker.reset?.()}>
              Continuar editando
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => blocker.proceed?.()}
            >
              Descartar alterações
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="grid gap-4 border-t pt-6 first-of-type:border-t-0 first-of-type:pt-0 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-8">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <FieldGroup className="min-w-0 gap-5">{children}</FieldGroup>
    </section>
  );
}

/** Fechar a aba ou recarregar com alterações não salvas pede confirmação. */
function useUnsavedChangesGuard(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [active]);
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
