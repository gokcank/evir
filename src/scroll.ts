/**
 * For after the page was scrolled from here. With its address bar showing, Firefox for Android cannot follow all the way
 * to the end of a page: the screen stays behind, and a bar that sticks to the top is painted partly outside of it.
 * Going back to where the screen is brings the two together again.
 */
export function followScreen(): void {
  const catchUp = () => {
    const screen = window.visualViewport;
    if (screen && screen.scale === 1 && screen.offsetTop < 0) scrollTo(0, screen.pageTop);
  };
  // It takes a moment to fall behind, longer when a large photo is drawn at the same time.
  for (const wait of [40, 150, 400]) setTimeout(catchUp, wait);
}
