
export const ok = (body: unknown) => ({ statusCode: 200, body: JSON.stringify(body) });
export const created = (body: unknown) => ({ statusCode: 201, body: JSON.stringify(body) });
export const badRequest = (msg: string) => ({ statusCode: 400, body: JSON.stringify({ error: msg }) });
export const unauthorized = () => ({ statusCode: 401, body: JSON.stringify({ error: 'Unauthorized' }) });
export const forbidden = () => ({ statusCode: 403, body: JSON.stringify({ error: 'Forbidden' }) });
export const notFound = () => ({ statusCode: 404, body: JSON.stringify({ error: 'Not Found' }) });
export const serverError = (e: any) => ({ statusCode: 500, body: JSON.stringify({ error: e?.message || 'Server Error' }) });
