import { isPaper, type Preset } from './crop';
import type { MessageKey } from './i18n';
import { PAPER_LABELS, printSharpness } from './print';
import { tooSmallForFeed } from './report';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

const PRINT = { sharp: 'repPrintSharp', soft: 'repPrintSoft', blurry: 'repPrintBlurry' } as const;

/** Whether the cut photo is good enough for what it is meant for. */
export function cropAdvice(t: Translate, preset: Preset, size: [number, number]): { text: string; warn: boolean } {
  if (isPaper(preset)) {
    const print = printSharpness(size, preset);
    return { text: `${t(PRINT[print], { paper: PAPER_LABELS[preset] })}.`, warn: print !== 'sharp' };
  }
  if (tooSmallForFeed(preset, size)) return { text: t('cropFeedSmall'), warn: true };
  if (preset === 'post' || preset === 'tallPost' || preset === 'story') return { text: t('cropFeedSharp'), warn: false };
  return { text: preset === 'profile' ? t('cropRound') : '', warn: false };
}
