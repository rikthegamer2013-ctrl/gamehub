// The 20 tracks. Layout commands are explained in tracks.js (turtlePoints).
//   ['S', len]  straight        ['F', len]  straight that closes the loop (exactly two per track)
//   ['T', deg, radius]  corner, + = right, - = left        hills: [[waves per lap, height, phase], ...]
// type: Oval | Circuit | Technical | Street | Steep

const CH = (r = 200, a = 35) => [['T', -a, r], ['T', a * 2, r], ['T', -a, r]]; // chicane
const ES = (r = 170, a = 55) => [['T', a, r], ['T', -a * 2, r], ['T', a * 2, r], ['T', -a, r]]; // esses

export const TRACKS = [
  // ------------------------------------------------------------- ovals
  { id: 'thunder', name: 'Thunder Speedway', type: 'Oval', theme: 'grass', width: 210, runoff: 75, banked: true, laps: 6, desc: 'Classic flat-out oval. Slipstream and nerve.', shape: { kind: 'stadium', len: 3000, rad: 1000 } },
  { id: 'trioval', name: 'Tri-Oval Park', type: 'Oval', theme: 'autumn', width: 200, runoff: 75, banked: true, laps: 6, desc: 'The front straight bows outward. Watch the bump-drafting.', shape: { kind: 'stadium', len: 2800, rad: 900, bow: 320 } },
  { id: 'mega', name: 'Mega Superspeedway', type: 'Oval', theme: 'desert', width: 230, runoff: 80, banked: true, laps: 4, desc: 'Huge, fast and wide. Fuel and tires matter.', shape: { kind: 'stadium', len: 4600, rad: 1500 } },
  { id: 'rumble', name: 'Short Track Rumble', type: 'Oval', theme: 'night', width: 190, runoff: 70, banked: true, laps: 10, desc: 'Tiny oval, constant contact.', shape: { kind: 'stadium', len: 1700, rad: 650 } },

  // ------------------------------------------------------------- circuits
  { id: 'apex', name: 'Apex Grand Prix', type: 'Circuit', theme: 'grass', width: 160, runoff: 55, laps: 5, desc: 'A balanced all-rounder with a hairpin and fast kinks. Start here.',
    shape: { kind: 'turtle', cmds: [['F', 2200], ['T', 90, 200], ['S', 500], ['T', -40, 260], ['S', 200], ['T', 50, 190], ['F', 500], ['T', 80, 160], ['S', 900], ['T', -30, 300], ['S', 300], ['T', 60, 190], ['S', 500], ['T', 70, 170], ['S', 700], ['T', -40, 280], ['S', 300], ['T', 'auto', 200]] } },
  { id: 'sunset', name: 'Sunset Raceway', type: 'Circuit', theme: 'autumn', width: 170, runoff: 60, laps: 5, desc: 'Fast flowing sweepers, one nasty tight right at the end.',
    shape: { kind: 'turtle', ss: 1.5, cmds: [['F', 2400], ['T', 90, 600], ['F', 500], ['T', 60, 450], ['S', 800], ['T', 30, 350], ['S', 1400], ['T', -35, 500], ['S', 300], ['T', 125, 300], ['S', 1200], ['T', 'auto', 500]]  } },
  { id: 'harbor', name: 'Harbor Circuit', type: 'Circuit', theme: 'grass', width: 150, runoff: 55, laps: 5, desc: 'Stop-start corners around the docks: brake hard, turn sharp.',
    shape: { kind: 'turtle', cmds: [['F', 1900], ['T', 90, 190], ['S', 500], ['T', -90, 170], ['S', 500], ['T', 90, 170], ['F', 600], ['T', 90, 200], ['S', 1200], ['T', -70, 240], ['S', 200], ['T', 70, 240], ['S', 1000], ['T', 90, 200], ['S', 900], ['T', -45, 300], ['S', 200], ['T', 'auto', 280]] } },
  { id: 'mirage', name: 'Desert Mirage', type: 'Circuit', theme: 'desert', width: 180, runoff: 70, laps: 5, desc: 'Endless straights ending in heavy braking zones.',
    shape: { kind: 'turtle', cmds: [['F', 3200], ['T', 90, 300], ['F', 1500], ['T', 90, 190], ['S', 1100], ['T', -45, 420], ['S', 300], ['T', 45, 420], ['S', 1800], ['T', 90, 260], ['S', 500], ['T', 'auto', 260]] } },
  { id: 'forest', name: 'Forest Run', type: 'Circuit', theme: 'grass', width: 140, runoff: 50, laps: 5, desc: 'Twisty and flowing between the trees.',
    shape: { kind: 'turtle', cmds: [['F', 1600], ['T', 70, 220], ['S', 200], ['T', -50, 200], ['S', 150], ['T', 60, 190], ['F', 500], ['T', 100, 170], ['S', 500], ['T', -60, 220], ['S', 150], ['T', 70, 200], ['S', 450], ['T', 70, 220], ['S', 700], ['T', -30, 300], ['S', 200], ['T', 'auto', 240]] } },
  { id: 'neon', name: 'Night Lights GP', type: 'Circuit', theme: 'night', width: 160, runoff: 55, laps: 5, desc: 'Race under the floodlights: big straights, a hairpin, a chicane.',
    shape: { kind: 'turtle', cmds: [['F', 2600], ['T', 45, 600], ['S', 400], ['T', 60, 450], ['F', 600], ['T', 75, 180], ['S', 1500], ...CH(300, 35), ['S', 600], ['T', 90, 260], ['S', 1100], ['T', 'auto', 300]] } },

  // ------------------------------------------------------------- street / technical
  { id: 'oldtown', name: 'Old Town Streets', type: 'Street', theme: 'autumn', width: 120, runoff: 40, laps: 6, desc: 'Narrow city streets with 90-degree corners. One mistake and it is the wall.',
    shape: { kind: 'turtle', cmds: [['F', 1400], ['T', 90, 130], ['S', 400], ['T', 90, 130], ['S', 500], ['T', -90, 130], ['F', 500], ['T', 90, 130], ['S', 900], ['T', 90, 130], ['S', 350], ['T', -90, 130], ['S', 300], ['T', 90, 130], ['S', 500], ['T', 'auto', 130]] } },
  { id: 'hairpin', name: 'Hairpin Alley', type: 'Technical', theme: 'desert', width: 130, runoff: 45, laps: 6, desc: 'Big braking into tight U-turns.',
    shape: { kind: 'turtle', ss: 1.0, cmds: [['F', 2000], ['T', 180, 150], ['S', 1500], ['T', -180, 150], ['S', 1300], ['T', 90, 180], ['F', 400], ['T', 90, 180], ['S', 3500], ['T', 90, 220], ['S', 1800], ['T', 'auto', 220]]  } },
  { id: 'chicane', name: 'Chicane Heaven', type: 'Technical', theme: 'grass', width: 130, runoff: 45, laps: 6, desc: 'Left, right, left. Rhythm is everything.',
    shape: { kind: 'turtle', ss: 1.3, cmds: [['F', 2200], ['T', 90, 200], ['S', 300], ...CH(170, 55), ['S', 300], ['F', 500], ['T', 90, 200], ['S', 600], ...CH(170, 55), ['S', 600], ['T', 90, 200], ['S', 800], ...CH(170, 55), ['S', 300], ['T', 'auto', 200]] } },
  { id: 'snake', name: 'Snake Pit', type: 'Technical', theme: 'night', width: 125, runoff: 45, laps: 6, desc: 'A coiled, twitchy little monster full of esses.',
    shape: { kind: 'turtle', ss: 1.5, cmds: [['F', 1500], ...ES(150, 70), ['T', 90, 170], ['S', 300], ...ES(150, 70), ['F', 500], ['T', 90, 170], ['S', 900], ['T', 90, 170], ['S', 1100], ['T', 60, 190], ['T', -60, 190], ['T', 'auto', 200]]  } },

  // ------------------------------------------------------------- steep
  { id: 'alpine', name: 'Alpine Climb', type: 'Steep', theme: 'snow', width: 150, runoff: 55, laps: 4, desc: 'Brutal climbs and screaming descents on snow.', hills: [[2, 130, 0.4], [3, 45, 1.9]],
    shape: { kind: 'turtle', cmds: [['F', 2200], ['T', 110, 200], ['S', 500], ['T', -70, 220], ['S', 200], ['T', 70, 220], ['F', 500], ['T', 70, 210], ['S', 1300], ['T', 90, 200], ['S', 900], ['T', -40, 300], ['S', 300], ['T', 'auto', 300]] } },
  { id: 'dragon', name: 'Dragon Ridge', type: 'Steep', theme: 'autumn', width: 145, runoff: 50, laps: 4, desc: 'A roller-coaster ridge with blind crests.', hills: [[3, 85, 0.0], [5, 25, 1.2]],
    shape: { kind: 'turtle', cmds: [['F', 1900], ['T', 80, 250], ['S', 300], ['T', -50, 230], ['S', 200], ['T', 70, 230], ['F', 500], ['T', 80, 200], ['S', 1100], ['T', -40, 300], ['T', 40, 300], ['S', 800], ['T', 90, 240], ['S', 700], ['T', -30, 320], ['S', 200], ['T', 'auto', 280]] } },
  { id: 'canyon', name: 'Canyon Drop', type: 'Steep', theme: 'desert', width: 160, runoff: 60, laps: 4, desc: 'Dive into the canyon, then claw your way out.', hills: [[1, 230, 1.2], [2, 80, 0.3]],
    shape: { kind: 'turtle', cmds: [['F', 2800], ['T', 90, 350], ['S', 700], ['T', -45, 300], ['S', 300], ['T', 45, 300], ['F', 500], ['T', 100, 200], ['S', 1100], ['T', 80, 240], ['S', 900], ['T', -50, 320], ['S', 300], ['T', 'auto', 320]] } },
  { id: 'summit', name: 'Summit Run', type: 'Steep', theme: 'snow', width: 135, runoff: 45, laps: 4, desc: 'Short, steep and twisty. Mind the brakes downhill.', hills: [[2, 95, 2.0], [4, 20, 0.5]],
    shape: { kind: 'turtle', cmds: [['F', 1300], ['T', 100, 170], ['S', 250], ['T', -70, 170], ['S', 150], ['T', 100, 170], ['F', 400], ['T', 70, 180], ['S', 600], ['T', -60, 190], ['S', 150], ['T', 100, 180], ['S', 500], ['T', 60, 220], ['S', 300], ['T', 'auto', 220]] } },
  { id: 'volcano', name: 'Volcano Oval', type: 'Steep', theme: 'night', width: 200, runoff: 75, banked: true, laps: 5, desc: 'An oval that climbs a volcano. Yes, really.', hills: [[2, 150, 0.8]], shape: { kind: 'stadium', len: 2600, rad: 1000 } },

  // ------------------------------------------------------------- finale
  { id: 'grandfinale', name: 'Grand Finale', type: 'Circuit', theme: 'grass', width: 150, runoff: 55, laps: 3, desc: 'The longest lap of all. Everything you learned, in one lap.', hills: [[2, 90, 0.7], [3, 45, 2.1]],
    shape: { kind: 'turtle', cmds: [['F', 3000], ['T', 60, 600], ['S', 800], ['T', -30, 450], ['T', 90, 190], ['F', 700], ['T', 60, 220], ['S', 1500], ...CH(260, 40), ['S', 1000], ['T', 90, 240], ['S', 1300], ['T', -40, 420], ['S', 300], ['T', 'auto', 380]] } },
];



