'use strict';

function fmt(n) {
  if (!isFinite(n)) return '∞';
  if (n < 100) return n.toFixed(2);
  if (n < 1000) return n.toFixed(0);
  const units = ['K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
  let i = -1;
  while (n >= 1000 && i < units.length - 1) { n /= 1000; i++; }
  if (n >= 999.5 && i < units.length - 1) { n /= 1000; i++; }   // 999.99K would print as 1000K
  if (n >= 1000) return n.toExponential(2);
  return (n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : n.toFixed(0)) + units[i];
}

// a short countdown: 45s, 2m 10s, 3h 05m, or 4d 2h
function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0 || sec >= 8640000) return '∞';
  sec = Math.ceil(sec);
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ${String(sec % 60).padStart(2, '0')}s`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ${String(Math.floor(sec / 60) % 60).padStart(2, '0')}m`;
  return `${Math.floor(sec / 86400)}d ${Math.floor(sec / 3600) % 24}h`;
}
