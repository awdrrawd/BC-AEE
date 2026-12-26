// ==UserScript==
// @name         Liko - AEE - Loader
// @namespace    https://www.bondageprojects.com/
// @version      1.0.2
// @description  Likolisu's Appearance editing extension.
// @author       InkerBot & Liko
// @supportURL   https://github.com/awdrrawd/BC-AEE
// @downloadURL  https://awdrrawd.github.io/BC-AEE/loader.user.js
// @updateURL    https://awdrrawd.github.io/BC-AEE/loader.user.js
// @match        https://*.bondageprojects.elementfx.com/R*/BondageClub/
// @match        https://*.bondage-europe.com/R*/BondageClub/
// @match        https://*.bondageeurope.com/R*/BondageClub/
// @match        https://*.bondage-asia.com/club/R*/
// @exclude      *://*/*changelog.html*
// @run-at       document-end
// @grant        none
// ==/UserScript==

// The real duplicate-load guard lives in the bundle bootstrap (src/main.tsx),
// so it still catches every case - including someone installing both this
// loader and a directly-installed full copy of the script. This check here
// is just an early, pre-download warning; it doesn't own the flag.
window.Liko = window.Liko ?? {};
if (window.Liko.AEE) {
  console.warn('🐈‍⬛ [AEE] ⚠️ Already loaded, skipping duplicate import.');
} else {
  import(`https://awdrrawd.github.io/BC-AEE/assets/main.js?v=` + new Date().getTime());
}
