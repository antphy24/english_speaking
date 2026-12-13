import { PORTAL_URL } from './loginId';

/**
 * Everyone logs in, and changes their shared HreF password, at the href.institute portal. The portal checks the
 * return address ("next") against its own list of HreF apps and sends the person back there afterwards.
 * Research scorers are the one exception: they keep their own form at /scorer/login.
 */
function portalPage(path, back) {
  const url = new URL(path, PORTAL_URL);
  if (back) url.searchParams.set('next', back);
  return url.toString();
}

export const portalLoginUrl = (back) => portalPage('/login', back);
export const portalPasswordUrl = (back) => portalPage('/change-password', back);

/** Leaves for the portal's login and comes back to `back` (this page by default). */
export function goToPortalLogin(back = window.location.href) {
  window.location.replace(portalLoginUrl(back));
}
