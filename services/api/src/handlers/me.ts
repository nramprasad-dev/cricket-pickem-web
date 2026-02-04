
import { ok } from '../util/http.js';
export const handler = async (event: any) => {
  const claims = event.requestContext?.authorizer?.claims || {};
  return ok({
    sub: claims.sub,
    email: claims.email,
    name: claims.name,
    global_admin: claims['global_admin'] === 'true'
  });
};
