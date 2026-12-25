// AEE's ModSDK registration. The SDK itself is BC's own Scripts/lib/bcmodsdk.min.js, which the game
// page loads before any userscript; AEE does not ship a copy.
import {MOD_VERSION} from '@/core/version';

if (typeof bcModSdk === 'undefined') {
  throw new Error('[AEE] window.bcModSdk is missing: this Bondage Club page did not load ModSDK.');
}

if (bcModSdk.getModsInfo().some(mod => mod.name === 'Liko - AEE')) {
  console.warn('🐈‍⬛ [AEE] Already registered with Mod SDK, aborting duplicate init.');
  throw new Error('[AEE] Duplicate Mod SDK registration prevented.');
}

const bcAeeModSdk = bcModSdk.registerMod({
  name: 'Liko - AEE',
  fullName: 'Liko - Appearance Editor',
  version: MOD_VERSION,
  repository: 'https://github.com/awdrrawd/BC-AEE',
}, {allowReplace: false});

export default bcAeeModSdk;
