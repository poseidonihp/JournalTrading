import { describe, expect, it } from 'vitest';
import { TradeFiltersSchema } from '@journal/shared-types';

describe('TradeFiltersSchema', () => {
  it('ordena por más reciente y pagina de 50 por defecto', () => {
    const filters = TradeFiltersSchema.parse({});

    expect(filters.sort).toBe('recent');
    expect(filters.page).toBe(1);
    expect(filters.pageSize).toBe(50);
  });

  it('acepta un orden válido desde la query', () => {
    expect(TradeFiltersSchema.parse({ sort: 'best', page: '3' })).toMatchObject({
      sort: 'best',
      page: 3,
    });
  });

  it('rechaza un orden desconocido', () => {
    expect(TradeFiltersSchema.safeParse({ sort: 'biggest' }).success).toBe(false);
  });
});
