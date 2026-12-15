// Characters and weapons. Pure data, shared by client and server.
export const WEAPONS = {
  rifle: { name: 'AR-9 Rifle', dmg: 21, head: 1.6, rpm: 600, auto: true, mag: 30, reserve: 120, reload: 1.9, spread: 0.022, zoom: 1.35, range: 120 },
  pistol: { name: 'P-11 Pistol', dmg: 24, head: 1.7, rpm: 320, auto: false, mag: 12, reserve: 60, reload: 1.2, spread: 0.014, zoom: 1.2, range: 80 },
  sniper: { name: 'Longbow Sniper', dmg: 85, head: 2.0, rpm: 45, auto: false, mag: 5, reserve: 25, reload: 2.6, spread: 0.06, zoomSpread: 0.001, zoom: 3.5, range: 200 },
  smg: { name: 'Wasp SMG', dmg: 14, head: 1.5, rpm: 900, auto: true, mag: 35, reserve: 175, reload: 1.6, spread: 0.04, zoom: 1.25, range: 60 },
  knife: { name: 'Knife', dmg: 55, head: 1.0, rpm: 110, auto: true, mag: 1, reserve: 0, reload: 0, spread: 0, zoom: 1, range: 2.4, melee: true },
  shotgun: { name: 'Breaker Shotgun', dmg: 12, head: 1.3, rpm: 75, auto: false, mag: 7, reserve: 35, reload: 2.4, spread: 0.075, pellets: 10, zoom: 1.15, range: 40, falloff: 9 },
  revolver: { name: '.50 Revolver', dmg: 48, head: 1.8, rpm: 130, auto: false, mag: 6, reserve: 36, reload: 2.0, spread: 0.012, zoom: 1.3, range: 100 },
  rocket: { name: 'Thumper Launcher', dmg: 105, head: 1.0, rpm: 55, auto: false, mag: 3, reserve: 15, reload: 2.8, spread: 0.004, zoom: 1.2, range: 120, projectile: 28, splash: 4.2 },
};

export const CHARACTERS = [
  { id: 'vanguard', name: 'Vanguard', role: 'Assault', hp: 100, speed: 1.0, weapons: ['rifle', 'pistol'], grenades: 2, color: '#4f8cff', desc: 'All-rounder. Accurate rifle, two grenades.' },
  { id: 'falcon', name: 'Falcon', role: 'Sniper', hp: 85, speed: 1.0, weapons: ['sniper', 'pistol'], grenades: 1, color: '#3fd07a', desc: 'One-shot headshots from far away. Right-click to scope.' },
  { id: 'titan', name: 'Titan', role: 'Heavy', hp: 150, speed: 0.84, weapons: ['shotgun', 'revolver'], grenades: 1, color: '#ff8a3d', desc: 'Slow and very tough. Deadly up close.' },
  { id: 'ghost', name: 'Ghost', role: 'Scout', hp: 85, speed: 1.22, weapons: ['smg', 'knife'], grenades: 1, doubleJump: true, color: '#b469ff', desc: 'Fastest, can double jump. SMG and knife.' },
  { id: 'boom', name: 'Boomer', role: 'Demolition', hp: 115, speed: 0.95, weapons: ['rocket', 'pistol'], grenades: 3, color: '#ff4d6d', desc: 'Rocket launcher with splash damage. Watch your own feet.' },
];

export const charById = (id) => CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];

export const MODES = {
  ffa: { name: 'Free-for-all', limit: 20, teams: false },
  tdm: { name: 'Team deathmatch', limit: 40, teams: true },
};

export const TEAM_COLORS = ['#3b8bff', '#ff4040'];
export const TEAM_NAMES = ['Blue', 'Red'];
export const MAX_PLAYERS = 8;
