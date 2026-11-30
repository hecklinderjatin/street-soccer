import { context, requestExpandedMode } from '@devvit/web/client';
import { CASUAL_STORAGE_KEY } from '../../shared/casual';
import {
  CUSTOM_LAUNCH_KEY,
  CUSTOM_LAUNCH_MS,
  CUSTOM_STORAGE_KEY,
  CUSTOM_TABS,
  parseCustomState,
  type CustomState,
  type CustomTab,
} from '../../shared/custom';

// The Custom game screen lives on two pages: the match game (casual entry)
// and the Free Kick game (freekick-practice entry). Both read the same saved
// state; Play for a game the other page hosts saves a short-lived launch
// request and opens that page, which then starts the game at once.

export const CUSTOM_ENTRY: Record<CustomTab, 'casual' | 'freekick-practice'> = {
  match: 'casual',
  chaos: 'casual',
  freekick: 'freekick-practice',
};

export function loadCustomState(): CustomState {
  try {
    const saved = localStorage.getItem(CUSTOM_STORAGE_KEY);
    if (saved) return parseCustomState(JSON.parse(saved));
    // The old Custom match screen's settings carry over to the Match tab.
    const old = localStorage.getItem(CASUAL_STORAGE_KEY);
    if (old) return parseCustomState({ match: JSON.parse(old) });
  } catch {
    /* Storage is optional: defaults then. */
  }
  return parseCustomState(null);
}

export function saveCustomState(state: CustomState) {
  try {
    localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* Session-only settings. */
  }
}

// Saves the state and opens the page hosting `state.tab`, asking it to
// start that game straight away.
export function openCustomGame(state: CustomState, event: MouseEvent) {
  saveCustomState(state);
  try {
    localStorage.setItem(
      CUSTOM_LAUNCH_KEY,
      JSON.stringify({ tab: state.tab, at: Date.now() })
    );
  } catch {
    /* Without storage the other page opens on its Custom screen. */
  }
  openCustomEntry(CUSTOM_ENTRY[state.tab], event);
}

export function openCustomEntry(
  entry: 'casual' | 'freekick-practice',
  event: MouseEvent
) {
  if (context?.postId) {
    requestExpandedMode(event, entry);
    return;
  }
  // Local preview: plain pages.
  const link = document.createElement('a');
  link.href = `${entry === 'casual' ? 'casual' : 'freekick-practice'}.html`;
  link.click();
}

// A fresh launch request for a tab this page hosts (consumed once).
export function takeCustomLaunch(
  hosts: readonly CustomTab[]
): CustomTab | null {
  try {
    const raw = localStorage.getItem(CUSTOM_LAUNCH_KEY);
    if (!raw) return null;
    localStorage.removeItem(CUSTOM_LAUNCH_KEY);
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const tab = CUSTOM_TABS.find((t) => t === Reflect.get(value, 'tab'));
    const at: unknown = Reflect.get(value, 'at');
    if (
      !tab ||
      !hosts.includes(tab) ||
      typeof at !== 'number' ||
      Date.now() - at > CUSTOM_LAUNCH_MS
    )
      return null;
    return tab;
  } catch {
    return null;
  }
}
