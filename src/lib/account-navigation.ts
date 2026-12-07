const accountOrigin = 'https://account.local';

export function getReturnPath(value: string | null): string | null {
  if (!value?.startsWith('/')) return null;

  try {
    const url = new URL(value, accountOrigin);
    if (url.origin === accountOrigin && !url.pathname.startsWith('//')) {
      return url.pathname + url.search + url.hash;
    }
  } catch {
    return null;
  }

  return null;
}

export function accountPageHref(
  page: '/login' | '/register',
  returnPath: string | null
): string {
  return returnPath
    ? page + '?' + new URLSearchParams({ redirect: returnPath }).toString()
    : page;
}
