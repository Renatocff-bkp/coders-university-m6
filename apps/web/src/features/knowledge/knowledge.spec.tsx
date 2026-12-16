import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { HR_COLLECTION_ID } from '../../test/fixtures/knowledge';
import { db } from '../../test/msw/handlers';
import { renderApp } from '../../test/render';
import { addFiles, formatBytes } from './files';

describe('Base de conhecimento (/rag)', () => {
  beforeEach(() => db.reset());

  it('CA2: item de menu ativo e estado vazio com "Nova coleção"', async () => {
    db.knowledge.reset(false);
    renderApp('/rag');
    expect(
      await screen.findByRole('heading', { name: 'Nenhuma coleção ainda' }),
    ).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Principal' });
    expect(
      within(nav).getByRole('link', { name: 'Base de conhecimento' }),
    ).toHaveAttribute('data-active', 'true');
    expect(document.title).toBe('Base de conhecimento — Agentes');
  });

  it('lista as coleções com contagens e abre a coleção', async () => {
    const { user, router } = renderApp('/rag');
    const link = await screen.findByRole('link', { name: 'Políticas de RH' });
    expect(
      screen.getByRole('link', { name: 'Atendimento' }),
    ).toBeInTheDocument();
    await user.click(link);
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/rag/${HR_COLLECTION_ID}`),
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Políticas de RH' }),
    ).toBeInTheDocument();
  });

  it('CA1: cria uma coleção e vai para ela; nome repetido mostra erro', async () => {
    const { user, router } = renderApp('/rag');
    await user.click(
      await screen.findByRole('button', { name: 'Nova coleção' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Nome'), 'políticas de rh');
    await user.click(
      within(dialog).getByRole('button', { name: 'Criar coleção' }),
    );
    expect(
      await within(dialog).findByText('Já existe uma coleção com esse nome.'),
    ).toBeInTheDocument();

    await user.clear(within(dialog).getByLabelText('Nome'));
    await user.type(within(dialog).getByLabelText('Nome'), 'Contratos');
    await user.click(
      within(dialog).getByRole('button', { name: 'Criar coleção' }),
    );
    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(/^\/rag\/[0-9a-f-]+$/),
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Contratos' }),
    ).toBeInTheDocument();
  });

  it('CA3: colar texto cria documento que passa de "Na fila" a "Pronto"', async () => {
    const { user } = renderApp(`/rag/${HR_COLLECTION_ID}`);
    await user.click(await screen.findByRole('tab', { name: 'Colar texto' }));
    await user.type(screen.getByLabelText('Título'), 'Horário de atendimento');
    await user.type(screen.getByLabelText('Texto'), 'Atendemos das 8h às 18h.');
    await user.click(screen.getByRole('button', { name: 'Adicionar' }));
    expect(
      await screen.findByText('Texto na fila de processamento'),
    ).toBeInTheDocument();
    const row = (await screen.findByText('Horário de atendimento')).closest(
      'tr',
    )!;
    await waitFor(
      () => expect(within(row).getByText('Pronto')).toBeInTheDocument(),
      {
        timeout: 6_000,
      },
    );
  });

  it('mostra erro do documento que falhou e filtra por status', async () => {
    const { user } = renderApp(`/rag/${HR_COLLECTION_ID}`);
    expect(
      await screen.findByText('Nenhum texto encontrado no arquivo.'),
    ).toBeInTheDocument();
    const filter = screen.getByRole('navigation', {
      name: 'Filtrar documentos por status',
    });
    await user.click(within(filter).getByRole('link', { name: 'Falhou' }));
    await waitFor(() =>
      expect(
        screen.queryByText('Política de reembolso'),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Contrato escaneado')).toBeInTheDocument();
  });

  it('CA9: excluir documento pede confirmação e tira da lista', async () => {
    const { user } = renderApp(`/rag/${HR_COLLECTION_ID}`);
    await user.click(
      await screen.findByRole('button', { name: 'Excluir Manual de férias' }),
    );
    const dialog = await screen.findByRole('alertdialog');
    await user.click(
      within(dialog).getByRole('button', { name: 'Excluir documento' }),
    );
    expect(await screen.findByText('Documento excluído')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByText('Manual de férias')).not.toBeInTheDocument(),
    );
  });

  it('CA5: envia arquivos válidos e mostra os recusados pela API', async () => {
    const { user, container } = renderApp(`/rag/${HR_COLLECTION_ID}`);
    await screen.findByRole('heading', { name: 'Adicionar conteúdo' });
    const input =
      container.querySelector<HTMLInputElement>('input[type=file]')!;
    await user.upload(input, [
      new File(['# Guia'], 'guia.md', { type: 'text/markdown' }),
      new File(['x'], 'corrompido.pdf', { type: 'application/pdf' }),
    ]);
    // .exe nem é aceito pelo `accept`; a validação local cobre os demais.
    const list = screen.getByRole('list', { name: 'Arquivos selecionados' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Enviar 2 arquivos' }));
    expect(
      await screen.findByText('1 arquivo na fila de processamento'),
    ).toBeInTheDocument();
    expect(screen.getByText('Arquivos não aceitos')).toBeInTheDocument();
    expect(
      screen.getByText(/O conteúdo não corresponde à extensão/),
    ).toBeInTheDocument();
  });

  it('CA11: sem chave da OpenAI, alerta e desabilita a ingestão', async () => {
    db.knowledge.status.embedding.configured = false;
    renderApp(`/rag/${HR_COLLECTION_ID}`);
    expect(
      await screen.findByText('Falta a chave da OpenAI'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Selecionar arquivos' }),
    ).toBeDisabled();
  });

  it('CA10: índice divergente oferece "Reindexar"', async () => {
    db.knowledge.status = {
      ...db.knowledge.status,
      diverged: true,
      vectors: 0,
    };
    const { user } = renderApp('/rag');
    await user.click(await screen.findByRole('button', { name: 'Reindexar' }));
    expect(await screen.findByText('Reindexação iniciada')).toBeInTheDocument();
  });

  it('CA8: testar busca mostra trechos com relevância', async () => {
    const { user } = renderApp(`/rag/${HR_COLLECTION_ID}`);
    await user.type(await screen.findByLabelText('Pergunta'), 'reembolso');
    await user.click(screen.getByRole('button', { name: 'Buscar' }));
    const results = await screen.findByRole('list', {
      name: 'Resultados da busca',
    });
    expect(within(results).getAllByRole('listitem')[0]).toHaveTextContent(
      'Política de reembolso',
    );
    expect(within(results).getAllByRole('listitem')[0]).toHaveTextContent(
      'relevância 0,820',
    );
  });
});

describe('validação local de arquivos', () => {
  it('marca tipo, vazio e tamanho e não repete o mesmo arquivo', () => {
    const ok = new File(['oi'], 'a.txt');
    const files = addFiles(
      [],
      [
        ok,
        ok,
        new File(['x'], 'b.exe'),
        new File([], 'c.md'),
        new File(['12345'], 'd.pdf'),
      ],
      4,
    );
    expect(files.map((f) => [f.file.name, f.error])).toEqual([
      ['a.txt', null],
      ['b.exe', 'Tipo não aceito. Use .md, .txt, .pdf, .docx ou .doc.'],
      ['c.md', 'Arquivo vazio.'],
      ['d.pdf', 'Maior que 4 B.'],
    ]);
    expect(formatBytes(25 * 1024 * 1024)).toBe('25 MB');
  });
});
