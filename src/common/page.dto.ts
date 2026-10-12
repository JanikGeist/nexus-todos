import { Type } from "class-transformer";
import { IsInt, IsOptional, IsUUID, Max, Min } from "class-validator";

export const DEFAULT_PAGE_SIZE = 100;
export const MAX_PAGE_SIZE = 200;

/** A page of a list, as the Engineering Guidelines define it. */
export interface Page<T> {
  items: T[];
  /** Pass as `cursor` for the next page; null on the last one. */
  nextCursor: string | null;
}

/** `cursor` and `limit` of a list query (TKT-128). */
export class PageQueryDto {
  /** `nextCursor` of the previous page. */
  @IsOptional()
  @IsUUID()
  cursor?: string;

  /** Items per page (default 100, max 200). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  limit?: number;
}

/**
 * Prisma arguments for one page: one row more than asked, to know whether
 * another page follows. The query's orderBy must end in `id` so the order is
 * total and the cursor row is unambiguous.
 */
export function pageArgs(query: PageQueryDto) {
  return {
    take: (query.limit ?? DEFAULT_PAGE_SIZE) + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  };
}

export function toPage<R extends { id: string }, T>(
  rows: R[],
  query: PageQueryDto,
  map: (row: R) => T,
): Page<T> {
  const limit = query.limit ?? DEFAULT_PAGE_SIZE;
  const page = rows.slice(0, limit);
  return {
    items: page.map(map),
    nextCursor: rows.length > limit ? page[page.length - 1]!.id : null,
  };
}
