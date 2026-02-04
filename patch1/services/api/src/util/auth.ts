
export function getClaims(event: any) {
  return event.requestContext?.authorizer?.claims || {};
}
export function getUserId(event: any): string {
  return getClaims(event).sub;
}
export function isGlobalAdmin(event: any): boolean {
  return getClaims(event)['global_admin'] === 'true';
}
