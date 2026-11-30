import type { MatchConfig } from '../../shared/types';
import type { PostType } from '../../shared/postType';
import type { KeyBindings } from '../systems/keyBindings';
import type { MatchTactic } from '../systems/ai';
import { buildMatchDetails } from './MatchDetailsPanel';
import { buildHelpPage } from './HelpPanel';

export function createMatchBriefing(
  host: HTMLElement,
  config: MatchConfig,
  type: PostType,
  actions: {
    start: () => void;
    next: () => void;
    back: () => void;
    play: () => void;
    keys?: () => void;
    tactic: (mode: MatchTactic) => void;
  }
) {
  const root = document.createElement('section');
  root.className = 'match-briefing';
  root.hidden = true;
  root.tabIndex = -1;
  root.addEventListener('keydown', (event) => {
    if (event.code !== 'Tab') return;
    const buttons = [...root.querySelectorAll('button')].filter(
      (button) => button.getClientRects().length
    );
    const index = buttons.findIndex(
      (button) => button === document.activeElement
    );
    const next = event.shiftKey
      ? index <= 0
        ? buttons.at(-1)
        : buttons[index - 1]
      : (buttons[index + 1] ?? buttons[0]);
    event.preventDefault();
    next?.focus();
  });
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.innerHTML = `<header><strong>Street Soccer</strong><span></span></header><footer></footer>`;
  const footer = root.querySelector('footer')!;
  const details = buildMatchDetails(config, type);
  const help = buildHelpPage(
    Boolean(actions.keys),
    config.dailyMode === 'target',
    actions.tactic
  );
  details.hidden = help.page.hidden = true;
  footer.before(details, help.page);
  function button(label: string, act: () => void, primary = false) {
    const el = document.createElement('button');
    el.textContent = label;
    el.onclick = act;
    el.classList.toggle('primary', primary);
    footer.append(el);
    return el;
  }
  const start = button('Start game', actions.start, true);
  const view = button('View controls →', actions.next);
  const keys = actions.keys && button('Key bindings', actions.keys);
  const back = button('← Back', actions.back);
  const play = button('Play match', actions.play, true);
  host.append(root);
  return {
    root,
    details,
    help: help.page,
    show(
      which: 'details' | 'help' | null,
      intro: boolean,
      bindings: Readonly<KeyBindings>,
      tactic: MatchTactic
    ) {
      root.hidden = !which;
      details.hidden = which !== 'details';
      help.page.hidden = which !== 'help';
      if (!which) return;
      const first = which === 'details';
      root.setAttribute('aria-label', first ? 'Match details' : 'How to play');
      root.querySelector('header span')!.textContent =
        'Match info ' + (first ? '1 / 2' : '2 / 2');
      start.hidden = view.hidden = !first;
      if (keys) keys.hidden = !first;
      back.hidden = play.hidden = first;
      start.textContent = intro ? 'Start game' : 'Resume';
      play.textContent = intro ? 'Play match' : 'Resume';
      if (!first) help.refresh(bindings, tactic);
      root.focus({ preventScroll: true });
    },
  };
}
