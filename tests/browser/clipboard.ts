import type { Locator } from '@playwright/test';

export function paste(grid: Locator, text: string) {
  return grid.evaluate((element, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', value);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    // Firefox empties the DataTransfer supplied in a synthetic ClipboardEvent initializer.
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    element.dispatchEvent(event);
  }, text);
}
