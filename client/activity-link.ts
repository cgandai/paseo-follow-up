/**
 * The way into Follow-up activity from surfaces that aren't Home (the workspace panel's Activity card, Settings): set
 * once by index.client.tsx, so those surfaces need no navigation prop. `section` lands on one of the page's sections.
 */
let open: ((section?: string) => void) | null = null;
export function setOpenActivity(fn: (section?: string) => void): void { open = fn; }
export function openActivity(section?: string): void { open?.(section); }
export const canOpenActivity = () => !!open;
