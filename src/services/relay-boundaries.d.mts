export class BodyLimitError extends Error {}
export function readBoundedBody(stream: ReadableStream<Uint8Array> | null, maxBytes: number, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>>;
export const phonePairCookieName: "advibe_phone_pair";
export function sessionCookies(raw: string | null, allowPhonePair?: boolean): string;
export function isSessionSetCookie(raw: string): boolean;
