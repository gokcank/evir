import type { Look } from './look';
import { prepare, prepareEach, staysAsIs, type Order, type Outcome } from './prepare';
import type { Result, Source } from './report';

/** One photo with everything that is wanted for it. */
export interface Job {
  id: number;
  file: File;
  source: Source;
  look: Look | null;
  order: Order;
}

export interface Ended extends Job { outcome: Outcome }
export type Made = Ended & { outcome: { state: 'made'; result: Result } };

export const isMade = (ended: Ended): ended is Made => ended.outcome.state === 'made';

const sameJob = (a: Job, b: Job) => a.file === b.file && JSON.stringify(a.order) === JSON.stringify(b.order);

/** Makes the new files and keeps them, so that after a change only the photos it touches are made again. */
export function createBatch(make: typeof prepare = prepare) {
  const kept = new Map<number, Ended>();

  const earlier = (job: Job) => {
    const ended = kept.get(job.id);
    return ended && sameJob(ended, job) ? ended : null;
  };
  /** What still has to be done. One that failed is tried again. */
  const left = (jobs: readonly Job[]) => jobs.filter((job) => {
    const ended = earlier(job);
    return !(ended && isMade(ended)) && !staysAsIs(job.source, job.order);
  });

  return {
    left,
    async run(jobs: readonly Job[], signal: AbortSignal, onEnd: () => void): Promise<void> {
      await prepareEach(left(jobs), ({ order }) => order, signal, {
        onStart: () => undefined,
        onEnd(job, outcome) {
          kept.set(job.id, { ...job, outcome });
          onEnd();
        },
      }, make);
    },
    /** What became of each photo. */
    results: (jobs: readonly Job[]): Ended[] => jobs.flatMap((job) => {
      if (staysAsIs(job.source, job.order)) return [{ ...job, outcome: { state: 'same' } as const }];
      const ended = earlier(job);
      return ended ? [ended] : [];
    }),
    clear: () => kept.clear(),
  };
}
