import type { Page } from "playwright-core";

/** An upload that failed before Post/Save was pressed: nothing went live, so trying again cannot post it twice. */
export class NotPostedError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "NotPostedError";
  }
}

/** A platform asking for a human check. Never retried or worked around: the owner solves it in the browser. */
export class SecurityCheckError extends Error {
  constructor(platform: string) {
    super(`${platform} meminta verifikasi keamanan (captcha). Selesaikan dulu di ${platform} lewat Chrome akun ini, lalu tekan Ulangi.`);
    this.name = "SecurityCheckError";
  }
}

const SECURITY_TEXT = /captcha|security check|verify you(?:'| a)re human|verify to continue|drag the slider|fit the puzzle|not a robot|bukan robot|unusual traffic|verifikasi keamanan|geser (?:untuk|slider)|selesaikan puzzle/i;
const SECURITY_EL = '[id*="captcha" i], [class*="captcha" i], iframe[src*="captcha" i], iframe[src*="recaptcha" i]';

/** The upload error to throw for a run that stopped before Post/Save: a captcha on screen is never retried. */
export async function notPosted(page: Page, e: unknown, platform: string) {
  const text = await page.evaluate(() => document.body.innerText).catch(() => "");
  const el = await page.locator(SECURITY_EL).filter({ visible: true }).count().catch(() => 0);
  return SECURITY_TEXT.test(text) || el > 0 ? new SecurityCheckError(platform) : new NotPostedError(e);
}
