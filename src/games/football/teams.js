// Fictional clubs and players. The names only evoke real sides; none are official.
// Each squad is listed back to front: GK, 4 defenders, 3 midfielders, 3 forwards (4-3-3).
// Player entry: "Name:number:rating". Shared by the client and the multiplayer server (pure JS).

const RAW = [
  ['mancsky', 'Manchester Sky', 'MSK', '#6cabdd', '#ffffff', '#1c2c5b',
    'Donnarumo:25:87 Lewiss:82:80 R.Diaz:3:86 Gvardiel:24:85 Ait-Noury:21:82 Rodry:16:90 Reinders:4:84 Foden-Hart:47:86 Doku-Ray:11:83 Haalund:9:93 Savio Lima:26:82'],
  ['liverred', 'Liverpool Reds', 'LVR', '#d00027', '#ffffff', '#d00027',
    'Allison Bek:1:88 Frimpang:30:83 Konaty:5:84 Van Dyke:4:88 Kerkez:6:81 Gravenburg:38:84 Mac Alistar:10:86 Sobozlai:8:85 Salahdin:11:90 Isaac:14:87 Gakpa:18:83'],
  ['london', 'North London Cannons', 'NLC', '#ef0107', '#ffffff', '#ffffff',
    'Rayna:1:85 Tember:12:83 Saliva:2:87 Gabriel M:6:87 Calafiore:33:81 Zubimendy:36:85 Odegard:8:88 Ryce:41:88 Sakka:7:88 Gyokerez:14:85 Martinely:11:83'],
  ['chelsea', 'West London Blues', 'WLB', '#034694', '#ffffff', '#034694',
    'Sanches:1:80 Reece Jay:24:83 Fofanah:29:81 Colwil:6:81 Cucurela:3:84 Caycedo:25:86 Enzo Frez:8:84 Cole Pallmer:10:88 Netto:7:82 J.Pedro:20:82 Garnachio:49:81'],
  ['manred', 'Manchester Reds', 'MRD', '#da291c', '#ffffff', '#111111',
    'Lammens:31:78 Dallot:2:81 De Ligtt:4:82 Martinez L:6:82 Shaw-Lee:23:79 Casemira:18:81 Fernandez B:8:88 Mainoo:37:80 Amad:16:82 Sesko:30:81 Cunha-M:10:83'],
  ['madroyal', 'Madrid Royals', 'MDR', '#f8f8f8', '#2b2b6b', '#f8f8f8',
    'Courtoix:1:90 Alexander-A:12:85 Militan:3:85 Huijsen:24:83 Carreras:18:81 Valverdi:8:89 Tchouameny:14:84 Bellingam:5:90 Rodrigo:11:85 Mbapee:10:92 Vinicio Jr:7:90'],
  ['catalonia', 'FC Catalonia', 'CAT', '#a50044', '#ffffff', '#004d98',
    'Joan Garzia:13:84 Kounde:23:86 Cubarsy:5:84 Araujo R:4:83 Balde:3:83 Pedry:8:89 De Jongh:21:86 Fermin L:16:82 Lamine Yamel:10:91 Lewandosky:9:87 Raphina:11:89'],
  ['madrojo', 'Atletico Capital', 'ATC', '#cb3524', '#ffffff', '#262e61',
    'Oblac:13:87 Llorente M:14:84 Le Normant:24:82 Hancko:17:82 Ruggeri:3:79 Barrios:8:82 Koke:6:82 Baena:10:83 G.Simeon:20:81 Alvarez J:19:88 Griezman:7:85'],
  ['bavaria', 'Bavaria Munich', 'BVM', '#dc052d', '#ffffff', '#dc052d',
    'Neur:1:85 Laimer:27:82 Upameccano:2:84 Tah:4:85 Davis A:19:83 Kimmick:6:89 Pavlovic:45:82 Musialla:42:88 Olise M:17:88 Harry Cane:9:91 Luis Dias:14:86'],
  ['dortmund', 'Dortmund Yellows', 'DOY', '#fde100', '#111111', '#111111',
    'Kobal:1:86 Ryerson:26:80 Anton:3:81 Schlotterbeck:4:85 Svensson:5:79 Nmecha:8:81 Sabitzar:20:80 Brandtt:10:82 Adeyemy:27:81 Guirassi:9:85 Beyer:14:81'],
  ['paris', 'Paris Saint-Michel', 'PSM', '#004170', '#ffffff', '#da291c',
    'Chevallier:30:83 Hakimy:2:88 Marquinos:5:86 Pacho:51:84 Nuno Mendez:25:87 Vitina:17:89 Joao Nevez:87:87 Fabian R:8:85 Dembelle:10:90 Ramos G:9:83 Kvaratskelya:7:88'],
  ['turin', 'Turin Zebras', 'TZB', '#f2f2f2', '#111111', '#111111',
    'Di Gregoria:16:81 Kalulu:15:80 Bremmer:3:84 Gatty:4:79 Cambiasso:27:81 Locatelly:5:81 Thuram K:19:82 Koopmeiners:8:80 Conceicao F:7:81 David J:30:83 Yildis:10:83'],
  ['milanblue', 'Milan Nerazzurri', 'MNZ', '#0068a8', '#ffffff', '#111111',
    'Sommar:1:84 Dumfreis:2:84 Akanjy:25:82 Bastony:95:87 Dimarko:32:85 Barela:23:87 Calhanoglo:20:86 Mkhitaryen:22:80 Thuram M:9:85 Lautaro Marti:10:89 Bonny A:14:80'],
  ['milanred', 'Milan Rossoneri', 'MRS', '#fb090b', '#111111', '#111111',
    'Maignon:16:87 Saelemakers:56:79 Tomory:23:80 Pavlovik:31:81 Estupinan:2:79 Modrik:14:85 Fofana Y:19:82 Rabiott:12:83 Pulisik:11:85 Gimenes:7:80 Leao R:10:86'],
  ['naples', 'Naples Azzurri', 'NAZ', '#12a0d7', '#ffffff', '#ffffff',
    'Merret:1:81 Di Lorenso:22:83 Rrahmany:13:83 Buongiorno:4:83 Olivera M:17:79 Lobotka:68:84 McTominey:8:86 De Bruyn:11:87 Politano:21:81 Hojlund:19:81 Neres:7:82'],
  ['lisbon', 'Lisbon Eagles', 'LIS', '#e8112d', '#ffffff', '#ffffff',
    'Trubin:1:81 Dedic:17:77 A.Silva:4:80 Otamendy:30:80 Dahl:26:76 Rios R:20:80 Barrenechea:18:78 Sudakov:10:80 Aursnes:8:80 Pavlidis:14:82 Schjelderup:21:77'],
];

export const TEAMS = RAW.map(([id, name, code, shirt, trim, shorts, squad]) => {
  // names may contain spaces, so split on the ":num:rating " boundary
  const players = [...squad.matchAll(/\s*([^:]+):(\d+):(\d+)/g)].map((m) => ({ name: m[1].trim(), num: +m[2], rating: +m[3] }));
  const rating = Math.round(players.reduce((a, p) => a + p.rating, 0) / players.length);
  return { id, name, code, shirt, trim, shorts, players, rating };
});

export const teamById = (id) => TEAMS.find((t) => t.id === id) || TEAMS[0];

// 4-3-3. depth: 0 = own goal line, 1 = halfway-ish attacking reference; lat: -1 left .. +1 right.
export const FORMATION = [
  { role: 'GK', depth: 0.02, lat: 0 },
  { role: 'DF', depth: 0.22, lat: 0.72 },
  { role: 'DF', depth: 0.17, lat: 0.26 },
  { role: 'DF', depth: 0.17, lat: -0.26 },
  { role: 'DF', depth: 0.22, lat: -0.72 },
  { role: 'MF', depth: 0.38, lat: 0 },
  { role: 'MF', depth: 0.52, lat: 0.45 },
  { role: 'MF', depth: 0.52, lat: -0.45 },
  { role: 'FW', depth: 0.74, lat: 0.72 },
  { role: 'FW', depth: 0.8, lat: 0 },
  { role: 'FW', depth: 0.74, lat: -0.72 },
];
