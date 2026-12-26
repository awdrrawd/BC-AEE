// BC marks characters for redraw after an image loads by comparing the URL path
// with the asset name. `URL#pathname` percent-encodes non-ASCII names, so mod
// assets such as ECHO's `女巫帽子` never match: the layer stays missing while its
// alpha masks still cut the hair and accessories underneath. Watch the URLs each
// canvas build actually requested instead.
import {isImagePending} from '@/core/bcImageCache';

const waiting = new Map<Character, string[]>();
let frame = 0;

function tick() {
  for (const [character, urls] of waiting) {
    if (!Character.includes(character)) {
      waiting.delete(character);
      continue;
    }
    const pending = urls.filter(isImagePending);
    if (pending.length === urls.length) continue;
    character.MustDraw = true;
    if (pending.length) waiting.set(character, pending);
    else waiting.delete(character);
  }
  frame = waiting.size ? requestAnimationFrame(tick) : 0;
}

/** Call after every canvas build with the URLs that build drew. */
export function redrawWhenImagesLoad(character: Character, urls: readonly string[]) {
  const pending = urls.filter(isImagePending);
  if (!pending.length) {
    waiting.delete(character);
    return;
  }
  waiting.set(character, pending);
  if (!frame) frame = requestAnimationFrame(tick);
}
