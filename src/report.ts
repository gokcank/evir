import { TYPE_LABELS, type InputType, type OutputFormat } from './convert/types';
import { isPaper, type Framing, type Preset } from './crop';
import { formatPercent } from './format';
import { INSTAGRAM_WIDTH } from './goals';
import type { Lang, MessageKey } from './i18n';
import { cameraName, formatDate, formatPlace } from './metadata/describe';
import type { Metadata } from './metadata/exif';
import { PAPER_LABELS, paperCrop, printDpi, printSharpness, type Paper } from './print';

export type Space = 'white' | 'black';

export interface Result {
  blob: Blob;
  format: OutputFormat;
  size: [width: number, height: number];
  /** False when the picture data was copied as it was. */
  recompressed: boolean;
  /** Clear parts were filled with white. */
  flattened: boolean;
  /** Metadata was meant to stay, so anything missing could not be carried over. */
  keptAll: boolean;
  /** The part that the Instagram feed will cut off. */
  cropped?: 'ends' | 'sides' | null;
  /** Where the photo is when space was added around it. */
  framed?: { x: number; y: number; width: number; height: number; space: Space };
  /** What it will be printed on. */
  paper?: Paper | null;
  /** Some of the camera's own block was left out, because it may show what was cut off. */
  trimmed?: boolean;
  /** Read back from the new file, so the report never relies on what was meant to happen. */
  metadata: Metadata | null;
}

export interface Source {
  type: InputType;
  animated: boolean;
  size: [width: number, height: number];
  metadata: Metadata | null;
}

export interface Change {
  icon: string;
  key: MessageKey;
  values?: Record<string, string>;
  detail?: MessageKey | { text: string };
  warn?: boolean;
}

export const formatPixels = (size: [number, number]) => size.join('\u00a0×\u00a0');

/** Types that can carry details but cannot be read here, so there is nothing certain to say. */
const HAS_READER: readonly InputType[] = ['jpeg', 'png', 'webp', 'heic', 'avif'];

function metadataChanges({ type, metadata: before }: Source, { metadata: after, keptAll, recompressed, trimmed }: Result, lang: Lang): Change[] {
  if (!HAS_READER.includes(type)) return [];
  if (!before || !after) return [{ icon: 'info', key: before ? 'repUnchecked' : 'repUnreadable', warn: !!before }];
  const changes: Change[] = [];
  if (before.location) {
    const text = formatPlace(before.location, lang);
    changes.push({
      icon: after.location ? 'triangle-alert' : 'map-pin-off',
      key: after.location ? 'repLocationKept' : keptAll ? 'repLocationLost' : 'repLocationGone',
      detail: text ? { text } : undefined, warn: !!after.location,
    });
  }
  if (!before.location && before.locationHidden && !after.location) changes.push({ icon: 'map-pin-off', key: 'repLocationHidden', detail: 'repLocationHiddenDetail' });
  if (before.date) {
    changes.push({ icon: 'calendar', key: after.date ? 'repDateKept' : keptAll ? 'repDateLost' : 'repDateGone', detail: { text: formatDate(before.date, lang) } });
  }
  const camera = cameraName(before);
  if (camera) changes.push({ icon: 'camera', key: cameraName(after) ? 'repCameraKept' : keptAll ? 'repCameraLost' : 'repCameraGone', detail: { text: camera } });
  if (before.settings) {
    changes.push({
      icon: 'info',
      key: after.settings ? (trimmed ? 'repSettingsPartly' : 'repSettingsKept') : keptAll ? 'repSettingsLost' : 'repSettingsGone',
      detail: trimmed ? 'repSettingsTrimmed' : keptAll && !after.settings ? 'repSettingsLostDetail' : 'repSettingsDetail',
    });
  }
  if (before.other) {
    // Some of it may be missing from a new file even when the rest is there.
    const kept = recompressed ? 'repOtherPartly' : 'repOtherKept';
    changes.push({
      icon: 'info', key: after.other ? kept : keptAll ? 'repOtherLost' : 'repOtherGone',
      detail: 'repOtherDetail',
    });
  }
  if (changes.length === 0) changes.push({ icon: 'info', key: 'repNoMetadata' });
  return changes;
}

const PRINTS = { sharp: 'repPrintSharp', soft: 'repPrintSoft', blurry: 'repPrintBlurry' } as const;

function printChange(size: [number, number], paper: Paper): Change {
  const sharpness = printSharpness(size, paper);
  return {
    icon: 'printer', key: PRINTS[sharpness], detail: 'repPrintDetail', warn: sharpness !== 'sharp',
    values: { paper: PAPER_LABELS[paper], dpi: String(printDpi(size, paper)) },
  };
}

/** Everything that is different in the new file, and the important things that are not. */
export function listChanges(source: Source, result: Result, lang: Lang): Change[] {
  const changes: Change[] = [];
  const { framed, paper } = result;
  if (paper) {
    changes.push(printChange(result.size, paper));
    const cut = paperCrop(result.size, paper);
    if (cut) changes.push({ icon: 'crop', key: cut === 'ends' ? 'notePaperEnds' : 'notePaperSides', detail: 'repPaperDetail', warn: true });
  }
  const photoSize: [number, number] = framed ? [framed.width, framed.height] : result.size;
  const [from, to] = [TYPE_LABELS[source.type], TYPE_LABELS[result.format]];
  if (from !== to) changes.push({ icon: 'image', key: 'repFormat', values: { from, to } });

  if (!result.recompressed) {
    changes.push({ icon: 'image', key: 'repUntouched' });
  } else {
    if (source.type === 'svg') {
      changes.push({ icon: 'scaling', key: 'repDrawing', values: { size: formatPixels(photoSize) } });
    } else if (source.size[0] !== photoSize[0]) {
      changes.push({
        icon: 'scaling', key: 'repResized', warn: true, detail: 'repResizedDetail',
        values: { from: formatPixels(source.size), to: formatPixels(photoSize) },
      });
    } else {
      changes.push({ icon: 'scaling', key: 'repSameSize', values: { size: formatPixels(photoSize) } });
    }
    if (framed) {
      changes.push({
        icon: 'frame', key: framed.space === 'white' ? 'repSpaceWhite' : 'repSpaceBlack', detail: 'repSpaceDetail',
        values: { size: formatPixels(result.size) },
      });
    }
    changes.push(result.format === 'png'
      ? { icon: 'image', key: 'repLossless' }
      : { icon: 'image', key: 'repCompressed', detail: 'repCompressedDetail' });
    if (result.flattened) changes.push({ icon: 'triangle-alert', key: 'repWhite', warn: true });
    if (source.animated) changes.push({ icon: 'triangle-alert', key: 'repFrame', warn: true });
  }
  if (result.cropped) {
    changes.push({ icon: 'crop', key: result.cropped === 'ends' ? 'noteCropEnds' : 'noteCropSides', warn: true });
  }
  const details = metadataChanges(source, result, lang);
  // A place that is still inside matters more than anything else here.
  return result.metadata?.location ? [details[0]!, ...changes, ...details.slice(1)] : [...changes, ...details];
}

/** The places a cropped photo can be meant for, with their shapes. */
const PLACES: Partial<Record<Preset, [name: MessageKey, shape: MessageKey]>> = {
  profile: ['presetProfile', 'presetProfileHint'], post: ['presetPost', 'presetPostHint'], tallPost: ['presetTallPost', 'presetTallPostHint'],
  story: ['presetStory', 'presetStoryHint'], youtube: ['presetYoutube', 'presetYoutubeHint'],
};
export const tooSmallForFeed = (preset: Preset, [width]: [number, number]) =>
  (preset === 'post' || preset === 'tallPost' || preset === 'story') && width < INSTAGRAM_WIDTH;

/** What cropping did to a photo, and what became of its details. */
export function listCropChanges(source: Source, result: Result, { preset, turns }: Pick<Framing, 'preset' | 'turns'>, lang: Lang): Change[] {
  const changes: Change[] = [];
  const cut = 1 - (result.size[0] * result.size[1]) / (source.size[0] * source.size[1]);
  changes.push(cut > 0 ? {
    // Even a narrow edge is not nothing.
    icon: 'crop', key: 'repCropped', detail: 'repResizedDetail',
    values: { part: formatPercent(-Math.max(cut, 0.01), lang), from: formatPixels(source.size), to: formatPixels(result.size) },
  } : { icon: 'crop', key: 'repNothingCut' });
  if (turns) changes.push({ icon: turns === 3 ? 'rotate-ccw' : 'rotate-cw', key: turns === 1 ? 'repTurnedRight' : turns === 3 ? 'repTurnedLeft' : 'repTurnedOver' });
  const place = PLACES[preset];
  if (place) changes.push({ icon: 'check', key: place[0], detail: place[1] });
  if (tooSmallForFeed(preset, result.size)) changes.push({ icon: 'triangle-alert', key: 'cropFeedSmall', warn: true });
  if (isPaper(preset)) changes.push(printChange(result.size, preset));
  const [from, to] = [TYPE_LABELS[source.type], TYPE_LABELS[result.format]];
  if (from !== to) changes.push({ icon: 'image', key: 'repFormat', values: { from, to } });
  if (!result.recompressed) changes.push({ icon: 'image', key: 'repUntouched' });
  else if (result.format === 'png') changes.push({ icon: 'image', key: 'repLossless' });
  else changes.push({ icon: 'image', key: 'repSavedAgain', detail: 'repSavedAgainDetail' });
  if (result.flattened) changes.push({ icon: 'triangle-alert', key: 'repWhite', warn: true });
  if (source.animated) changes.push({ icon: 'triangle-alert', key: 'repFrame', warn: true });
  const details = metadataChanges(source, result, lang);
  return result.metadata?.location ? [details[0]!, ...changes, ...details.slice(1)] : [...changes, ...details];
}
