'use strict';

// ---- the save box: the dialog that exports and imports a save code ------------------------------
// Only the page: savecode.js writes and reads the code, progress.js takes an imported run into the game. While it is
// open the game's keys are off, so a code can be typed or pasted. Text from a code is never put on the page as HTML.

const REFUSALS = {
  junk: "That isn't a Redline save code.",
  damaged: 'That code is damaged or incomplete. Copy all of it again.',
  newer: 'That code was made by a newer version of the game. Update this one first.',
  big: 'That is far too long to be a save code.',
};
const SAVE_FILE = 'redline-save.txt';
let incoming = null;                 // the save read from a code, waiting to be confirmed

const saveSay = text => { $('save-msg').textContent = text; };
// which step shows: 'export', 'import' or 'confirm'
function saveStep(step) {
  $('save-box').dataset.step = step;
  $('save-title').textContent = step === 'export' ? 'EXPORT SAVE' : step === 'import' ? 'IMPORT SAVE' : 'REPLACE YOUR SAVE?';
  saveSay('');
}

function openSaveBox(step) {
  if (FIXED_SEED) return;            // a seeded game has no save of its own
  takeKeys(saveKey);
  $('settings').classList.remove('show');
  $('save-box').showModal();             // modal, so that Tab and Enter can't reach the game behind it
  const text = $('save-text');
  text.readOnly = step === 'export';
  text.value = step === 'export' ? currentCode() : '';
  saveStep(step);
  text.focus();
  if (step === 'export') text.select();
}

function closeSaveBox() {
  incoming = null;
  document.activeElement?.blur();
  $('save-box').close();
  takeKeys(null);
}

function saveKey(event) {
  if (event.code !== 'Escape') return;
  event.preventDefault();              // or the browser closes the box by itself
  if (event.repeat) return;
  if ($('save-box').dataset.step === 'confirm') saveStep('import'); else closeSaveBox();
}

// the run as it is now, not as it was last autosaved; shown in the box as well, so what is copied is what is read
const currentCode = () => encodeSave(run.snapshot(engine.temp));
const refreshCode = () => $('save-text').value = currentCode();

function copyCode() {
  const code = refreshCode();
  // a page opened from a file, or one refused the clipboard, leaves the code selected to copy by hand
  const byHand = () => { $('save-text').focus(); $('save-text').select(); saveSay('No clipboard here: the code is selected, press Ctrl+C.'); };
  if (!navigator.clipboard) return byHand();
  navigator.clipboard.writeText(code).then(() => saveSay('Copied.'), byHand);
}

function downloadCode() {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([refreshCode()], { type: 'text/plain' }));
  link.download = SAVE_FILE;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  saveSay(`Saved as ${SAVE_FILE}.`);
}

async function loadCodeFile(input) {
  const [file] = input.files;
  input.value = '';                  // so that choosing the same file again is noticed
  if (!file) return;
  if (file.size > CODE_LIMIT) return saveSay(REFUSALS.big);
  let text;
  try { text = await file.text(); } catch { return saveSay("Couldn't read that file."); }
  if (!$('save-box').open) return;
  $('save-text').value = text;
  reviewCode();
}

// reads the code in the box and, if it is good, shows both saves side by side
function reviewCode() {
  saveStep('import');
  const { save, refused } = decodeSave($('save-text').value);
  if (refused) return saveSay(REFUSALS[refused]);
  incoming = save;
  document.activeElement?.blur();
  const mine = run.snapshot(), money = v => v === null ? '—' : formatScore(v);
  for (const [id, of] of [['save-mine', mine], ['save-theirs', save]]) {
    const cells = document.querySelectorAll(`#save-compare .${id}`);
    [money(of.earned), of.knowhow < 1e6 ? String(of.knowhow) : fmt(of.knowhow),
      String(Object.values(of.perks).reduce((sum, level) => sum + level, 0)), money(of.best)].forEach((value, i) => { cells[i].textContent = value; });
  }
  saveStep('confirm');
}

function confirmImport() {
  if (!incoming) return;
  const save = incoming;
  closeSaveBox();
  importSave(save);
}

function buildSaveBox() {
  for (const step of ['export', 'import']) {
    const button = $(`${step}-btn`);
    button.onclick = () => openSaveBox(step);
    button.disabled = FIXED_SEED;
    if (FIXED_SEED) button.title = 'Not in a seeded game';
  }
  $('save-copy').onclick = copyCode;
  $('save-download').onclick = downloadCode;
  $('save-pick').onclick = () => $('save-file').click();
  $('save-file').onchange = e => loadCodeFile(e.target);
  $('save-review').onclick = reviewCode;
  $('save-replace').onclick = confirmImport;
  $('save-back').onclick = () => saveStep('import');
  $('save-close').onclick = closeSaveBox;
  $('save-box').onclose = () => { if (!$('save-box').open) takeKeys(null); };   // however it was closed
}
