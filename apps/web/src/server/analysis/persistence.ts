import 'server-only';

import type { FileResult, RepositoryMetrics } from '@cdr/analysis-engine';
import { Prisma } from '@cdr/db';

import { db } from '../db';
import type { Db } from '../db-types';

/* Analysis Persistence: file rows are written in batches while parsing, the summary at the end. */

function toRow(analysisId: string, file: FileResult): Prisma.AnalysisFileCreateManyInput {
  return {
    analysisId,
    filePath: file.path,
    language: file.language,
    parserStatus: file.status,
    skipReason: file.skipReason,
    parser: file.parser,
    fileSize: file.size,
    totalLines: file.totalLines,
    codeLines: file.codeLines,
    commentLines: file.commentLines,
    blankLines: file.blankLines,
    functionCount: file.functionCount,
    classCount: file.classCount,
    importCount: file.importCount,
    exportCount: file.exportCount,
    totalComplexity: file.totalComplexity,
    maxComplexity: file.maxComplexity,
    averageComplexity: file.averageComplexity,
    maxFunctionLength: file.maxFunctionLength,
    maxNestingDepth: file.maxNestingDepth,
    maxParameterCount: file.maxParameterCount,
    totalFunctionLength: file.totalFunctionLength,
    highComplexityFunctions: file.highComplexityFunctions,
    contentHash: file.contentHash,
    structureHash: file.structureHash,
    functions: file.functions ? (file.functions as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
    errorMessage: file.errorMessage,
  };
}

export type Progress = { totalFiles: number; analyzedFiles: number; skippedFiles: number; failedFiles: number };

/** One insert for a batch of file results, plus the analysis' live progress counters. */
export async function writeFileBatch(analysisId: string, files: readonly FileResult[], progress: Progress): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.analysisFile.createMany({ data: files.map((file) => toRow(analysisId, file)), skipDuplicates: true });
    await tx.analysis.updateMany({ where: { id: analysisId }, data: progressFields(progress) });
  });
}

export function progressFields(progress: Progress) {
  return { filesAnalyzed: progress.analyzedFiles, skippedFiles: progress.skippedFiles, failedFiles: progress.failedFiles };
}

export async function clearAnalysisResults(client: Db, analysisId: string): Promise<void> {
  await client.analysisFile.deleteMany({ where: { analysisId } });
  await client.analysisSummary.deleteMany({ where: { analysisId } });
  await client.analysisIssue.deleteMany({ where: { analysisId } });
  await client.analysisRuleRun.deleteMany({ where: { analysisId } });
  await client.debtScore.deleteMany({ where: { analysisId } });
  await client.issueEvent.deleteMany({ where: { analysisId } });
  await client.analysisTrendSnapshot.deleteMany({ where: { analysisId } });
}

export async function writeSummary(client: Db, analysisId: string, metrics: RepositoryMetrics, unrecordedSkips: number): Promise<void> {
  const data = {
    totalLines: metrics.totalLines,
    codeLines: metrics.codeLines,
    commentLines: metrics.commentLines,
    blankLines: metrics.blankLines,
    functionCount: metrics.functionCount,
    classCount: metrics.classCount,
    importCount: metrics.importCount,
    exportCount: metrics.exportCount,
    averageComplexity: metrics.averageComplexity,
    maxComplexity: metrics.maxComplexity,
    maxFunctionLength: metrics.maxFunctionLength,
    maxNestingDepth: metrics.maxNestingDepth,
    maxParameterCount: metrics.maxParameterCount,
    languages: metrics.languages as unknown as Prisma.InputJsonValue,
    skipReasons: metrics.skipReasons as unknown as Prisma.InputJsonValue,
    unrecordedSkips,
  };
  await client.analysisSummary.upsert({ where: { analysisId }, create: { analysisId, ...data }, update: data });
}
