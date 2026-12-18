export type PageWindow = {
  readonly page: number;
  readonly pages: number;
  readonly offset: number;
  readonly limit: number;
};

export const parsePage = (value: unknown): number => {
  const n = Number.parseInt(String(value ?? '1'), 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
};

export const pageWindow = (total: number, perPage: number, requested: number): PageWindow => {
  const pages = Math.max(1, Math.ceil(total / perPage));
  const page = Math.min(Math.max(1, requested), pages);
  return { page, pages, offset: (page - 1) * perPage, limit: perPage };
};
