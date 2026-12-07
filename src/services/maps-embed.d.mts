export function validateMapsConfig(env: Record<string, string | undefined>): void;
export function mapsEmbedUrl(key: string | undefined, lat: number, lng: number, enabled?: string): string | null;
export function mapsAreaPinEmbedUrl(key: string | undefined, lat: number, lng: number, enabled?: string): string | null;
