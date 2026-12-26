// ==UserScript==
// @name         本地測試 - AEE
// @namespace    https://github.com/awdrrawd/BC-AEE
// @version      0.2
// @description  Likolisu's Appearance editing extension. (local dev loader)
// @author       InkerBot & Liko
// @icon         https://raw.githubusercontent.com/awdrrawd/liko-tool-Image-storage/refs/heads/main/Images/LOGO_2.png
// @supportURL   https://github.com/awdrrawd/BC-AEE
// @downloadURL  https://awdrrawd.github.io/BC-AEE/loader.local.user.js
// @updateURL    https://awdrrawd.github.io/BC-AEE/loader.local.user.js
// @match        https://*.bondageprojects.elementfx.com/R*/BondageClub/
// @match        https://*.bondage-europe.com/R*/BondageClub/
// @match        https://*.bondageeurope.com/R*/BondageClub/
// @match        https://*.bondage-asia.com/club/R*/
// @exclude      *://*/*changelog.html*
// @run-at       document-end
// @grant        none
// ==/UserScript==

window.Liko = window.Liko ?? {};
if (window.Liko.AEE) {
  console.warn('🐈‍⬛ [AEE] ⚠️ Already loaded, skipping duplicate import.');
} else {
  import(`http://localhost:5174/assets/main.js?v=` + new Date().getTime());
}

// Local dev loader: reads the bundle from the local vite preview server.
// The ?v= timestamp busts the cache so every reload picks up the latest build.
// Run ` npm run dev ` , then reload BC.
