let root: ShadowRoot | null = null;
const pending: string[] = [];

const PROPERTY_FALLBACK_GATE = /@layer\s+properties\s*\{\s*@supports\s+[^{]+/;

function enablePropertyFallback(css: string) {
  return css.replace(PROPERTY_FALLBACK_GATE, '@layer properties{@supports (--tw:0)');
}

/**
 * BC R135 起把 <html> 的 font-size 設為 min(4dvh, 2dvw)，1rem 不再是 16px 而會隨視窗縮放。
 * rem 以文件根元素為準，Shadow DOM 擋不住，所以 Tailwind 預設的 rem 間距、字級、圓角會一起被放大。
 * AEE 自己的版面以 16px 為基準設計，因此把產出 CSS 的 rem 固定換成 px。
 */
export const ROOT_FONT_PX = 16;

const REM_VALUE = /(-?(?:\d+\.?\d*|\.\d+))rem\b/g;

function formatPx(rem: string) {
  return `${Number((parseFloat(rem) * ROOT_FONT_PX).toFixed(4))}px`;
}

/**
 * 只轉換宣告值與 at-rule 條件（@media、@container）。
 * 選擇器不動：Tailwind 的任意值類別（例如 w-[12rem]）要與 JSX 內的類別名稱保持一致。
 * 以 `{`、`}`、`;` 切段：結尾是 `{` 且不以 `@` 開頭的是選擇器，其餘都是宣告或 at-rule 條件。
 */
export function remToPx(css: string) {
  return css
    .split(/([{};])/)
    .map((part, i, parts) => {
      if (i % 2 === 1) return part;
      const isSelector = parts[i + 1] === '{' && !part.trimStart().startsWith('@');
      return isSelector ? part : part.replace(REM_VALUE, (_, n: string) => formatPx(n));
    })
    .join('');
}

function inject(target: ShadowRoot, css: string) {
  const style = document.createElement('style');
  style.textContent = css;
  target.appendChild(style);
}

export function setShadowRoot(shadowRoot: ShadowRoot) {
  root = shadowRoot;
  // 沒有明確字級的文字會繼承宿主元素，不固定的話會吃到 BC 放大後的 <html> font-size。
  inject(root, `:host{font-size:${ROOT_FONT_PX}px}`);
  pending.splice(0).forEach(css => inject(root!, css));
}

export function injectShadowCss(css: string) {
  const prepared = remToPx(enablePropertyFallback(css));

  if (root) {
    inject(root, prepared);
  } else {
    pending.push(prepared);
  }
}