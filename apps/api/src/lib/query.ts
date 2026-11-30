import { AppError } from '../middleware/errorHandler.js';

export function parsePagination(query: Record<string, unknown>, defaultPageSize = 20) {
  const rawPage = query.page !== undefined ? Number(query.page) : 1;
  const rawSize = query.pageSize !== undefined ? Number(query.pageSize) : defaultPageSize;

  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const pageSize =
    Number.isFinite(rawSize) && rawSize >= 1 ? Math.min(100, Math.floor(rawSize)) : defaultPageSize;

  return { page, pageSize };
}

export function parseOptionalDate(raw: unknown, fieldName = 'date'): Date | undefined {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return undefined;
  }
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) {
    throw new AppError(400, 'INVALID_DATE', `Invalid ${fieldName} parameter`);
  }
  return d;
}
