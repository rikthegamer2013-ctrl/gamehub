// GIFs for the chat. Used by the page and by the server (which checks what people send).
//   { p: 'e', id }       one of the animated emoji below (Google Noto Animated Emoji)
//   { p: 'g', id, w, h } a GIF from GIPHY; needs GIPHY_API_KEY in .env
// Messages hold only an id, never an address, so nobody can make other people load a picture from anywhere.

// code: words to find it by, in English and Italian
export const EMOJI = {
  '1f602': 'laugh lol joy funny ridere risata divertente',
  '1f923': 'rofl laugh lol ridere morto',
  '1f62d': 'cry sad sob piangere triste',
  '1f60d': 'love heart eyes amore innamorato',
  '1f970': 'love hearts cute amore dolce',
  '1f618': 'kiss bacio',
  '1f929': 'star wow amazing stella fantastico',
  '1f973': 'party birthday festa compleanno auguri',
  '1f60e': 'cool sunglasses figo occhiali',
  '1f914': 'think hmm pensare boh',
  '1f644': 'eyes roll boring occhi noia',
  '1f621': 'angry rage mad arrabbiato rabbia',
  '1f92c': 'angry swear arrabbiato',
  '1f92f': 'mind blown wow esplodere',
  '1f631': 'scream scared shock paura urlo',
  '1f633': 'embarrassed blush imbarazzo',
  '1f97a': 'please puppy cute per favore dolce',
  '1f60f': 'smirk furbo',
  '1f609': 'wink occhiolino',
  '1f61c': 'tongue crazy lingua pazzo',
  '1f92a': 'crazy zany pazzo matto',
  '1f643': 'upside down sottosopra',
  '1fae0': 'melting hot sciogliere caldo',
  '1f605': 'sweat phew sudore',
  '1f62c': 'awkward grimace imbarazzo',
  '1f634': 'sleep tired dormire sonno',
  '1f971': 'yawn bored sbadiglio noia',
  '1f910': 'zip quiet zitto',
  '1f92b': 'quiet shh silenzio zitto',
  '1f917': 'hug abbraccio',
  '1fae1': 'salute yes sir saluto agli ordini',
  '1f913': 'nerd study secchione studiare',
  '1f976': 'cold freezing freddo',
  '1f975': 'hot sweat caldo',
  '1f922': 'sick gross schifo nausea',
  '1f925': 'liar bugiardo',
  '1f921': 'clown pagliaccio',
  '1f4a9': 'poop cacca',
  '1f480': 'skull dead teschio morto',
  '1f47b': 'ghost halloween fantasma',
  '1f47d': 'alien alieno',
  '1f916': 'robot',
  '1f608': 'devil evil diavolo cattivo',
  '1f607': 'angel innocent angelo innocente',
  '1f639': 'cat laugh gatto ridere',
  '1f640': 'cat scared gatto paura',
  '1f648': 'monkey see no evil scimmia',
  '1f44d': 'yes like good thumbs up si bene ok',
  '1f44e': 'no dislike bad thumbs down male',
  '1f44f': 'clap bravo applause applauso',
  '1f64c': 'hooray celebrate evviva',
  '1f64f': 'please thanks pray grazie per favore',
  '1f44b': 'hello hi bye wave ciao',
  '1f44a': 'fist bump pugno',
  '1f4aa': 'strong muscle forte muscoli',
  '1f91e': 'luck fingers crossed fortuna',
  '1f918': 'rock metal',
  '1f90c': 'italian what italiano che vuoi',
  '1f91d': 'deal handshake accordo',
  '1faf6': 'heart hands cuore mani',
  '1f440': 'eyes look occhi guarda',
  '2764_fe0f': 'heart love red cuore amore rosso',
  '1f494': 'broken heart cuore spezzato',
  '1f525': 'fire lit hot fuoco',
  '1f4af': '100 perfect cento perfetto',
  '1f389': 'party celebrate festa',
  '26a1': 'lightning fast fulmine veloce',
  '2728': 'sparkles magic brillare magia',
  '1f4a5': 'boom explosion esplosione',
  '1f680': 'rocket fast razzo',
  '1f3ce_fe0f': 'race car f1 macchina corsa',
  '26bd': 'football soccer goal calcio gol pallone',
  '1f3c0': 'basketball basket',
  '1f3c6': 'trophy win champion trofeo coppa vittoria',
  '1f947': 'gold first win oro primo',
  '1f3af': 'target bullseye bersaglio',
  '1f3b2': 'dice luck dado',
  '1f4a3': 'bomb bomba',
  '1f451': 'king crown re corona',
  '1f355': 'pizza',
  '1f382': 'birthday cake compleanno torta auguri',
  '1f381': 'gift present regalo natale',
  '26c4': 'snowman winter christmas pupazzo neve natale inverno',
  '1f984': 'unicorn unicorno',
  '1f438': 'frog rana',
  '1f995': 'dinosaur dinosauro',
  '1f433': 'whale balena',
};

export const emojiChar = (id) => String.fromCodePoint(...id.split('_').map((c) => parseInt(c, 16)));

const size = (n) => (Number.isFinite(n) ? Math.min(1000, Math.max(20, Math.round(n))) : 200);

/** A safe copy of a GIF someone sent, or null. */
export function cleanGif(g) {
  if (!g || typeof g !== 'object' || typeof g.id !== 'string') return null;
  if (g.p === 'e') return Object.hasOwn(EMOJI, g.id) ? { p: 'e', id: g.id } : null;
  if (g.p === 'g' && /^[A-Za-z0-9]{6,40}$/.test(g.id)) return { p: 'g', id: g.id, w: size(g.w), h: size(g.h) };
  return null;
}

export const gifUrl = (g) =>
  g.p === 'e' ? `https://fonts.gstatic.com/s/e/notoemoji/latest/${g.id}/512.webp` : `https://media.giphy.com/media/${g.id}/200.webp`;
