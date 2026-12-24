export function guardMenuAnchor(
  root: HTMLElement,
  anchor: HTMLElement,
  lockWheel: boolean,
  onDetach: () => void,
): () => void {
  const scroll = root.querySelector<HTMLElement>('.og-scroll') ?? root;
  const columnId = anchor.getAttribute('data-og-col-id');
  let currentAnchor = anchor;
  let connected = anchor.isConnected;
  let lastScrollLeft = scroll.scrollLeft;
  const block = (event: WheelEvent): void => event.preventDefault();
  if (lockWheel) scroll.addEventListener('wheel', block, { passive: false });
  const observer = new MutationObserver(() => {
    const scrolled = scroll.scrollLeft !== lastScrollLeft;
    lastScrollLeft = scroll.scrollLeft;
    if (!currentAnchor.isConnected && columnId) {
      currentAnchor = [...root.querySelectorAll<HTMLElement>('[data-og-col-id]')]
        .find(header => header.getAttribute('data-og-col-id') === columnId) ?? currentAnchor;
    }
    const nowConnected = currentAnchor.isConnected;
    if (scrolled && connected && !nowConnected) {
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
