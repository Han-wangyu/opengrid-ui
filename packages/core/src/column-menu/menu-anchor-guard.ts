export function guardMenuAnchor(
  root: HTMLElement,
  anchor: HTMLElement,
  lockWheel: boolean,
  onDetach: () => void,
  getColumnIndex: () => number,
): () => void {
  const scroll = root.querySelector<HTMLElement>('.og-scroll') ?? root;
  const columnId = anchor.getAttribute('data-og-col-id');
  let currentAnchor = anchor;
  let connected = anchor.isConnected;
  let lastScrollLeft = anchor.getAttribute('data-og-pinned') === null ? scroll.scrollLeft : 0;
  let lastColumnIndex = getColumnIndex();
  const block = (event: WheelEvent): void => event.preventDefault();
  if (lockWheel) scroll.addEventListener('wheel', block, { passive: false });
  const observer = new MutationObserver(() => {
    const columnIndex = getColumnIndex();
    const moved = columnIndex !== lastColumnIndex;
    lastColumnIndex = columnIndex;
    const scrolled = scroll.scrollLeft !== lastScrollLeft;
    if (currentAnchor.getAttribute('data-og-pinned') === null) lastScrollLeft = scroll.scrollLeft;
    if (!currentAnchor.isConnected && columnId !== null) {
      currentAnchor = [...root.querySelectorAll<HTMLElement>('[data-og-col-id]')]
        .find(header => header.getAttribute('data-og-col-id') === columnId) ?? currentAnchor;
    }
    const nowConnected = currentAnchor.isConnected;
    if (scrolled && !moved && connected && !nowConnected) {
      observer.disconnect();
      onDetach();
      return;
    }
    connected = nowConnected;
  });
  observer.observe(root, { childList: true, subtree: true });
  return () => {
    scroll.removeEventListener('wheel', block);
    observer.disconnect();
  };
}
