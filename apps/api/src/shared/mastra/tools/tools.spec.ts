import { describe, expect, it, vi } from 'vitest';

import { buildAgentTools } from './agent-tools.js';
import { createCursorTool, loadCursorToolConfig } from './cursor.tool.js';
import {
  createGoogleSearchTool,
  loadGoogleSearchConfig,
  searchGoogle,
  type FetchLike,
} from './google-search.tool.js';
import {
  createShellTool,
  loadShellToolConfig,
  runShell,
  shellRefusal,
} from './shell.tool.js';
import { normalizeToolIds, truncateOutput } from './tool-catalog.js';

// `execute` da Mastra recebe (input, context); nos testes o contexto é vazio.
type Executable = { execute?: (input: never, context: never) => unknown };
const run = (tool: Executable, input: object) =>
  tool.execute!(input as never, {} as never) as Promise<
    Record<string, unknown>
  >;

describe('tool-catalog', () => {
  it('normaliza ids na ordem do catálogo, sem repetir', () => {
    expect(normalizeToolIds(['shell', 'cursor', 'shell'])).toEqual([
      'cursor',
      'shell',
    ]);
    expect(normalizeToolIds(['x', 'google_search'])).toEqual([
      'google_search',
      'x',
    ]);
  });

  it('trunca saídas longas', () => {
    expect(truncateOutput('abcdef', 3)).toContain('abc\n… [saída truncada');
    expect(truncateOutput('ab', 3)).toBe('ab');
  });

  it('monta só as tools conhecidas', () => {
    expect(Object.keys(buildAgentTools(['shell', 'nope'], {}))).toEqual([
      'shell',
    ]);
  });
});

describe('shell tool', () => {
  const enabled = loadShellToolConfig({ SHELL_TOOL_ENABLED: 'true' });

  it('vem desligada por padrão', () => {
    const config = loadShellToolConfig({});
    expect(config.enabled).toBe(false);
    expect(shellRefusal('ls', config)).toMatch(/desligada/);
  });

  it('com lista de permitidos, recusa outros programas e encadeamento', () => {
    const config = loadShellToolConfig({
      SHELL_TOOL_ENABLED: 'true',
      SHELL_TOOL_ALLOWED_COMMANDS: 'git, ls',
    });
    expect(shellRefusal('git status', config)).toBeNull();
    expect(shellRefusal('rm -rf /', config)).toMatch(/não permitido/);
    expect(shellRefusal('ls; rm -rf /', config)).toMatch(/encadear/);
    expect(shellRefusal('ls $(whoami)', config)).toMatch(/encadear/);
  });

  it('devolve stdout e código de saída do runner', async () => {
    const runner = vi.fn().mockResolvedValue({
      exitCode: 0,
      stdout: 'ok\n',
      stderr: '',
      timedOut: false,
    });
    const result = await run(createShellTool(enabled, runner), {
      command: ' echo ok ',
    });
    expect(runner).toHaveBeenCalledWith('echo ok', expect.any(Object));
    expect(result).toMatchObject({ ok: true, exitCode: 0, stdout: 'ok\n' });
  });

  it('não executa quando recusada', async () => {
    const runner = vi.fn();
    const result = await run(createShellTool(loadShellToolConfig({}), runner), {
      command: 'ls',
    });
    expect(runner).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
  });

  it('executa de verdade no shell do sistema', async () => {
    const result = await runShell('node -e "process.stdout.write(\'oi\')"', {
      timeoutMs: 10_000,
    });
    expect(result).toMatchObject({ exitCode: 0, stdout: 'oi' });
  });
});

describe('google search tool', () => {
  const okFetch = (body: unknown) =>
    vi.fn<FetchLike>().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(body),
    });

  it('usa o Serper por padrão', async () => {
    const fetchFn = okFetch({
      organic: [{ title: 'T', link: 'https://x', snippet: 'S' }],
    });
    const config = loadGoogleSearchConfig({ SERPER_API_KEY: 'k' });
    await expect(searchGoogle(config, 'nestjs', 3, fetchFn)).resolves.toEqual([
      { title: 'T', link: 'https://x', snippet: 'S' },
    ]);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('https://google.serper.dev/search');
    expect(JSON.parse(init!.body as string)).toEqual({ q: 'nestjs', num: 3 });
  });

  it('usa a Custom Search JSON API quando configurada', async () => {
    const fetchFn = okFetch({ items: [{ title: 'A', link: 'l' }] });
    const config = loadGoogleSearchConfig({
      GOOGLE_SEARCH_PROVIDER: 'google_cse',
      GOOGLE_SEARCH_API_KEY: 'k',
      GOOGLE_SEARCH_ENGINE_ID: 'cx1',
    });
    const results = await searchGoogle(config, 'a b', 2, fetchFn);
    expect(results).toEqual([{ title: 'A', link: 'l', snippet: '' }]);
    const url = new URL(fetchFn.mock.calls[0][0]);
    expect(url.searchParams.get('cx')).toBe('cx1');
    expect(url.searchParams.get('q')).toBe('a b');
  });

  it('responde com erro claro sem chave, sem chamar a rede', async () => {
    const fetchFn = okFetch({});
    const result = await run(
      createGoogleSearchTool(loadGoogleSearchConfig({}), fetchFn),
      { query: 'x' },
    );
    expect(fetchFn).not.toHaveBeenCalled();
    expect(result).toEqual({
      ok: false,
      error: 'A busca no Google não está configurada na API (SERPER_API_KEY).',
    });
  });

  it('não vaza detalhes quando o provedor falha', async () => {
    const fetchFn = vi
      .fn<FetchLike>()
      .mockResolvedValue({ ok: false, status: 403, json: vi.fn() });
    const result = await run(
      createGoogleSearchTool(
        loadGoogleSearchConfig({ SERPER_API_KEY: 'k' }),
        fetchFn,
      ),
      { query: 'x' },
    );
    expect(result).toEqual({
      ok: false,
      error: 'O provedor de busca respondeu 403.',
    });
  });
});

describe('cursor tool', () => {
  it('lê modelo e workspace do ambiente', () => {
    expect(
      loadCursorToolConfig({
        CURSOR_API_KEY: 'key',
        CURSOR_WORKSPACE_DIR: '/repo',
      }),
    ).toEqual({ apiKey: 'key', model: 'composer-2', cwd: '/repo' });
  });

  it('delega o prompt ao cliente do Cursor SDK', async () => {
    const client = vi.fn().mockResolvedValue({
      status: 'finished',
      result: 'feito',
      error: null,
      durationMs: 10,
    });
    const tool = createCursorTool(
      { apiKey: 'key', model: 'composer-2' },
      client,
    );
    await expect(run(tool, { prompt: 'refatore' })).resolves.toEqual({
      ok: true,
      status: 'finished',
      result: 'feito',
      error: null,
      durationMs: 10,
    });
    expect(client).toHaveBeenCalledWith(
      'refatore',
      { apiKey: 'key', model: 'composer-2' },
      undefined,
    );
  });

  it('sem CURSOR_API_KEY não chama o SDK', async () => {
    const client = vi.fn();
    const result = await run(
      createCursorTool({ model: 'composer-2' }, client),
      { prompt: 'x' },
    );
    expect(client).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
  });

  it('mascara chaves em erros do SDK', async () => {
    const client = vi.fn().mockRejectedValue(new Error('bad key-abc123'));
    const result = await run(
      createCursorTool({ apiKey: 'k', model: 'm' }, client),
      { prompt: 'x' },
    );
    expect(result.error).toBe('Falha ao chamar o Cursor: bad key-***');
  });
});
