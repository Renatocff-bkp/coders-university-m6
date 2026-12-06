import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import { RouteError } from './route-error';

function Broken(): never {
  throw new Error('falha de render');
}

describe('errorElement da rota raiz', () => {
  it('mostra a mensagem e "Voltar para agentes" num erro de render (CA26)', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const router = createMemoryRouter(
      [{ path: '/', element: <Broken />, errorElement: <RouteError /> }],
      { initialEntries: ['/'] },
    );
    render(<RouterProvider router={router} />);
    expect(
      screen.getByRole('heading', {
        name: 'Algo deu errado ao exibir esta página',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Voltar para agentes' }),
    ).toHaveAttribute('href', '/agents');
    expect(
      screen.getByRole('button', { name: 'Recarregar' }),
    ).toBeInTheDocument();
  });
});
