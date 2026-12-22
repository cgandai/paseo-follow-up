/** Types for scripts/snappy/gh-delay.mjs, for tests that import it. */
export function delayPrelude(file: string): string;
export function slowGh(file: string, ms: number): Promise<void>;
export function fastGh(file: string): Promise<void>;
export function ghEntered(file: string, cap?: number): Promise<void>;
export function ghLeft(file: string, o?: { quiet?: number; cap?: number }): Promise<void>;
