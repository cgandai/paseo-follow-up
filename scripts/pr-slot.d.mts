export const SLOTS: string[];
export const SLOT_WORKFLOWS: Array<{ file: string; holds: (name: string) => boolean }>;
export const SLOT_JOB: string;
export const RECORD: RegExp;
export interface Job { name: string; status: string; steps?: Array<{ name: string }> }
export function digitSlot(runNumber: number): string;
export function slotOf(run: { run_number: number }, jobs: Job[], holds: (name: string) => boolean): string | null;
export function pickSlot(taken: Array<string | null>, runNumber: number): { slot: string; load: Record<string, number> };
export function takenSlots(api: (path: string) => Promise<any>, ownRunId: string | number | undefined): Promise<Array<string | null>>;
/** Reads GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID and GITHUB_RUN_NUMBER; writes slot=<x> to GITHUB_OUTPUT. */
export function pick(): Promise<string>;
/** Reads SLOT and GITHUB_RUN_ID; true once this job's `slot <x>` step shows in the API. */
export function confirm(opts?: { tries?: number; waitMs?: number }): Promise<boolean>;
