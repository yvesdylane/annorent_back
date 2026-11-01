import { PaginatedResult } from './dto/pagination.dto.js';

export function paginate<T>(items: T[], totalItems: number, page: number, limit: number): PaginatedResult<T> {
  const totalPages = Math.max(1, Math.ceil(totalItems / limit));
  return {
    items,
    currentPage: page,
    totalPages,
    totalItems,
  };
}

export function getPaginationParams(page?: number, limit?: number) {
  const p = page && page > 0 ? page : 1;
  const l = limit && limit > 0 && limit <= 100 ? limit : 10;
  const offset = (p - 1) * l;
  return { page: p, limit: l, offset };
}
