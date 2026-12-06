import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { scheduledAgent } from '../../../test/fixtures/agents';
import { db } from '../../../test/msw/handlers';
import { renderApp } from '../../../test/render';

describe('arquivar agente', () => {
  beforeEach(() => db.reset());

  it('pede confirmação e, ao confirmar, mostra o agente arquivado (CA13)', async () => {
    const { user } = renderApp(`/agents/${scheduledAgent.id}`);
    await user.click(await screen.findByRole('button', { name: 'Mais ações' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Arquivar agente' }),
    );

    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(`Arquivar “${scheduledAgent.name}”?`);
    await user.click(screen.getByRole('button', { name: 'Arquivar agente' }));

    expect(await screen.findByText('Agente arquivado')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByRole('link', { name: 'Editar' }),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.getByText('Este agente está arquivado e não pode ser editado'),
    ).toBeInTheDocument();
    expect(db.find(scheduledAgent.id)?.status).toBe('archived');
  });

  it('cancelar fecha o diálogo sem arquivar', async () => {
    const { user } = renderApp(`/agents/${scheduledAgent.id}`);
    await user.click(await screen.findByRole('button', { name: 'Mais ações' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Arquivar agente' }),
    );
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }));
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
    );
    expect(db.find(scheduledAgent.id)?.status).toBe('active');
  });
});
