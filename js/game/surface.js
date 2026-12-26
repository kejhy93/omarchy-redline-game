'use strict';

// ---- the drawing surface -----------------------------------------------------------------------
const cv = document.createElement('canvas'), ctx = cv.getContext('2d');
let texture, plane, DPR = 1;

function build() {
  plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ toneMapped: false }));
  scene.add(plane);
  buildShop();
  buildWorkshop();
  $('settings-btn').onclick = toggleSettings;
  $('sound-btn').onclick = () => { _muted = !_muted; saved.set('muted', _muted); };
  $('guide-btn').onclick = () => { guidePref = guidePress(guidePref, run.rebuilt); saved.set('guide', guidePref); };
  $('confirm-btn').onclick = () => { confirmPerks = !confirmPerks; saved.set('confirmPerks', confirmPerks); };
  $('volume').value = Math.round(volume * 100);
  $('rumble').value = Math.round(rumble * 100);
  $('volume').oninput = e => { volume = e.target.value / 100; saved.set('volume', volume); };
  $('rumble').oninput = e => { rumble = e.target.value / 100; saved.set('rumble', rumble); };
  buildSaveBox();
  $('wipe').onclick = () => {
    if ($('wipe').dataset.armed) {
      run.wipe(); freshRun(); toast('Scrapped. A single piston again.');
      disarmWipe();
    } else { $('wipe').dataset.armed = 1; $('wipe').textContent = 'Click again: lose ALL progress'; }
  };
  const down = e => { if (e.button === 0) revPointer = true; };
  renderer.domElement.addEventListener('pointerdown', down);
  const rev = $('rev');
  rev.addEventListener('pointerdown', e => {
    _unlockSound();
    if (!run.parts.throttle) return toast(needsPedal());
    revButton = true; rev.setPointerCapture(e.pointerId);
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) rev.addEventListener(ev, () => { revButton = false; });
  addEventListener('pointerup', () => { revPointer = false; revButton = false; });
  addEventListener('blur', () => { revPointer = false; revButton = false; });
  $('rev-toggle').onclick = requestRevToggle;
  addEventListener('pagehide', persist);
}

function disarmWipe() { delete $('wipe').dataset.armed; $('wipe').textContent = 'Scrap everything'; }

function toggleSettings() {
  showWorkshop(false);                                   // they share the same room
  $('settings').classList.toggle('show');
}

const needsPedal = () => `Fit the throttle pedal (key ${UPGRADES.find(u => u.id === 'throttle').key}) to rev`;

function resized() {
  const shopW = Math.round(Math.min(340, Math.max(250, innerWidth * 0.28)));
  document.documentElement.style.setProperty('--shopw', shopW + 'px');
  DPR = Math.min(devicePixelRatio || 1, 1.5);
  cv.width = Math.round(innerWidth * DPR);
  cv.height = Math.round(innerHeight * DPR);
  texture?.dispose();
  texture = new THREE.CanvasTexture(cv);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  plane.material.map = texture;
  plane.material.needsUpdate = true;
  view = null;   // refit at once
}
