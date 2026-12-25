<h1 align="center">🐈‍⬛ Liko-AEE — Appearance Editing Extension</h1>

<div align="center">

![Version](https://img.shields.io/badge/version-0.9.4-purple.svg)
![License](https://img.shields.io/badge/License-Custom%20(Copyleft)-purple.svg)
![BondageClub](https://img.shields.io/badge/BondageClub-Compatible-pink.svg)

</div>

[中文](./README.md) | **English**

A BondageClub UserScript plugin that brings a modern appearance-editing interface and a dedicated wardrobe system to the dressing room.

---

## ✨ Features

**🎨 Appearance Editing**

Per-layer or whole-item control over offset, rotation, scale, and draw priority, adjustable by dragging directly on the canvas — plus an advanced color picker (HSV, harmony rules, eyedropper, saved swatches).

**👗 Dedicated Wardrobe**

An outfit-management UI separate from the game's native save slots — with online / local / SPS storage, search, tags, favorites, and BCX-compatible export/import.

**🖱 Workflow Aids**

Hover highlight, hover try-on, item copy/paste, an asset-parts searcher, and a standalone view-control panel (character offset/zoom, background, quick poses) speed up outfit iteration. The searcher finds clothing and items by original name, localized description, type, or slot, then previews every part and all matching slots.

**🧪 Experimental Features**

Advanced transforms (e.g. skew), mirror / mirror-copy, and free drawing (including masking presets such as single-glove). These effects are rendered locally by AEE, so only other AEE users can see them; only free drawing can be toggled independently in Settings — transform and mirror currently have no individual on/off switch.

---

## 📦 Installation

### Via a plugin manager (Recommended)

Install [FUSAM](https://sidiousious.gitlab.io/bc-addon-loader/) and enable **Liko-AEE** from the **ADD-ON** tab, or enable it directly from the plugin list if you already use [Liko PCM](https://awdrrawd.github.io/liko-Plugin-Repository/) or [BC Mod Manager](https://inkerbot.github.io/bc-mod-manager/).

### Manual installation

<details>
<summary>Tampermonkey / Violentmonkey</summary>

👉 **[Install Liko-AEE.user.js](https://raw.githubusercontent.com/awdrrawd/BC-AEE/main/loader.user.js)**

</details>

<details>
<summary>Bookmarklet</summary>

```javascript
javascript:(function(){
  var s=document.createElement('script');
  s.src="https://github.com/awdrrawd/liko-Plugin-Repository/raw/refs/heads/main/Plugins/Liko-AEE.user.js?"+Date.now();
  s.type="text/javascript";
  s.crossOrigin="anonymous";
  document.head.appendChild(s);
})();
```

</details>

<details>
<summary>Browser Console</summary>

```javascript
import(`https://github.com/awdrrawd/liko-Plugin-Repository/raw/refs/heads/main/Plugins/Liko-AEE.user.js?v=${(Date.now()/10000).toFixed(0)}`);
```

</details>

---

## ⚠️ Notes

Experimental features (transform, mirror, free draw) are rendered locally by AEE — anyone without AEE installed won't see the effect — and may not be fully compatible with every item. Only free draw can currently be disabled in Settings; transform and mirror have no individual toggle.

---

## 🙏 Credits

The hover outline, canvas picking, and free-transform controls were adapted from **XinLian132243 (星漣) / BCMod**: <https://github.com/XinLian132243/BCMod>

---

## 🧭 Developer Documentation

- [Architecture and extension guide](./docs/說明/architecture.md) (Chinese)
- [Documentation index and open items](./docs/README.md) (Chinese)
- [Interactive feature map](https://awdrrawd.github.io/BC-AEE/docs/architecture/index.html) (Chinese)

---

## 🛠 Local development and testing

Requires Node.js 24 (the version CI uses).

```bash
npm ci        # install dependencies from package-lock.json
npm run dev   # build, watch, and serve on http://localhost:5174
```

Install [loader.local.user.js](./loader.local.user.js) in Tampermonkey / Violentmonkey, disable the release loader, then reload BC. After editing code, wait for the rebuild and reload again. On Windows you can also run `run_dev.bat` after `npm ci`. If port 5174 is taken, the preview server moves to another port and the local loader cannot reach it, so free the port first.

Before opening a PR, run the same checks as CI:

```bash
npm run lint
npm test
npm run check:docs
npm run check:i18n
npm run build

# Browser tests (mask pixels, range wheel) (download Chromium the first time)
npx playwright install chromium
npm run test:architecture
```

`npm run build` updates the version badge in both READMEs from `package.json`; commit any change. `npm run check:bc` goes online to check upstream BC for compatibility changes.

---

## 📄 License

This project uses a custom license (GPLv3-inspired copyleft, plus a substantial-modification clause for commercial use) — it is neither MIT nor official GPLv3. See [LICENSE](./LICENSE) for the full text. Any redistribution or modification must retain the license notice and credit the original author and contributors.

Copyright © 2026 Likolisu · Contributors: InkerBot, Tao MUSE

---

🐾 Made with 🐾 by **Likolisu**
