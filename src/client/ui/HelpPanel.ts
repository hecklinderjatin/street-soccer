import { context } from '@devvit/web/client';
import {
  keyLabel,
  type KeyAction,
  type KeyBindings,
} from '../systems/keyBindings';
import type { MatchTactic } from '../systems/ai';

const tabs = ['With the ball', 'Without the ball', 'Goalkeeper'] as const;
type Tab = (typeof tabs)[number];

export function buildHelpPage(
  desktop: boolean,
  target: boolean,
  chooseTactic: (mode: MatchTactic) => void
) {
  const page = document.createElement('section');
  page.className = 'brief-help';
  page.innerHTML = `<h1>How to play</h1><div class="brief-tabs" role="group" aria-label="Control situation"></div>
    <div class="brief-guide"><div class="brief-move"><h2>Move</h2><i aria-hidden="true"></i><p></p></div><div class="brief-rows"></div></div>
    <div class="brief-tactics"><strong>Tactics</strong></div><p class="brief-support"></p>`;
  const rows = page.querySelector('.brief-rows')!;
  const tactics = page.querySelector<HTMLElement>('.brief-tactics')!;
  tactics.hidden = target;
  page.classList.toggle('brief-keyboard', desktop);
  page.querySelector<HTMLElement>('.brief-tabs')!.hidden = target;
  let tab: Tab = 'With the ball';
  let bindings: Readonly<KeyBindings>;
  function draw() {
    const key = (action: KeyAction) => keyLabel(bindings[action]);
    page.querySelector('.brief-move p')!.textContent = desktop
      ? `${(['forward', 'left', 'backward', 'right'] as const).map(key).join(' / ')} to move.\nHold ${key('sprint')} to sprint.`
      : 'Drag on the left half.\nPush to the edge to sprint.';
    const pass = desktop
      ? `${key('pass')} ground · ${key('lob')} air · ${key('passLeft')} / ${key('passRight')} curl`
      : '↑ Air   ↓ Ground   ← → Curl';
    const shot = desktop
      ? `${key('chip')} chip · ${key('power')} power · ${key('shotLeft')} / ${key('shotRight')} curl`
      : '↑ Chip   ↓ Power   ← → Curl';
    const shoot = ['Shoot', 'Hold to charge. Release in green.', shot] as const;
    const entries = target
      ? [shoot]
      : tab === 'With the ball'
        ? [
            [
              'Pass',
              'Tap to pass. Hold to set pace.',
              pass + '\nHold a curl past halfway to lift it.',
            ],
            shoot,
          ]
        : tab === 'Without the ball'
          ? [
              [
                'Tackle',
                'Poke up close or slide from further away.',
                desktop
                  ? `Press ${key('pass')} to tackle.`
                  : 'Cut sharply to dodge a tackle.',
              ],
              [
                'Switch',
                'Change outfielder. Repeat to cycle teammates.',
                desktop ? `Press ${key('power')} to switch.` : 'Tap Switch.',
              ],
            ]
          : [
              [
                'Dive',
                'Aim to dive. Stay centred to save or jump.',
                desktop
                  ? `Press ${key('pass')} with the movement keys to aim.`
                  : 'Tap Dive.',
              ],
              [
                'Throw',
                'Ball in hands: throw to the marked teammate.',
                desktop ? `Press ${key('pass')} to throw.` : 'Tap Throw.',
              ],
              ['Kick', 'Kick from your hands using the shot controls.', shot],
            ];
    rows.replaceChildren();
    for (const [action, summary, gesture] of entries) {
      const row = document.createElement('div');
      row.innerHTML = '<b></b><div><strong></strong><p></p></div>';
      row.dataset.action = action;
      row.querySelector('b')!.textContent = action ?? '';
      row.querySelector('strong')!.textContent = summary ?? '';
      row.querySelector('p')!.textContent = gesture ?? '';
      rows.append(row);
    }
    for (const button of page.querySelectorAll('.brief-tabs button'))
      button.setAttribute('aria-pressed', String(button.textContent === tab));
  }
  for (const name of tabs) {
    const button = document.createElement('button');
    button.textContent = name;
    button.onclick = () => {
      tab = name;
      draw();
    };
    page.querySelector('.brief-tabs')!.append(button);
  }
  function markTactic(mode: MatchTactic) {
    for (const button of tactics.querySelectorAll('button'))
      button.setAttribute('aria-pressed', String(button.value === mode));
  }
  for (const [mode, hint] of [
    ['attack', 'Back line to halfway'],
    ['normal', 'Default positioning'],
    ['defend', 'Drop team back'],
  ] as const) {
    const button = document.createElement('button');
    const key = mode === 'attack' ? '0' : mode === 'normal' ? '9' : '8';
    button.textContent = desktop ? `${mode} · ${key}` : mode;
    button.value = mode;
    button.title = hint;
    button.onclick = () => {
      chooseTactic(mode);
      markTactic(mode);
    };
    tactics.append(button);
  }
  return {
    page,
    refresh(keys: Readonly<KeyBindings>, mode: MatchTactic) {
      bindings = keys;
      draw();
      markTactic(mode);
      page.querySelector('.brief-support')!.textContent =
        (desktop
          ? `${keyLabel(keys.pause)} pause · ${keyLabel(keys.info)} info · ${keyLabel(keys.mute)} sound  |  `
          : '') +
        `Saved scores: subreddit menu → Delete my Street Soccer data.   Report issues to ${context?.subredditName ? 'r/' + context.subredditName : 'subreddit'} mods.`;
    },
  };
}
