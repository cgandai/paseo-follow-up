export interface Item { number: number; title: string; slug: string; body: string }
export interface InvariantFile extends Item { file: string }
export const DIR: string;
export const INDEX: string;
export const FILE_NAME: RegExp;
export function parseItems(markdown: string): Item[];
export function titleOf(body: string): string;
export function slugOf(body: string): string;
export function fileName(item: Item): string;
export function readInvariants(dir?: string): InvariantFile[];
export function problems(items?: InvariantFile[]): string[];
export function renderIndex(items?: InvariantFile[]): string;
export function writeIndex(dir?: string): boolean;
export function writeItems(items: Item[], dir?: string): string[];
export function rescued(mine: string, base: string): Item[];
