import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

// BC R135 把 <html> 的 font-size 設成 min(4dvh, 2dvw)；AEE 的 CSS 不能再依賴 rem。
const source = ts.transpileModule(fs.readFileSync(new URL('../src/shadow-style.ts', import.meta.url), 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS},
}).outputText;

const exports = {};
new Function('exports', 'document', source)(exports, {
  createElement: () => ({}),
});
const {remToPx, ROOT_FONT_PX} = exports;

assert.equal(ROOT_FONT_PX, 16);

// 宣告值
assert.equal(remToPx(':root{--spacing:.25rem;--text-sm:0.875rem}'), ':root{--spacing:4px;--text-sm:14px}');
assert.equal(remToPx('.a{margin:-0.5rem 1.5rem 0 2rem}'), '.a{margin:-8px 24px 0 32px}');
assert.equal(remToPx('.a{width:calc(var(--spacing)*4);padding:1rem}'), '.a{width:calc(var(--spacing)*4);padding:16px}');

// at-rule 條件
assert.equal(remToPx('@media (width>=40rem){.a{top:1rem}}'), '@media (width>=640px){.a{top:16px}}');
assert.equal(remToPx('@container (min-width:20rem){.a{top:0}}'), '@container (min-width:320px){.a{top:0}}');

// 選擇器不能被改寫，否則與 JSX 內的類別名稱對不上
assert.equal(remToPx('.w-\\[12rem\\]{width:12rem}'), '.w-\\[12rem\\]{width:192px}');
assert.equal(remToPx('.a:not(.b-1rem){gap:1rem}'), '.a:not(.b-1rem){gap:16px}');

// 非 rem 的單位與名稱不受影響
assert.equal(remToPx('.a{width:10em;height:5px;content:"x";--remove:1}'), '.a{width:10em;height:5px;content:"x";--remove:1}');
assert.equal(remToPx('.a{font-size:2.5REM}'), '.a{font-size:2.5REM}');

console.log('Shadow CSS rem isolation checks passed.');
