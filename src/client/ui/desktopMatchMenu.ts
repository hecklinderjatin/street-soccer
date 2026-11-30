export function createMatchDialog(title: string, name: string) {
  const root = document.createElement('section');
  root.className = `match-menu ${name}`;
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', title);
  root.addEventListener('keydown', (event) => {
    if (event.code !== 'Tab' || event.defaultPrevented) return;
    const controls = [
      ...root.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], summary'
      ),
    ].filter((control) => !control.closest('[hidden]'));
    const first = controls[0];
    const last = controls.at(-1);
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
    quit: (event: MouseEvent) => void;
    keys?: () => void;
    newSpot?: () => void;
  },
  options: { className?: string; quitHref?: string } = {}
) {
  const root = createMatchDialog(
    'Paused',
    actions.keys ? 'desktop-pause' : 'touch-pause'
  );
  if (options.className) root.classList.add(options.className);
  root.innerHTML = `
    <div class="match-pause-actions">
      <h1>Paused</h1>
      <button type="button" class="primary" data-action="resume">Resume</button>
      <div class="match-pause-secondary">
        <button type="button" data-action="restart">Restart</button>
        ${options.quitHref ? '<a data-action="quit">Quit match</a>' : '<button type="button" data-action="quit">Quit match</button>'}
      </div>
      ${actions.newSpot ? '<button type="button" class="pause-new-spot" data-action="newSpot">New spot</button>' : ''}
      ${actions.keys ? '<button type="button" data-action="keys">Key bindings</button>' : ''}
    </div>`;
  if (options.quitHref)
    root.querySelector<HTMLAnchorElement>('a[data-action="quit"]')!.href =
      options.quitHref;
  for (const [action, callback] of Object.entries(actions)) {
    root.querySelector<HTMLElement>(`[data-action="${action}"]`)!.onclick =
      callback;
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
