import type { Limits } from './convert/fit';

export const GOALS = ['whatsapp', 'email', 'form', 'instagram', 'website', 'print'] as const;
export type Goal = (typeof GOALS)[number];

const MB = 1_000_000;

/**
 * WhatsApp publishes no limit for photos. Tests by others put its standard mode at about 1600 pixels and HD at 2560 or
 * more depending on the device, so this keeps enough for HD without sending needless pixels.
 */
const WHATSAPP_SIDE = 2048;

/** As wide as a common full-size desktop screen; larger photos mostly make a page slower. */
const WEBSITE_SIDE = 1920;

/** Instagram makes wider photos this wide itself; doing it here keeps the result in our hands. */
export const INSTAGRAM_WIDTH = 1080;

/**
 * Microsoft names 20 MB per message for Outlook.com and Gmail, text included, and attachments grow by about a third on
 * the way. The recipient's server may allow less, so the total stays well below that.
 */
const EMAIL_TOTAL = 10 * MB;
const EMAIL_EACH = MB;

export const MIN_FORM_KB = 10;
export const MAX_FORM_KB = 50_000;

/** Reads what was typed; null when it is not a usable limit. */
export function parseFormKb(text: string): number | null {
  const value = /^\s*\d+\s*$/.test(text) ? Number(text) : NaN;
  return value >= MIN_FORM_KB && value <= MAX_FORM_KB ? value : null;
}

/** 1 KB counts as 1000 bytes, so the file also fits where a form counts 1024. */
export function goalLimits(goal: Goal, photos: number, formKb: number): Limits {
  if (goal === 'whatsapp') return { maxSide: WHATSAPP_SIDE };
  if (goal === 'print') return {}; // Every pixel helps on paper.
  if (goal === 'website') return { maxSide: WEBSITE_SIDE };
  if (goal === 'instagram') return { maxWidth: INSTAGRAM_WIDTH };
  if (goal === 'form') return { maxBytes: formKb * 1000 };
  return { maxBytes: Math.floor(Math.min(EMAIL_EACH, EMAIL_TOTAL / Math.max(1, photos))) };
}
