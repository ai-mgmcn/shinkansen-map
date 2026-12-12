// What the page says when its data cannot be loaded at all (the data site is down, or the build has no address for it):
// a message in the visitor's language, instead of an empty page.
import { detectLang, tr, type Lang } from './i18n';
import { escapeHtml } from './alerts';

export const startupErrorHtml = (lang: Lang): string =>
  `<div id="startup-error" role="alert"><p>${escapeHtml(tr('error.data', {}, lang))}</p><button id="startup-reload" type="button">${escapeHtml(tr('error.reload', {}, lang))}</button></div>`;

/** The language the visitor would get: the one they chose, else the browser's. */
export const startupLang = (saved: string | null | undefined, browser: readonly string[] | string | undefined): Lang => detectLang(saved, browser);
