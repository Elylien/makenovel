// Text is split at digits and punctuation. Each segment has duplicate
// outline layers, so read its first text node in display order.
export function stageContains(expected) {
  const root = document.querySelector('#textBoxMain');
  if (!root || !root.getClientRects().length) return false;
  const text = Array.from(root.querySelectorAll(':scope > div:last-child span[id] > span'), item => item.firstChild?.textContent || '').join('');
  return text.includes(expected);
}

export function stageText(page, text) {
  return { waitFor: (options = {}) => page.waitForFunction(stageContains, text, options) };
}
