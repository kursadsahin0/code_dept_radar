import { downloadResponse } from '@/server/reports/download';

export const dynamic = 'force-dynamic';

/**
 * Streams the file of a completed report to a signed-in member of its organization. Authorized on
 * every request; there is no public or pre-signed URL.
 */
export async function GET(request: Request, { params }: { params: Promise<{ reportId: string }> }) {
  const { reportId } = await params;
  return downloadResponse(reportId.slice(0, 64));
}
