/** Set PUBLIC_REPO_URL at build time to point the "Suggest a stat" link at the real repository. */
export const REPO_URL: string = (import.meta.env.PUBLIC_REPO_URL as string | undefined) ?? 'https://github.com/getsuga-tenshou/max-glaze';
export const SUGGEST_URL = REPO_URL.replace(/\/$/, '') + '/issues/new?title=Suggest%20a%20stat&labels=stat-suggestion';
export const SITE_NAME = 'max/glaze';
