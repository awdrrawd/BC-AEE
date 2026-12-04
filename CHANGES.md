# 變更說明

將本包內檔案覆蓋到專案同路徑（共 2 個檔案，無需刪除任何檔案）。

## 本輪修改內容

### 來源過濾補上 SCE / ECHO 自己註冊的額外服裝格
SCE 的「額外欄位」與 ECHO 的「複製群組」都是原版服裝群組的副本，群組名稱不在原版名單內，
導致這些格子的來源被判錯，過濾按鈕不出現。現在會先解析出它所複製的原版群組，再依原規則分類。

- SCE 額外欄位（14 個）：`Cloth_SCE`、`ClothOuter_SCE`、`ClothLower_SCE`、`ClothAccessory_SCE`、`Suit_SCE`、`SuitLower_SCE`、`Bra_SCE`、`Panties_SCE`、`Socks_SCE`、`Shoes_SCE`、`Gloves_SCE`、`Hat_SCE`、`Necklace_SCE`、`BodyMarkings2_SCE`
- ECHO 複製群組（24 個）：`Cloth_笨笨蛋Luzi`、`Cloth_笨笨笨蛋Luzi2`、`BodyMarkings2_Luzi`、`Luzi_HairAccessory3_1`、`Luzi_Jewelry_0`、`Luzi_TailStraps_0` 等
- 以上 38 個群組名稱已逐一對照 SCE `sce.js` 與 ECHO 原始碼驗證，皆解析到正確的原版群組。
- 解析規則：名稱符合 `*_SCE`、`*_笨…蛋Luzi*`、`Luzi_*_N`、`*_Luzi`，且解析出的來源群組必須在原版名單內；否則視為一般群組（例如 ECHO 自有的 `新前发_Luzi_stack` 全部歸 ECHO，不出現 BC 分類）。
- 結果：`Cloth_SCE` 顯示 ALL / BC / SCE；`Cloth_笨笨蛋Luzi` 顯示 ALL / BC / ECHO；只有原版衣服的欄位（如 `Socks_SCE`）仍不顯示按鈕。

### 測試
- `scripts/test-cloth-source-filter.mjs` 新增副本群組案例（SCE 欄位、ECHO 複製群組、`BodyMarkings2_*`、`Luzi_HairAccessory3_1`、ECHO 自有群組、名稱相似但非副本的群組）。
- `tsc -b`、`npm run build`、`npm run lint`（0 errors）、`node scripts/run-tests.mjs`（43/43）、`check:i18n`、`check:bc` 皆通過。
- 尚未在實際載入 BC + ECHO + SCE 的遊戲內驗證。
