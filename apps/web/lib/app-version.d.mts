export const BASE_VERSION: string;
export function prNumber(subject: string): number | null;
export function resolveVersion(options?: { env?: Record<string, string | undefined>; subjects?: () => string[] }): string;
