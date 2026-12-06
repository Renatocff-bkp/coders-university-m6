import type { ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { cn } from '@/lib/utils';

// Markdown dos agentes (entradas, saídas, retornos). HTML cru não é
// interpretado: o react-markdown o mostra como texto, sem risco de XSS.

const remarkPlugins = [remarkGfm];

const blockComponents: Components = {
  h1: ({ children }) => (
    <h3 className="mt-5 mb-2 text-xl font-semibold first:mt-0">{children}</h3>
  ),
  h2: ({ children }) => (
    <h4 className="mt-5 mb-2 text-lg font-semibold first:mt-0">{children}</h4>
  ),
  h3: ({ children }) => (
    <h5 className="mt-4 mb-2 font-semibold first:mt-0">{children}</h5>
  ),
  h4: ({ children }) => (
    <h6 className="mt-4 mb-2 font-semibold first:mt-0">{children}</h6>
  ),
  h5: ({ children }) => (
    <p className="mt-4 mb-2 font-semibold first:mt-0">{children}</p>
  ),
  h6: ({ children }) => (
    <p className="mt-4 mb-2 font-semibold first:mt-0">{children}</p>
  ),
  p: ({ children }) => <p className="my-3 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children, className }) => (
    <ul
      className={cn(
        'my-3 list-disc pl-6 first:mt-0 last:mb-0',
        className?.includes('contains-task-list') && 'list-none pl-1',
      )}
    >
      {children}
    </ul>
  ),
  ol: ({ children, start }) => (
    <ol start={start} className="my-3 list-decimal pl-6 first:mt-0 last:mb-0">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="my-1 pl-1">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-3 border-l-2 pl-4 text-muted-foreground">
      {children}
    </blockquote>
  ),
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="text-primary underline underline-offset-4"
    >
      {children}
    </a>
  ),
  pre: ({ children }) => (
    <pre className="my-3 overflow-x-auto rounded-lg border bg-muted/40 p-3 font-mono text-sm leading-normal [&>code]:bg-transparent [&>code]:p-0">
      {children}
    </pre>
  ),
  code: ({ children }) => (
    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">
      {children}
    </code>
  ),
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  ),
  th: ({ children, style }) => (
    <th style={style} className="border px-3 py-1.5 text-left font-semibold">
      {children}
    </th>
  ),
  td: ({ children, style }) => (
    <td style={style} className="border px-3 py-1.5 align-top">
      {children}
    </td>
  ),
  hr: () => <hr className="my-4 border-border" />,
  img: ({ alt }) => <span className="text-muted-foreground">[{alt}]</span>,
};

/** Markdown completo (GFM: tabelas, listas de tarefa, riscado, links). */
export function Markdown({
  children,
  className,
}: {
  children: string;
  className?: string;
}) {
  return (
    <div
      className={cn('min-w-0 break-words [overflow-wrap:anywhere]', className)}
    >
      <ReactMarkdown remarkPlugins={remarkPlugins} components={blockComponents}>
        {children}
      </ReactMarkdown>
    </div>
  );
}

const Spaced = ({ children }: { children?: ReactNode }) => (
  <span>{children} </span>
);

/**
 * Uma linha só (tabelas e listas): negrito, itálico, código e riscado ficam
 * formatados; títulos, listas e parágrafos viram texto corrido. Links viram
 * texto, porque a linha inteira já é um link para a execução.
 */
const inlineComponents: Components = {
  h1: ({ children }) => <strong className="font-semibold">{children} </strong>,
  h2: ({ children }) => <strong className="font-semibold">{children} </strong>,
  h3: ({ children }) => <strong className="font-semibold">{children} </strong>,
  h4: ({ children }) => <strong className="font-semibold">{children} </strong>,
  h5: ({ children }) => <strong className="font-semibold">{children} </strong>,
  h6: ({ children }) => <strong className="font-semibold">{children} </strong>,
  p: Spaced,
  ul: Spaced,
  ol: Spaced,
  li: ({ children }) => <span>· {children} </span>,
  blockquote: Spaced,
  table: Spaced,
  thead: Spaced,
  tbody: Spaced,
  tr: Spaced,
  th: Spaced,
  td: Spaced,
  a: ({ children }) => (
    <span className="underline underline-offset-2">{children}</span>
  ),
  pre: ({ children }) => <span className="font-mono">{children} </span>,
  code: ({ children }) => (
    <code className="rounded bg-muted px-1 font-mono text-[0.9em]">
      {children}
    </code>
  ),
  hr: () => <span> </span>,
  img: ({ alt }) => <span>[{alt}]</span>,
  br: () => <span> </span>,
  input: () => null,
};

/** Markdown compacto numa linha, para prévias truncadas. */
export function InlineMarkdown({
  children,
  className,
}: {
  children: string;
  className?: string;
}) {
  return (
    <span className={className}>
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        components={inlineComponents}
      >
        {children}
      </ReactMarkdown>
    </span>
  );
}
