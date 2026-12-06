import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { InlineMarkdown, Markdown } from './markdown';

const sample = [
  '# Relatório',
  '',
  'Texto com **negrito**, _itálico_, ~~riscado~~ e `código`.',
  '',
  '- primeiro',
  '- segundo',
  '',
  '| Coluna | Valor |',
  '| --- | --- |',
  '| a | 1 |',
  '',
  '```sql',
  'select 1;',
  '```',
  '',
  '[Docs](https://example.com)',
].join('\n');

describe('Markdown', () => {
  it('renderiza GFM: títulos, ênfase, listas, tabela, código e links', () => {
    const { container } = render(<Markdown>{sample}</Markdown>);
    expect(
      screen.getByRole('heading', { name: 'Relatório' }),
    ).toBeInTheDocument();
    expect(screen.getByText('negrito').tagName).toBe('STRONG');
    expect(screen.getByText('itálico').tagName).toBe('EM');
    expect(screen.getByText('riscado').tagName).toBe('DEL');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(container.querySelector('pre')).toHaveTextContent('select 1;');
    const link = screen.getByRole('link', { name: 'Docs' });
    expect(link).toHaveAttribute('href', 'https://example.com');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer noopener');
  });

  it('não interpreta HTML cru', () => {
    const { container } = render(
      <Markdown>{'<script>alert(1)</script><b>oi</b>'}</Markdown>,
    );
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
  });
});

describe('InlineMarkdown', () => {
  it('formata numa linha, sem blocos nem links', () => {
    const { container } = render(<InlineMarkdown>{sample}</InlineMarkdown>);
    expect(container.querySelector('h1, h2, ul, ol, li, table, pre, p')).toBe(
      null,
    );
    expect(container.querySelector('a')).toBeNull();
    expect(screen.getByText('Relatório').tagName).toBe('STRONG');
    expect(screen.getByText('negrito').tagName).toBe('STRONG');
    expect(container.textContent).toContain('· primeiro');
    expect(container.textContent).toContain('Docs');
  });
});
