import {settings} from '@/core/settings';
import {withFilteredGroups} from '@/controllers/partsFilterController';
import {isClothGridMode} from '@/controllers/clothSourceFilterController';

declare function AppearanceInventoryBuild(): DialogInventoryItem[];

const GRID_AREA_MIN_X = 1150;
const GRID_AREA_MIN_Y = 100;
const WHEEL_STEP_THRESHOLD = 40;
const WHEEL_MIN_INTERVAL_MS = 120;
const WHEEL_ACCUMULATOR_RESET_MS = 250;

let wheelAccumulator = 0;
let lastWheelAt = 0;
let lastPageAt = 0;

function canvasPoint(event: WheelEvent, canvas: HTMLElement): {x: number; y: number} | null {
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return {
    x: (event.clientX - rect.left) * 2000 / rect.width,
    y: (event.clientY - rect.top) * 1000 / rect.height,
  };
}

/** Wheel over the clothing grid (and its filter buttons) turns pages; the character area keeps zooming. */
function handleClothGridWheel(event: WheelEvent, canvas: HTMLElement) {
  if (!settings.clothWheelPaging.get()) return;
  if (!isClothGridMode()) return;
  if (DialogFocusItem || !CharacterAppearanceSelection || !CharacterAppearanceSelectedGroup) return;
  const point = canvasPoint(event, canvas);
  if (!point || point.x < GRID_AREA_MIN_X || point.y < GRID_AREA_MIN_Y) return;

  // Same list BC draws and clicks on: includes BC's search and the source filter.
  const inventory = AppearanceInventoryBuild();
  const perPage = CharacterAppearanceNumClothPerPage;
  if (inventory.length <= perPage) return;

  event.stopPropagation();
  event.preventDefault();

  // Touchpads fire bursts of small wheel events: accumulate, then page once per interval.
  const now = performance.now();
  if (now - lastWheelAt > WHEEL_ACCUMULATOR_RESET_MS) wheelAccumulator = 0;
  lastWheelAt = now;
  wheelAccumulator += event.deltaY;
  if (Math.abs(wheelAccumulator) < WHEEL_STEP_THRESHOLD) return;
  if (now - lastPageAt < WHEEL_MIN_INTERVAL_MS) {
    wheelAccumulator = 0;
    return;
  }
  const direction = wheelAccumulator > 0 ? 1 : -1;
  wheelAccumulator = 0;
  lastPageAt = now;

  // Same wrap-around as BC's own Prev/Next buttons.
  let offset = DialogInventoryOffset + direction * perPage;
  if (offset >= inventory.length) offset = 0;
  if (offset < 0) offset = Math.floor((inventory.length - 1) / perPage) * perPage;
  DialogInventoryOffset = offset;
  AppearancePreviewBuild(CharacterAppearanceSelection, CharacterAppearanceSelectedGroup, true);
}

export function initBcWheelScroll() {
  const canvas = document.getElementById('MainCanvas');
  if (!canvas) return;

  canvas.addEventListener('wheel', (event: WheelEvent) => {
    if (CurrentScreen !== 'Appearance') return;
    if (CharacterAppearanceMode === 'Cloth' || CharacterAppearanceMode === 'Permissions') {
      handleClothGridWheel(event, canvas);
      return;
    }
    if (!settings.bcWheelScroll.get() || CharacterAppearanceMode !== '') return;

    withFilteredGroups(() => {
      if (CharacterAppearanceGroups.length <= CharacterAppearanceNumGroupPerPage) return;

      // Only swallow the wheel when there is actually a character to page;
      // otherwise let it fall through to the view controller zoom.
      if (!CharacterAppearanceSelection) return;

      event.stopPropagation();
      event.preventDefault();
      CharacterAppearanceMoveGroup(CharacterAppearanceSelection, event.deltaY < 0 ? -1 : 1);
    });
  }, {passive: false, capture: true});
}
