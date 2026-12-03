/** Operate only the visible X composer and its normal draft list. */
export async function nativeXDraft(action: 'save' | 'reopen', expected = '') {
  if (location.origin !== 'https://x.com') throw new Error('X 页面来源变化');
  const visible = (element: Element) => !!element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden';
  const normalise = (value: string) => value.replace(/\s+/g, ' ').trim();
  const wait = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));
  if (action === 'reopen') {
    const dialogs = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].filter(visible);
    const rows = [...new Set(dialogs.flatMap(dialog => [...dialog.querySelectorAll<HTMLButtonElement>('button')]))]
      .filter(button => visible(button) && normalise(button.textContent || '') === normalise(expected));
    if (!expected.trim() || rows.length > 1) return { ambiguous: true };
    if (!rows.length) return { opened: false };
    rows[0]!.click();
    return { opened: true };
  }
  const close = [...document.querySelectorAll<HTMLButtonElement>('button[data-testid="app-bar-close"]')].filter(visible);
  if (close.length !== 1) throw new Error('X 编辑器关闭按钮缺失或不唯一');
  close[0]!.click();
  let save: HTMLButtonElement | undefined;
  for (let i = 0; i < 40; i++) {
    const dialogs = [...document.querySelectorAll<HTMLElement>('[role="alertdialog"]')].filter(visible);
    const buttons = dialogs.flatMap(dialog => [...dialog.querySelectorAll<HTMLButtonElement>('button')])
      .filter(button => visible(button) && /^(保存|Save)$/.test((button.textContent || '').trim()));
    if (buttons.length > 1) throw new Error('X 草稿保存按钮不唯一');
    if (buttons.length === 1) { save = buttons[0]; break; }
    await wait(250);
  }
  if (!save) throw new Error('X 草稿保存确认框未出现');
  save.click();
  for (let i = 0; i < 40; i++) {
    const notice = [...document.querySelectorAll<HTMLElement>('[role="alert"], [role="status"]')]
      .filter(visible).map(element => element.textContent || '')
      .find(text => /草稿已保存|draft (?:has been )?saved/i.test(text));
    if (notice) return { notice: 'X 已确认保存草稿' };
    await wait(250);
  }
  throw new Error('X 草稿保存回执未确认，请检查草稿列表');
}
