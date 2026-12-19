export const HOME_AFTER_LOGIN = '/dashboard';

/**
 * Where to go after login. Only paths inside this site: "//evil.test" or
 * "https://evil.test" would turn the login page into an open redirect.
 */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) {
    return HOME_AFTER_LOGIN;
  }
  return next;
}
