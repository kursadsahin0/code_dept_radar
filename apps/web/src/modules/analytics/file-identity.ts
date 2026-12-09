import 'server-only';

import { Prisma } from '@cdr/db';

import type { Db } from '@/server/db-types';

/*
 * Moved and renamed files between two analyses (docs/P10_HISTORICAL_ANALYTICS.md, "File identity").
 *
 * A file is a candidate only when its path exists in exactly one of the two analyses. Two
 * candidates are linked when they carry the same hash and that hash is unique on both sides:
 * - CONTENT: the bytes are identical — the file was moved without any edit;
 * - STRUCTURE: the functions are identical (names, lengths, complexity) — the file was moved and
 *   edited outside its function bodies, as when its import paths were rewritten.
 * Anything else — an ambiguous hash, a file rewritten while it moved, an analysis made before
 * hashes were stored — is not linked. A link is never guessed from a file name.
 */

export type MoveMatch = 'CONTENT' | 'STRUCTURE';
export type FileMove = { from: string; to: string; match: MoveMatch };

/** Moves from `baseId` to `headId`, limited to the given new paths (`to`) or old paths (`from`). */
export async function findFileMoves(client: Db, baseId: string, headId: string, only: { to?: readonly string[]; from?: readonly string[] }): Promise<FileMove[]> {
  const paths = only.to ?? only.from ?? [];
  if (paths.length === 0) return [];
  const side = only.to ? Prisma.sql`m."to"` : Prisma.sql`m."from"`;
  return client.$queryRaw<FileMove[]>(Prisma.sql`
    WITH gone AS (
      SELECT b.file_path, b.content_hash, b.structure_hash FROM analysis_files b
      WHERE b.analysis_id = ${baseId} AND NOT EXISTS (SELECT 1 FROM analysis_files h WHERE h.analysis_id = ${headId} AND h.file_path = b.file_path)
    ), appeared AS (
      SELECT h.file_path, h.content_hash, h.structure_hash FROM analysis_files h
      WHERE h.analysis_id = ${headId} AND NOT EXISTS (SELECT 1 FROM analysis_files b WHERE b.analysis_id = ${baseId} AND b.file_path = h.file_path)
    ), matches AS (
      SELECT g.file_path AS "from", a.file_path AS "to", 'CONTENT' AS match, 1 AS priority
      FROM appeared a JOIN gone g ON g.content_hash = a.content_hash
      WHERE (SELECT COUNT(*) FROM gone x WHERE x.content_hash = a.content_hash) = 1
        AND (SELECT COUNT(*) FROM appeared x WHERE x.content_hash = a.content_hash) = 1
      UNION ALL
      SELECT g.file_path, a.file_path, 'STRUCTURE', 2
      FROM appeared a JOIN gone g ON g.structure_hash = a.structure_hash
      WHERE (SELECT COUNT(*) FROM gone x WHERE x.structure_hash = a.structure_hash) = 1
        AND (SELECT COUNT(*) FROM appeared x WHERE x.structure_hash = a.structure_hash) = 1
    ), best AS (
      SELECT DISTINCT ON ("to") "from", "to", match, priority FROM matches ORDER BY "to", priority
    )
    SELECT m."from", m."to", m.match FROM best m
    -- An old path linked to two new ones (one by content, one by structure) keeps the exact link.
    WHERE NOT EXISTS (SELECT 1 FROM best o WHERE o."from" = m."from" AND o."to" <> m."to" AND o.priority < m.priority)
      AND ${side} = ANY(${[...paths]}::text[])`);
}
