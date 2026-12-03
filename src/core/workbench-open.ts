const opening = new Map<number, Promise<void>>();
/** Serialize icon clicks per window, without navigating an existing editor. */
export function openWorkbench(windowId: number): Promise<void> {
  const prior = opening.get(windowId); if (prior) return prior;
  const pending = (async () => {
    const url = chrome.runtime.getURL('workbench.html');
    const tabs = await chrome.tabs.query({windowId});
    const existing = tabs.find(tab => tab.id !== undefined && tab.url?.split(/[?#]/)[0] === url);
    if (existing?.id !== undefined) await chrome.tabs.update(existing.id, {active:true});
    else await chrome.tabs.create({windowId, url, active:true});
  })().finally(() => opening.delete(windowId));
  opening.set(windowId, pending); return pending;
}
