/** What the page and the replay's file worker (files.worker.ts) say to each other. */
import type { VisionInstrument } from '../../shared/vision.ts';

export interface FootprintArgs { ids: string[]; from: number; to: number; tfMs: number; rowStep: number; cuts: number[]; budget?: number; venues: boolean; sums: boolean }

export type FilesIn =
  | { t: 'reset' }
  | { t: 'want'; insts: VisionInstrument[]; from: number; to: number }
  | { t: 'footprint'; q: number; args: FootprintArgs }
  | { t: 'minutes'; q: number; ids: string[]; from: number; to: number };

/** A market's day: being read (`reading`), stopped where the replay is (`paused`), read whole, not published (`missing`) or failed. */
export interface FilesDay { id: string; day: number; state: 'reading' | 'paused' | 'done' | 'missing' | 'failed'; reached: number; bytes: number; total: number }

export type FilesOut =
  | { t: 'days'; generation: number; days: FilesDay[] }
  | { t: 'answer'; q: number; result: unknown }
  | { t: 'error'; q: number; message: string };
