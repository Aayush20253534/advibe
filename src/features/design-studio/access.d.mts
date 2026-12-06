export const privateStudioHeaders: Readonly<Record<string,string>>;
export function canAccessStudio(cookie: string|null,businessId: string|null,network?: typeof fetch,
 env?: Record<string,string|undefined>): Promise<boolean>;
