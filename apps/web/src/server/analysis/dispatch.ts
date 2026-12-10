import 'server-only';

/**
 * Starts the analysis worker workflow (.github/workflows/analysis-worker.yml) so queued analyses
 * and reports run without a server that stays on. Configured by two variables:
 *   WORKER_DISPATCH_REPO   owner/name of the repository that holds the workflow
 *   WORKER_DISPATCH_TOKEN  a token that may run workflows in that repository (fine-grained: Actions write)
 * Without both, nothing is started here and a worker must run elsewhere (`npm run worker`).
 *
 * A failed request never fails the user's action: the job stays queued, and the workflow's
 * scheduled run picks it up.
 */
export async function dispatchAnalysisWorker(): Promise<void> {
  const repository = process.env.WORKER_DISPATCH_REPO;
  const token = process.env.WORKER_DISPATCH_TOKEN;
  if (!repository || !token) return;
  try {
    const response = await fetch(`https://api.github.com/repos/${repository}/actions/workflows/analysis-worker.yml/dispatches`, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({ ref: process.env.WORKER_DISPATCH_REF ?? 'master' }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) console.error(`[dispatch] analysis worker not started: GitHub answered ${response.status}`);
  } catch (error) {
    console.error(`[dispatch] analysis worker not started: ${error instanceof Error ? error.message : 'unknown error'}`);
  }
}
