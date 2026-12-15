// Maps are lists of solid axis-aligned boxes. Units are metres, y is up. Pure data.
// box: [x (centre), z (centre), width, depth, height, colorKey, bottom=0]

const walls = (hw, hd, h, c) => [
  [0, -hd - 0.5, hw * 2 + 2, 1, h, c],
  [0, hd + 0.5, hw * 2 + 2, 1, h, c],
  [-hw - 0.5, 0, 1, hd * 2, h, c],
  [hw + 0.5, 0, 1, hd * 2, h, c],
];

// a flight of steps climbing towards direction (dx, dz); each step is 0.4 high
const stairs = (x, z, dx, dz, steps, width, c) =>
  Array.from({ length: steps }, (_, i) => [x + dx * i * 0.8, z + dz * i * 0.8, dx ? 0.8 : width, dz ? 0.8 : width, (i + 1) * 0.4, c]);

// mirror boxes through the centre so both teams get the same ground
const mirror = (list) => list.concat(list.map(([x, z, ...r]) => [-x, -z, ...r]));

const warehouse = {
  id: 'warehouse',
  name: 'Warehouse',
  desc: 'Crates, containers and a central catwalk.',
  hw: 24,
  hd: 18,
  sky: '#9fb6cf',
  floor: '#6d6f73',
  colors: { wall: '#7a6f64', crate: '#b08046', box: '#3f6f8f', red: '#a4453c', metal: '#8b929b' },
  boxes: [
    ...walls(24, 18, 7, 'wall'),
    // central platform with stairs on two sides
    [0, 0, 8, 5, 2.0, 'metal'],
    ...stairs(-7.6, 0, 1, 0, 5, 3, 'metal'),
    ...stairs(7.6, 0, -1, 0, 5, 3, 'metal'),
    ...mirror([
      [-14, -9, 7, 2.6, 2.8, 'box'],
      [-9, 9, 2.6, 7, 2.8, 'red'],
      [-18, 3, 2, 2, 1.1, 'crate'],
      [-18, 5.2, 2, 2, 2.2, 'crate'],
      [-3, -10, 2, 2, 1.1, 'crate'],
      [-1, -10, 2, 2, 1.1, 'crate'],
      [-20, -13, 3, 3, 1.1, 'crate'],
      [-6, 14, 5, 1, 1.2, 'wall'],
      [-13, -1, 1, 4, 3, 'wall'],
    ]),
  ],
  spawns: [[-21, -15], [21, 15], [-21, 15], [21, -15], [-21, -5], [21, 5], [-2, -15], [2, 15], [-15, 13], [15, -13]],
  teamSpawns: [[[-21, -15], [-21, 15], [-21, -5], [-15, 13]], [[21, 15], [21, -15], [21, 5], [15, -13]]],
  pickups: [['health', 0, 0], ['ammo', -13, 7], ['ammo', 13, -7], ['health', -5, -15], ['health', 5, 15]],
};

const bazaar = {
  id: 'bazaar',
  name: 'Desert Bazaar',
  desc: 'Narrow streets, market stalls and a rooftop.',
  hw: 25,
  hd: 25,
  sky: '#bfe0ff',
  floor: '#d2b277',
  colors: { wall: '#b98d5a', house: '#d9a86c', house2: '#c2774f', crate: '#8c6a3f', cloth: '#3f8f86', stone: '#a89b83' },
  boxes: [
    ...walls(25, 25, 8, 'wall'),
    // central fountain
    [0, 0, 5, 5, 1.1, 'stone'],
    [0, 0, 1.2, 1.2, 3.5, 'stone'],
    ...mirror([
      // houses (the low one has a walkable roof)
      [-15, -14, 9, 8, 5, 'house'],
      [-14, 13, 8, 7, 2.4, 'house2'],
      ...stairs(-14, 4.9, 0, 1, 6, 2.4, 'stone'),
      [-3, -16, 6, 5, 5, 'house2'],
      [-9, -3, 4, 1.4, 1.2, 'cloth'],
      [-9, 3, 1.4, 4, 3, 'wall'],
      [-19, -2, 4, 1, 3, 'wall'],
      [7, -10, 1.6, 1.6, 1.6, 'crate'],
      [8.7, -10, 1.6, 1.6, 0.8, 'crate'],
      [-4, 9, 4, 1.4, 1.2, 'cloth'],
    ]),
  ],
  spawns: [[-22, -22], [22, 22], [-22, 22], [22, -22], [-22, 4], [22, -4], [4, -22], [-4, 22], [-12, -6], [12, 6]],
  teamSpawns: [[[-22, -22], [-22, 4], [-22, 22], [-22, -8]], [[22, 22], [22, -4], [22, -22], [22, 8]]],
  pickups: [['health', 0, -4], ['health', 0, 4], ['ammo', -14, 13], ['ammo', 14, -13], ['health', -21, -8], ['health', 21, 8]],
};

const rooftops = {
  id: 'rooftops',
  name: 'Neon Rooftops',
  desc: 'Night fight between raised decks.',
  hw: 22,
  hd: 22,
  sky: '#111633',
  floor: '#2a2f45',
  night: true,
  colors: { wall: '#343a5c', deck: '#46507a', pink: '#ff3d9a', cyan: '#27d8e8', unit: '#8a90a8' },
  boxes: [
    ...walls(22, 22, 6, 'wall'),
    ...mirror([
      // two raised corner decks with stairs
      [-15, -15, 10, 10, 2.4, 'deck'],
      ...stairs(-5.6, -16, -1, 0, 6, 3, 'deck'),
      ...stairs(-16, -5.6, 0, -1, 6, 3, 'deck'),
      [-15, -15, 2, 2, 1.1, 'unit', 2.4],
      // other corners: tall blocks
      [-16, 16, 4, 4, 4, 'unit'],
      [-9, 12, 1, 6, 2.2, 'cyan'],
      [-6, 0, 1, 7, 2.6, 'pink'],
      [-14, 2, 3, 3, 1.1, 'unit'],
    ]),
    [0, 0, 3, 3, 1.1, 'unit'],
    [0, -8, 6, 1, 1.2, 'cyan'],
    [0, 8, 6, 1, 1.2, 'cyan'],
  ],
  spawns: [[-19, -19], [19, 19], [-19, 19], [19, -19], [-19, 8], [19, -8], [8, -19], [-8, 19], [0, -17], [0, 17]],
  teamSpawns: [[[-19, -19], [-11, -19], [-19, -11], [-19, 8]], [[19, 19], [11, 19], [19, 11], [19, -8]]],
  pickups: [['health', 0, 3], ['ammo', 0, -3], ['ammo', -17, -12], ['ammo', 17, 12], ['health', -19, 14], ['health', 19, -14]],
};

const frost = {
  id: 'frost',
  name: 'Frost Base',
  desc: 'Wide snowfield with two bunkers. Great for snipers.',
  hw: 32,
  hd: 20,
  sky: '#cfe3f5',
  floor: '#e6eef5',
  colors: { wall: '#8fa6bd', bunker: '#5d6f80', rock: '#7d8794', ice: '#a9d8ee', crate: '#8a6844' },
  boxes: [
    ...walls(32, 20, 6, 'wall'),
    ...mirror([
      // bunker: back wall, two side walls, a roof you can climb to
      [-27, 0, 1, 10, 3, 'bunker'],
      [-24, -5.5, 7, 1, 3, 'bunker'],
      [-24, 5.5, 7, 1, 3, 'bunker'],
      [-24, 0, 7, 12, 0.4, 'bunker', 3],
      ...stairs(-24, 13.6, 0, -1, 9, 2, 'bunker'),
      [-12, -8, 4, 3, 2.2, 'rock'],
      [-13, 9, 3, 4, 1.2, 'rock'],
      [-6, -14, 6, 1.2, 1.2, 'ice'],
      [-18, -15, 2, 2, 1.1, 'crate'],
      [-4, 4, 1.2, 5, 2.6, 'ice'],
      [-19, 0, 1.4, 3, 1.2, 'crate'],
    ]),
    [0, -3, 3, 3, 4.5, 'rock'],
    [0, 12, 5, 2, 1.2, 'rock'],
  ],
  spawns: [[-29, -16], [29, 16], [-29, 16], [29, -16], [-24, 0], [24, 0], [-10, 0], [10, 0], [-2, -18], [2, 18]],
  teamSpawns: [[[-24, 0], [-29, -16], [-29, 16], [-24, -2.5]], [[24, 0], [29, 16], [29, -16], [24, 2.5]]],
  pickups: [['health', -25.5, 3], ['health', 25.5, -3], ['ammo', -25.5, -3], ['ammo', 25.5, 3], ['health', 0, 2], ['ammo', 0, -12]],
};

export const MAPS = [warehouse, bazaar, rooftops, frost].map((m) => ({
  ...m,
  solids: m.boxes.map(([x, z, w, d, h, c, y = 0]) => ({ x0: x - w / 2, x1: x + w / 2, y0: y, y1: y + h, z0: z - d / 2, z1: z + d / 2, c })),
}));

export const mapById = (id) => MAPS.find((m) => m.id === id) || MAPS[0];
