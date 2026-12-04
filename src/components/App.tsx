import {useAeeStore} from '@/core/store';
import {PartsFloat} from '@/components/main-panel/PartsFloat';
import {ColorPicker} from '@/components/ColorPicker';
import {ViewControls} from '@/components/ViewControls';
import {ImportDialog} from '@/components/ImportDialog';
import {EchoMigrationPage} from '@/components/EchoMigrationPage';
import {OpacityOverlay} from '@/components/overlays/OpacityOverlay';
import {RotationOverlay} from '@/components/overlays/RotationOverlay';
import {TransformOverlay} from '@/components/overlays/TransformOverlay';
import {WardrobeScreen} from '@/components/wardrobe/WardrobeScreen';
import {useWardrobeStore} from '@/core/wardrobeStore';
import {usePrompt} from '@/core/prompts';
import {PromptDialog} from '@/components/ui/PromptDialog';
import {ItemFontPanelHost} from '@/components/main-panel/ItemFontPanel';
import {LayerManagerPanel} from '@/components/layer-manager/LayerManagerPanel';
import {uiThemeVariables} from '@/core/theme';
import {FreeDrawLibraryPanel} from '@/components/free-draw/FreeDrawLibraryPanel';
import {ToolbarSide} from '@/components/ToolbarSide';
import {AeeTooltip} from '@/components/ui/AeeTooltip';
import {FreeTransformGizmo} from '@/components/overlays/FreeTransformGizmo';
import {LayersOverlay} from '@/components/overlays/LayersOverlay';

export function App() {
  const state = useAeeStore();
  const wardrobe = useWardrobeStore();
  const prompt = usePrompt();
  return <div className="contents" style={uiThemeVariables(wardrobe.theme)}>
    <WardrobeScreen state={wardrobe}/>
    <ToolbarSide state={state}/>
    <PartsFloat state={state}/>
    <TransformOverlay state={state}/>
    <OpacityOverlay state={state}/>
    <LayersOverlay state={state}/>
    <RotationOverlay state={state}/>
    <FreeTransformGizmo state={state}/>
    <ColorPicker state={state}/>
    <ViewControls state={state}/>
    <ImportDialog state={state}/>
    <EchoMigrationPage state={state}/>
    <ItemFontPanelHost canvasRect={state.canvasRect}/>
    <LayerManagerPanel state={state}/>
    <FreeDrawLibraryPanel/>
    <AeeTooltip/>
    {prompt && !wardrobe.active
      ? <div className="fixed inset-0 z-1000005"><PromptDialog prompt={prompt} scale="panel"/></div>
      : null}
  </div>;
}
