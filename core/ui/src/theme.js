import { $, $$ } from './dom.js';
import { state } from './state.js';
import { configureMermaid } from './platform.js';

export const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

export function applySettings() {
  const dark = state.settings.theme === 'dark' || (state.settings.theme === 'auto' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#hl-dark').disabled = !dark; $('#hl-light').disabled = dark;
  document.documentElement.style.setProperty('--fs', state.settings.fs + 'px');
  $$('meta[name="theme-color"]').forEach(m => { m.content = dark ? '#1B1A18' : '#F7F5EF'; m.removeAttribute('media'); });
  configureMermaid();
}

export const setFontSize = fs => { state.settings.fs = Math.max(14, Math.min(22, fs)); applySettings(); };
