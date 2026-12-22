'use strict';

// Saved data. Storage can fail or hold junk; the game must still run.
const saved = {
  get(key, fallback) { try { const v = JSON.parse(localStorage.getItem(`omarchy-game:${NAME}:${key}`)); return v ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(`omarchy-game:${NAME}:${key}`, JSON.stringify(value)); } catch {} },
  remove(key) { try { localStorage.removeItem(`omarchy-game:${NAME}:${key}`); } catch {} },
};
