'use strict';

// Keys. isHeld() is what is down now. wasPressed() is what went down since it was last asked: once per
// frame for the screens, and once per simulation step inside update(), so a press is never lost or doubled.
const ACTIONS = {
  // arrows only: W A S D are part hotkeys (the game has no movement), so a held key never repeats into a buy
  left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'],
  action: ['Space', 'Enter'], revToggle: ['Quote'], pause: ['Escape', 'KeyP'], leave: ['KeyQ'], mute: ['KeyM'], help: ['Slash'],
  rebuild: ['KeyR'], repair: ['Semicolon'], settings: ['KeyO'], bulk: ['Backquote'], workshop: ['BracketLeft'],
  // perk_<n> actions are added for the workshop's number keys in js/game/workshop.js
  // buy_<part> actions are added from each part's hotkey in js/game/shop.js
};
const _held = new Set(), _pressed = new Set(), _stepPressed = new Set();
let _inStep = false;
const isHeld = action => ACTIONS[action].some(code => _held.has(code));
const wasPressed = action => ACTIONS[action].some(code => (_inStep ? _stepPressed : _pressed).has(code));
// While a dialog with a text box is open it takes the keys: its keydown handler gets them and the game none. null hands them back.
let _keyTaker = null;
function takeKeys(handler) { _keyTaker = handler; _held.clear(); _pressed.clear(); _stepPressed.clear(); }
addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;  // leave browser/OS shortcuts (Ctrl+C, Cmd+1…) alone
  if (_keyTaker) return _keyTaker(event);
  if (Object.values(ACTIONS).flat().includes(event.code)) event.preventDefault();
  const moving = ['left', 'right', 'up', 'down'].some(action => ACTIONS[action].includes(event.code));
  if (!event.repeat || (KEY_REPEAT && moving)) { _pressed.add(event.code); _stepPressed.add(event.code); }
  _held.add(event.code);
  _unlockSound();
});
addEventListener('keyup', event => _held.delete(event.code));
addEventListener('blur', () => _held.clear());

// The mouse, for games that want it. pointer.x/y run -1..1 across the window; wasClicked(button) works
// like wasPressed (0 left, 1 middle, 2 right); pick(objects) is the nearest hit under the pointer, or null.
const pointer = new THREE.Vector2(), _clicks = new Set(), _stepClicks = new Set(), _raycaster = new THREE.Raycaster();
const wasClicked = (button = 0) => (_inStep ? _stepClicks : _clicks).has(button);
renderer.domElement.addEventListener('pointermove', event => pointer.set(event.clientX / innerWidth * 2 - 1, -(event.clientY / innerHeight) * 2 + 1));
renderer.domElement.addEventListener('pointerdown', event => { _clicks.add(event.button); _stepClicks.add(event.button); _unlockSound(); });
renderer.domElement.addEventListener('contextmenu', event => event.preventDefault());
document.addEventListener('mousedown', event => { if (event.target.closest('button')) event.preventDefault(); });  // a clicked button must not keep focus for Space
function pick(objects) {
  _raycaster.setFromCamera(pointer, camera);
  return _raycaster.intersectObjects(objects, true)[0] ?? null;
}
function pickPlane(y = 0) {
  _raycaster.setFromCamera(pointer, camera);
  return _raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), new THREE.Vector3());
}
