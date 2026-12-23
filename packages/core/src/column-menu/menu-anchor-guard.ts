export function guardMenuAnchor(
  root: HTMLElement,
  anchor: HTMLElement,
  lockWheel: boolean,
  onDetach: () => void,
): () => void {
  const scroll = root.querySelector<HTMLElement>('.og-scroll') ?? root;
  const block = (event: WheelEvent): void => event.preventDefault();
  if (lockWheel) scroll.addEventListener('wheel', block, { passive: false });
  const observer = new MutationObserver(() => {
    if (!anchor.isConnected) {
      observer.disconnect();
      onDetach();
    }
  });
  observer.observe(root, { childList: true, subtree: true });
  return () => {
    scroll.removeEventListener('wheel', block);
    observer.disconnect();
  };
}
