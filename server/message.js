// What a chat message may contain (lobby and private messages): a text, or a GIF.
import { cleanGif } from '../src/gifs.js';

export function readMessage(m) {
  const gif = cleanGif(m.gif);
  if (gif) return { text: '', gif };
  if (typeof m.text !== 'string') return null;
  const text = m.text
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
    .replace(/[\ud800-\udbff]$/, ''); // an emoji cut in half would show as a broken character
  return text ? { text } : null;
}
