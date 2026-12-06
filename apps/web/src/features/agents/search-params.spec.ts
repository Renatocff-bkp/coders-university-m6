import { describe, expect, it } from 'vitest';

import {
  buildListSearch,
  pageToOffset,
  parseListSearch,
  totalPages,
} from './search-params';

const parse = (search: string) => parseListSearch(new URLSearchParams(search));

describe('parâmetros da lista', () => {
  it('usa os padrões sem marcar a URL como inválida', () => {
    expect(parse('')).toEqual({ status: 'active', page: 1, invalid: false });
  });

  it('lê filtro e página válidos', () => {
    expect(parse('?status=archived&page=2')).toEqual({
      status: 'archived',
      page: 2,
      invalid: false,
    });
    expect(parse('?status=all')).toEqual({
      status: 'all',
      page: 1,
      invalid: false,
    });
  });

  it('substitui valores inválidos pelos padrões', () => {
    expect(parse('?status=foo&page=abc')).toEqual({
      status: 'active',
      page: 1,
      invalid: true,
    });
    expect(parse('?page=0')).toMatchObject({ page: 1, invalid: true });
    expect(parse('?page=-2')).toMatchObject({ page: 1, invalid: true });
    expect(parse('?page=1.5')).toMatchObject({ page: 1, invalid: true });
  });

  it('trata padrões explícitos como não canônicos', () => {
    expect(parse('?status=active&page=1')).toEqual({
      status: 'active',
      page: 1,
      invalid: true,
    });
  });

  it('monta a URL canônica omitindo os padrões', () => {
    expect(buildListSearch({ status: 'active', page: 1 })).toBe('');
    expect(buildListSearch({ status: 'archived', page: 1 })).toBe(
      '?status=archived',
    );
    expect(buildListSearch({ status: 'active', page: 3 })).toBe('?page=3');
  });

  it('converte página em offset e total em páginas', () => {
    expect(pageToOffset(1)).toBe(0);
    expect(pageToOffset(2)).toBe(20);
    expect(totalPages(0)).toBe(1);
    expect(totalPages(20)).toBe(1);
    expect(totalPages(25)).toBe(2);
  });
});
