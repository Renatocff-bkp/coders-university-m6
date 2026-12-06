// Leitura de agendas cron no navegador. Os pacotes `cron` (com `luxon`) e
// `cronstrue` são carregados sob demanda para não entrarem no bundle inicial.
// As regras de validação são as mesmas da API (spec 001): exatamente 5 campos
// e `validateCronExpression` do pacote `cron`.

export interface CronValidation {
  valid: boolean;
  message?: string;
}

export interface CronTools {
  describeCron: (expression: string) => string;
  nextRuns: (expression: string, timeZone: string, count: number) => Date[];
  validateCron: (expression: string) => CronValidation;
}

let toolsPromise: Promise<CronTools> | undefined;

/** Carrega (uma vez) as bibliotecas de cron e devolve os utilitários. */
export function loadCronTools(): Promise<CronTools> {
  toolsPromise ??= createTools().catch((error: unknown) => {
    toolsPromise = undefined;
    throw error;
  });
  return toolsPromise;
}

async function createTools(): Promise<CronTools> {
  // `cron/dist/time.js` evita a entrada principal do pacote, que importa
  // `child_process` (só existe no Node).
  const [{ CronTime }, cronstrueModule] = await Promise.all([
    import('cron/dist/time.js'),
    import('cronstrue'),
    import('cronstrue/locales/pt_BR'),
  ]);
  const cronstrue = cronstrueModule.default;

  function validateCron(expression: string): CronValidation {
    const trimmed = expression.trim();
    if (trimmed === '') {
      return { valid: false, message: 'Informe a expressão da agenda.' };
    }
    if (trimmed.split(/\s+/).length !== 5) {
      return {
        valid: false,
        message: 'Use 5 campos: minuto, hora, dia do mês, mês e dia da semana.',
      };
    }
    if (!CronTime.validateCronExpression(trimmed).valid) {
      return { valid: false, message: 'Expressão cron inválida.' };
    }
    return { valid: true };
  }

  function describeCron(expression: string): string {
    const text = cronstrue.toString(expression.trim(), {
      locale: 'pt_BR',
      use24HourTimeFormat: true,
      throwExceptionOnParseError: true,
    });
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function nextRuns(
    expression: string,
    timeZone: string,
    count: number,
  ): Date[] {
    const runs = new CronTime(expression.trim(), timeZone).sendAt(count);
    return runs.map((run) => run.toJSDate());
  }

  return { describeCron, nextRuns, validateCron };
}
