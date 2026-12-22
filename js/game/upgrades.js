'use strict';

// =============================================================================
// THE GAME — an idle engine. Everything visible is drawn flat, blueprint-style, on a 2D canvas that
// fills the window as one textured plane; the shop and money are HTML.
//   Power = torque × RPM. Dollars flow from power. Heat flows from power too, and the cooling loop
//   (radiator, fan, pump) carries it away; past 105 °C the ECU pulls RPM until it cools.
// =============================================================================

const REBUILD_AT = 1e6;              // run earnings needed to rebuild
const DERATE_AT = 105;               // °C where the ECU starts pulling power
const FIRING_ORDERS = [[0], [0, 1], [0, 2, 1], [0, 2, 3, 1], [0, 1, 3, 4, 2], [0, 4, 2, 5, 1, 3], [0, 2, 4, 6, 1, 3, 5], [0, 5, 1, 4, 7, 2, 6, 3]];

// The parts. Every one is a physical piece that shows up in the drawing.
const UPGRADES = [
  { id: 'cyl', name: 'Cylinder', desc: 'Bolt on another piston: longer crank, -6% redline', base: 150, growth: 10, max: 8,
    now: s => `${L.cyl} of 8 cylinders` + (L.cyl > 1 ? `, redline -${Math.round((1 - s.crankLoss) * 100)}%` : '') },
  { id: 'bore', name: 'Wider bore', desc: '+25% torque per piston', base: 10, growth: 1.18, perPiston: true,
    now: s => `${fmt(s.tqCyl)} Nm per piston` },
  { id: 'inj', name: 'Fuel injectors', desc: '+30% torque', base: 60, growth: 1.2, perPiston: true,
    unlock: () => L.bore >= 2, needs: 'Wider bore Lv 2' },
  { id: 'cam', name: 'Sport camshaft', desc: '+10% idle RPM', base: 25, growth: 1.2,
    now: s => s.idleRaw > s.redline ? 'held back by the redline' : `idles at ${Math.round(s.idle)} rpm` },
  { id: 'crank', name: 'Forged crank', desc: '+400 RPM redline, heavier flywheel', base: 100, growth: 1.25,
    now: s => `redline ${s.redline} rpm` + (L.cyl > 1 ? ` (${s.redlineRaw} before the long crank)` : '') },
  { id: 'rad', name: 'Radiator core', desc: '+35% heat exchange', base: 15, growth: 1.17, cool: true,
    now: s => `sheds ${fmt(s.K)} kW per °C` },
  { id: 'fan', name: 'Cooling fan', desc: '+30% airflow', base: 120, growth: 1.2, cool: true,
    unlock: () => L.rad >= 2, needs: 'Radiator core Lv 2' },
  { id: 'pump', name: 'Water pump', desc: '+30% coolant flow', base: 400, growth: 1.22, cool: true,
    unlock: () => L.rad >= 4, needs: 'Radiator core Lv 4' },
  { id: 'turbo', name: 'Turbocharger', desc: '+60% torque, +25% heat', base: 3000, growth: 1.6,
    unlock: () => L.cyl >= 2, needs: '2 cylinders' },
  { id: 'throttle', name: 'Throttle pedal', desc: 'Hold REV, Space or the mouse to rev', base: 250, growth: 1, max: 1,
    unlock: () => L.cam >= 1, needs: 'Sport camshaft Lv 1' },
  { id: 'spark', key: 'F', tuning: true, name: 'Spark advance', desc: '+6% torque, -4% heat', base: 40, growth: 2.2, max: 5,
    now: s => `fires ${5 * L.spark}° before TDC` },
  { id: 'overlap', key: 'G', tuning: true, name: 'Valve overlap', desc: '+6% torque', base: 150, growth: 2.4, max: 4,
    unlock: () => L.cam >= 3, needs: 'Sport camshaft Lv 3', now: s => `${20 * L.overlap}° both valves open` },
  { id: 'pin', key: 'H', tuning: true, name: 'Offset wrist pin', desc: '+5% torque, -8% heat: less friction', base: 800, growth: 1, max: 1,
    unlock: () => L.bore >= 5, needs: 'Wider bore Lv 5' },
  // more cooling. Appended so the parts above keep their hotkeys; shown in the cooling block without a key
  // until the shop is regrouped (issue #3).
  { id: 'oil', noKey: true, name: 'Oil cooler', desc: '+30% heat exchange', base: 250, growth: 1.2, cool: true,
    unlock: () => L.rad >= 3, needs: 'Radiator core Lv 3' },
  { id: 'ic', noKey: true, name: 'Intercooler', desc: '-20% turbo heat', base: 20000, growth: 5, max: 3, cool: true,
    unlock: () => L.turbo >= 1, needs: 'Turbocharger Lv 1', now: s => `turbo heat +${Math.round(s.turboHeat * 100)}%` },
  { id: 'ecu', noKey: true, name: 'Smarter ECU map', desc: 'Gentler power cut when hot', base: 600, growth: 4, max: 3, cool: true,
    unlock: () => L.spark >= 3, needs: 'Spark advance Lv 3', now: s => `cuts to ${Math.round(s.cutFloor * 100)}% by ${Math.round(DERATE_AT + s.cutSpan * (1 - s.cutFloor))} °C` },
];
const freshLevels = () => Object.fromEntries(UPGRADES.map(u => [u.id, u.id === 'cyl' ? 1 : 0]));
const isMaxed = u => u.max !== undefined && L[u.id] >= u.max;
const isUnlocked = u => !u.unlock || u.unlock();
// each extra cylinder needs its own copy of a per-piston part, so those get pricier (bought levels are kept)
const pistonCost = () => 1 + 0.4 * (L.cyl - 1);
const costOf = u => u.base * Math.pow(u.growth, u.id === 'cyl' ? L.cyl - 1 : L[u.id]) * (u.perPiston ? pistonCost() : 1);
