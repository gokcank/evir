/** Instagram shows feed photos between these shapes (width divided by height) and cuts the rest off. */
const FEED = { tallest: 3 / 4, widest: 1.91 };
/** A pixel lost to rounding does not make a photo unfit. */
const TOLERANCE = 0.005;

type Size = [width: number, height: number];

/** Which part of the photo the feed would cut off; null when it fits as it is. */
export function feedCrop([width, height]: Size): 'ends' | 'sides' | null {
  const shape = width / height;
  if (shape < FEED.tallest * (1 - TOLERANCE)) return 'ends';
  return shape > FEED.widest * (1 + TOLERANCE) ? 'sides' : null;
}

export interface Placement {
  canvas: Size;
  /** Where the whole photo goes on it. */
  photo: { x: number; y: number; width: number; height: number };
}

/** Puts the whole photo in the middle of the nearest shape that fits; nothing is enlarged. */
export function placeInFeed([width, height]: Size, maxWidth: number): Placement {
  const tall = feedCrop([width, height]) === 'ends';
  const shape = tall ? FEED.tallest : FEED.widest;
  const canvasWidth = Math.max(1, Math.round(Math.min(maxWidth, tall ? height * shape : width)));
  // Rounded towards the inside of the range, so the feed has nothing left to cut.
  const canvasHeight = Math.max(1, (tall ? Math.floor : Math.ceil)(canvasWidth / shape));
  const photoWidth = tall ? Math.max(1, Math.round((canvasHeight * width) / height)) : canvasWidth;
  const photoHeight = tall ? canvasHeight : Math.max(1, Math.round((canvasWidth * height) / width));
  return {
    canvas: [canvasWidth, canvasHeight],
    photo: {
      x: Math.floor((canvasWidth - photoWidth) / 2), y: Math.floor((canvasHeight - photoHeight) / 2),
      width: photoWidth, height: photoHeight,
    },
  };
}
