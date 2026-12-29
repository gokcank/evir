import { TYPE_LABELS, type FileFormat, type InputType } from './convert/types';
import { isPaper, type Preset } from './crop';
import { cutsPart, editedSize } from './edit';
import { formatAngle, formatPercent } from './format';
import { INSTAGRAM_WIDTH } from './goals';
import type { Lang, MessageKey } from './i18n';
import { lostToAngle, type Look } from './look';
import { cameraName, formatDate, formatPlace } from './metadata/describe';
import type { Metadata, Remove } from './metadata/exif';
import { removesAny } from './metadata/metadata';
import type { Order } from './prepare';
import { PAPER_LABELS, paperCrop, printDpi, printSharpness, type Paper } from './print';

export type Space = 'white' | 'black';

export interface Result {
  blob: Blob;
  format: FileFormat;
  size: [width: number, height: number];
  /** False when the picture data was copied as it was. */
  recompressed: boolean;
  /** Clear parts were filled with white. */
  flattened: boolean;
  /** What was meant to go; anything else that is missing could not be carried over. */
  remove: Remove;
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

function metadataChanges({ metadata: before }: Source, { metadata: after, remove, recompressed, trimmed }: Result, lang: Lang): Change[] {
  if (!before || !after) return [{ icon: 'info', key: before ? 'repUnchecked' : 'repUnreadable', warn: !!before }];
  const changes: Change[] = [];
  if (before.location) {
    const text = formatPlace(before.location, lang);
    changes.push({
      icon: after.location ? 'triangle-alert' : 'map-pin-off',
      key: after.location ? 'repLocationKept' : remove.location ? 'repLocationGone' : 'repLocationLost',
      detail: text ? { text } : undefined, warn: !!after.location,
    });
  }
  if (!before.location && before.locationHidden && !after.location) changes.push({ icon: 'map-pin-off', key: 'repLocationHidden', detail: 'repLocationHiddenDetail' });
  if (before.date) {
    changes.push({ icon: 'calendar', key: after.date ? 'repDateKept' : remove.date ? 'repDateGone' : 'repDateLost', detail: { text: formatDate(before.date, lang) } });
  }
  const camera = cameraName(before);
  if (camera) changes.push({ icon: 'camera', key: cameraName(after) ? 'repCameraKept' : remove.camera ? 'repCameraGone' : 'repCameraLost', detail: { text: camera } });
  if (before.settings) {
    changes.push({
      icon: 'info',
      key: after.settings ? (trimmed ? 'repSettingsPartly' : 'repSettingsKept') : remove.other ? 'repSettingsGone' : 'repSettingsLost',
      detail: trimmed ? 'repSettingsTrimmed' : !remove.other && !after.settings ? 'repSettingsLostDetail' : 'repSettingsDetail',
    });
  }
  if (before.other) {
    // Some of it may be missing from a new file even when the rest is there. It always goes when anything has to.
    const kept = recompressed ? 'repOtherPartly' : 'repOtherKept';
    changes.push({
      icon: 'info', key: after.other ? kept : removesAny(remove) ? 'repOtherGone' : 'repOtherLost',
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

/** The places a cropped photo can be meant for, with their shapes. */
const PLACES: Partial<Record<Preset, [name: MessageKey, shape: MessageKey]>> = {
  profile: ['presetProfile', 'presetProfileHint'], post: ['presetPost', 'presetPostHint'], tallPost: ['presetTallPost', 'presetTallPostHint'],
  story: ['presetStory', 'presetStoryHint'], youtube: ['presetYoutube', 'presetYoutubeHint'],
};

export const tooSmallForFeed = (preset: Preset, [width]: [number, number]) =>
  (preset === 'post' || preset === 'tallPost' || preset === 'story') && width < INSTAGRAM_WIDTH;

/** Text in a photographed document is hard to read below this. */
const SMALL_SIDE = 800;

/** Everything that was done to a photo, in the order it was done, and the important things that stayed. */
export function listWork(source: Source, result: Result, look: Look | null, { edit, limits }: Order, lang: Lang): Change[] {
  const changes: Change[] = [];
  const { framed, paper } = result;
  const part = (share: number) => formatPercent(-Math.max(share, 0.01), lang); // Even a narrow edge is not nothing.
  if (paper) {
    changes.push(printChange(result.size, paper));
    const cut = paperCrop(result.size, paper);
    if (cut) changes.push({ icon: 'crop', key: cut === 'ends' ? 'notePaperEnds' : 'notePaperSides', detail: 'repPaperDetail', warn: true });
  }

  const edited = editedSize(source.size, edit);
  const cropped = cutsPart(source.size, edit);
  const sizes = { from: formatPixels(source.size), to: formatPixels(edited) };
  if (cropped) {
    const lost = 1 - (edited[0] * edited[1]) / (source.size[0] * source.size[1]);
    changes.push({ icon: 'crop', key: 'repCropped', detail: 'repResizedDetail', values: { part: part(lost), ...sizes } });
  }
  if (edit.angle) {
    changes.push({
      icon: 'sliders-horizontal', key: 'repStraightened', detail: cropped ? undefined : 'repCornersCut',
      values: { angle: formatAngle(edit.angle, lang), part: part(look ? lostToAngle(source.size, look) : 0) },
    });
  }
  if (edit.flip) changes.push({ icon: 'flip-horizontal-2', key: 'repMirrored' });
  if (edit.turns) {
    changes.push({
      icon: edit.turns === 3 ? 'rotate-ccw' : 'rotate-cw',
      key: edit.turns === 1 ? 'repTurnedRight' : edit.turns === 3 ? 'repTurnedLeft' : 'repTurnedOver',
    });
  }
  const preset = look?.preset ?? 'free';
  const place = PLACES[preset];
  if (place) changes.push({ icon: 'check', key: place[0], detail: place[1] });
  if (tooSmallForFeed(preset, result.size)) changes.push({ icon: 'triangle-alert', key: 'cropFeedSmall', warn: true });
  if (isPaper(preset) && !paper) changes.push(printChange(result.size, preset));

  const [from, to] = [TYPE_LABELS[source.type], TYPE_LABELS[result.format]];
  if (from !== to) changes.push({ icon: 'image', key: 'repFormat', values: { from, to } });
  if (!result.recompressed) {
    changes.push({ icon: 'image', key: 'repUntouched' });
  } else {
    const size: [number, number] = framed ? [framed.width, framed.height] : result.size;
    const shrunk = size[0] < edited[0];
    if (source.type === 'svg') changes.push({ icon: 'scaling', key: 'repDrawing', values: { size: formatPixels(size) } });
    else if (size[0] !== edited[0]) {
      changes.push({
        icon: 'scaling', key: 'repResized', warn: shrunk, detail: 'repResizedDetail', values: { from: formatPixels(edited), to: formatPixels(size) },
      });
    } else if (!cropped && !edit.angle) changes.push({ icon: 'scaling', key: 'repSameSize', values: { size: formatPixels(size) } });
    if (framed) {
      changes.push({
        icon: 'frame', key: framed.space === 'white' ? 'repSpaceWhite' : 'repSpaceBlack', detail: 'repSpaceDetail', values: { size: formatPixels(result.size) },
      });
    }
    if (result.format === 'png') changes.push({ icon: 'image', key: 'repLossless' });
    else if (limits.maxBytes || shrunk) changes.push({ icon: 'image', key: 'repCompressed', detail: 'repCompressedDetail' });
    else changes.push({ icon: 'image', key: 'repSavedAgain', detail: 'repSavedAgainDetail' });
    if (limits.maxBytes && shrunk && Math.max(...size) < SMALL_SIDE) changes.push({ icon: 'triangle-alert', key: 'noteSmall', warn: true });
    if (result.flattened) changes.push({ icon: 'triangle-alert', key: 'repWhite', warn: true });
    if (source.animated) changes.push({ icon: 'triangle-alert', key: 'repFrame', warn: true });
  }
  if (result.cropped) changes.push({ icon: 'crop', key: result.cropped === 'ends' ? 'noteCropEnds' : 'noteCropSides', warn: true });
  const details = metadataChanges(source, result, lang);
  // A place that is still inside matters more than anything else here.
  return result.metadata?.location ? [details[0]!, ...changes, ...details.slice(1)] : [...changes, ...details];
}
