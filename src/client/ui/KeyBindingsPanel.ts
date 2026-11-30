import type { Controls } from '../systems/Controls';
import {
  actionForKey,
  DEFAULT_KEYS,
  isBindableKey,
  keyCode,
  keyLabel,
  saveKeyBindings,
  type KeyAction,
  type KeyBindings,
} from '../systems/keyBindings';
import { createDesktopMatchDialog } from './desktopMatchMenu';

const LABELS: Record<KeyAction, string> = {
  forward: 'Move forward',
  left: 'Move left',
  right: 'Move right',
  backward: 'Move backward',
  sprint: 'Sprint',
  chip: 'Chip shot',
  shotLeft: 'Curl shot left',
  shotRight: 'Curl shot right',
  power: 'Power shot / switch',
  pass: 'Pass / tackle',
  lob: 'Air pass',
  passLeft: 'Curl pass left',
  passRight: 'Curl pass right',
  pause: 'Pause',
  info: 'Match info',
  mute: 'Mute',
};
const GROUPS: Record<string, KeyAction[]> = {
  Movement: ['forward', 'left', 'right', 'backward', 'sprint'],
  Shooting: ['chip', 'shotLeft', 'shotRight', 'power'],
  Passing: ['pass', 'lob', 'passLeft', 'passRight'],
  Match: ['pause', 'info', 'mute'],
};
const PROMPT = 'Select an action, then press a key';

export class KeyBindingsPanel {
  readonly root = createDesktopMatchDialog(
    'Key bindings',
    'desktop-key-bindings'
  );
  private readonly status: HTMLParagraphElement;
  private readonly back: HTMLButtonElement;
  private readonly buttons = new Map<KeyAction, HTMLButtonElement>();
  private selected: KeyAction | null = null;

  constructor(
    host: HTMLElement,
    private readonly controls: Controls,
    onBack: () => void
  ) {
    this.root.innerHTML = `
      <div class="desktop-bindings-card">
        <header>
          <h1>Key bindings</h1>
          <p class="desktop-binding-status" role="status"></p>
        </header>
        <div class="desktop-binding-groups"></div>
        <p class="desktop-binding-tactics">
          <span>Tactics · fixed top row</span>
          <span><kbd>8</kbd> Defend</span>
          <span><kbd>9</kbd> Normal</span>
          <span><kbd>0</kbd> Attack</span>
        </p>
        <footer>
          <button type="button" class="desktop-binding-reset">Reset defaults</button>
          <button type="button" class="primary desktop-binding-back"></button>
        </footer>
      </div>`;
    this.status = this.root.querySelector<HTMLParagraphElement>(
      '.desktop-binding-status'
    )!;
    this.back = this.root.querySelector<HTMLButtonElement>(
      '.desktop-binding-back'
    )!;
    this.back.onclick = onBack;
    this.root.querySelector<HTMLButtonElement>(
      '.desktop-binding-reset'
    )!.onclick = () => this.apply(DEFAULT_KEYS, 'Defaults restored');

    const groups = this.root.querySelector('.desktop-binding-groups')!;
    for (const [name, actions] of Object.entries(GROUPS)) {
      const group = document.createElement('section');
      const heading = document.createElement('h2');
      heading.textContent = name;
      const list = document.createElement('dl');
      for (const action of actions) {
        const row = document.createElement('div');
        const label = document.createElement('dt');
        label.textContent = LABELS[action];
        const value = document.createElement('dd');
        const button = document.createElement('button');
        button.type = 'button';
        button.onclick = () => {
          this.selected = this.selected === action ? null : action;
          this.refresh(
            this.selected ? `Press a key for ${LABELS[action]}` : PROMPT
          );
        };
        this.buttons.set(action, button);
        value.append(button);
        row.append(label, value);
        list.append(row);
      }
      group.append(heading, list);
      groups.append(group);
    }
    host.append(this.root);
  }

  get visible() {
    return !this.root.hidden;
  }

  show(from: 'pause' | 'details' | null) {
    this.root.hidden = from === null;
    this.selected = null;
    if (!from) return;
    this.back.textContent =
      from === 'pause' ? 'Back to pause' : 'Back to match details';
    this.refresh();
    this.buttons.get('forward')?.focus({ preventScroll: true });
  }

  capture(event: KeyboardEvent) {
    const action = this.selected;
    if (!this.visible || !action) return false;
    if (event.repeat) return true;
    const key = keyCode(event.code);
    if (['Digit8', 'Digit9', 'Digit0'].includes(key)) {
      this.status.textContent = 'Top-row 8, 9 and 0 are reserved for tactics';
      return true;
    }
    if (!isBindableKey(key)) {
      this.status.textContent = 'Choose a letter, number, arrow or game key';
      return true;
    }
    const conflict = actionForKey(this.controls.keyBindings, key);
    if (conflict && conflict !== action) {
      this.status.textContent = `${keyLabel(key)} is used for ${LABELS[conflict]}`;
      return true;
    }
    this.apply(
      { ...this.controls.keyBindings, [action]: key },
      'Saved on this browser'
    );
    return true;
  }

  private apply(bindings: Readonly<KeyBindings>, message: string) {
    this.selected = null;
    this.controls.setKeyBindings(bindings);
    const saved = saveKeyBindings(bindings);
    this.refresh(
      saved ? message : 'Applied for this match. Browser could not save.'
    );
  }

  private refresh(message = PROMPT) {
    this.status.textContent = message;
    this.status.toggleAttribute('data-capturing', this.selected !== null);
    for (const [action, button] of this.buttons) {
      const selected = this.selected === action;
      const label = selected
        ? 'Press key'
        : keyLabel(this.controls.keyBindings[action]);
      button.textContent = label;
      button.setAttribute('aria-label', `${LABELS[action]} · ${label}`);
      button.setAttribute('aria-pressed', String(selected));
    }
  }
}
