import type {AeeState} from '@/core/types';
import {t} from '@/i18n/i18n';
import {movePoseWindow, POSES, togglePoseWindow} from '@/controllers/viewController';
import {PoseButton} from '@/components/view-controls/PoseButton';
import {Panel} from '@/components/ui/Panel';
import {useAnimatedPresence} from '@/components/view-controls/useAnimatedPresence';
import {scaleStyle} from '@/util/scaleStyle';
import {FloatingPanelHeader} from '@/components/view-controls/FloatingPanelHeader';

export function PoseWindow({state}: { state: AeeState }) {
  const presence = useAnimatedPresence(state.pose.open);
  if (!presence.mounted || !state.canvasRect) return null;
  const left = state.pose.left ?? Math.round(state.canvasRect.left + state.canvasRect.width * 0.36);
  const top = state.pose.top ?? Math.round(state.canvasRect.top + state.canvasRect.height * 0.08);
  return <Panel
    className={`${presence.closing ? 'aee-panel-fade-exit' : 'aee-panel-fade-enter'} fixed z-1000002`}
    style={{width: 4 * (58 + 6) - 6 + 20, ...scaleStyle(state.canvasRect.width / 2000 * 1.5, {left, top})}}>
    <FloatingPanelHeader
      className="px-2.5 py-1.5" left={left} top={top} onMove={movePoseWindow}
      title={t('pose-window-title')} titleClassName="text-[11px] font-bold uppercase text-(--aee-accent)"
      closeLabel={t('pose-window-title')} onClose={() => togglePoseWindow(false)}/>
    <div className="grid grid-cols-4 gap-1.5 p-2.5">
      {POSES.map((pose, index) => <PoseButton key={pose.name} pose={pose} index={index}
                                              active={state.pose.activeIndex === index}/>)}
    </div>
  </Panel>;
}
