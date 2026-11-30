export function createMatchDialog(title: string, name: string) {
  const root = document.createElement('section');
  root.className = `match-menu ${name}`;
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', title);
  root.addEventListener('keydown', (event) => {
    if (event.code !== 'Tab' || event.defaultPrevented) return;
    const buttons = [...root.querySelectorAll('button')];
    const first = buttons[0];
    const last = buttons.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  });
  return root;
}

export function createMatchPauseMenu(
  host: HTMLElement,
  actions: {
    resume: () => void;
    restart: () => void;
    quit: () => void;
    keys?: () => void;
  }
) {
  const root = createMatchDialog(
    'Paused',
    actions.keys ? 'desktop-pause' : 'touch-pause'
  );
  root.innerHTML = `
    <div class="match-pause-actions">
      <h1>Paused</h1>
      <button type="button" class="primary" data-action="resume">Resume</button>
      <div class="match-pause-secondary">
        <button type="button" data-action="restart">Restart</button>
        <button type="button" data-action="quit">Quit match</button>
      </div>
      ${actions.keys ? '<button type="button" data-action="keys">Key bindings</button>' : ''}
    </div>`;
  for (const [action, callback] of Object.entries(actions)) {
    root.querySelector<HTMLButtonElement>(
      `[data-action="${action}"]`
    )!.onclick = callback;
  }
  host.append(root);
  return {
    root,
    show(visible: boolean, returningFromKeys: boolean) {
      root.hidden = !visible;
      if (visible) {
        const action = returningFromKeys ? 'keys' : 'resume';
        root
          .querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!
          .focus({ preventScroll: true });
      }
    },
  };
}
