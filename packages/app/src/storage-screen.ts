/**
 * The browser gives no access to its storage: nothing can be played, imported or saved, so this plain screen takes the
 * place of a file picker that could not work. The window of the crash screen, without its report: it is the browser's.
 */
import { button, h, snapPixels, titleTab } from '@opensinnoh/ui';
import { reopen } from './leave-guard.ts';
import { splashDone } from './splash.ts';
import { S } from './strings/index.ts';
import './telemetry/crash.css';

/** `blocked`: another tab is in the way. `details`: the browser's own words. */
export function showStorageProblem({ blocked }: { blocked: boolean }, details: string): void {
  if (document.getElementById('storage-title')) return;
  const text = h('div', 'crash-body', ...(blocked ? [S.storage.blocked] : [S.storage.unavailableText, S.storage.unavailableTry]).map((t) => h('p', 'crash-text', t)));
  text.id = 'storage-text';
  const reload = button(S.page.reload, { icon: 'reset', variant: 'primary', onClick: () => reopen() });
  const facts = h('details', 'crash-details', h('summary', '', S.crash.showDetails), h('pre', 'crash-report', details));
  text.append(h('div', 'crash-actions', reload), facts);
  const box = h('section', 'os os-screen crash other-tab', h('div', 'os-win crash-card os-enter', titleTab(blocked ? S.otherTab.title : S.storage.unavailable, { tone: 'system', id: 'storage-title' }), text));
  box.setAttribute('role', 'alertdialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'storage-title');
  box.setAttribute('aria-describedby', 'storage-text');
  document.body.append(box);
  splashDone();
  reload.focus();
  snapPixels(box);
}
