import {type ReactNode, useRef} from 'react';
import {X} from '@/components/main-panel/icons/Icons';

/** Title bar shared by the floating view-control panels: drags the panel and closes it. */
export function FloatingPanelHeader({title, titleClassName, className, left, top, closeLabel, onClose, onMove, actions}: {
  title: ReactNode;
  titleClassName: string;
  /** Padding differs per panel, so the caller supplies it. */
  className: string;
  /** Current panel position, the origin of the next drag. */
  left: number;
  top: number;
  closeLabel: string;
  onClose: () => void;
  onMove: (left: number, top: number) => void;
  /** Extra buttons placed before the close button. */
  actions?: ReactNode;
}) {
  const drag = useRef<{ pointerId: number; sx: number; sy: number; left: number; top: number } | null>(null);
  const endDrag = (pointerId: number) => {
    if (drag.current?.pointerId === pointerId) drag.current = null;
  };
  const close = <button type="button" className="h-[25px] w-[35px] rounded border border-red-800 bg-red-950/60 p-0 text-red-200 transition hover:border-red-300 hover:bg-red-900"
                        aria-label={closeLabel} onClick={onClose}><X className="mx-auto h-4 w-4"/></button>;

  return <div
    className={`flex min-h-[42px] cursor-grab items-center justify-between border-b border-zinc-700 bg-zinc-900 ${className} active:cursor-grabbing`}
    onPointerDown={event => {
      if ((event.target as HTMLElement).closest('button')) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = {pointerId: event.pointerId, sx: event.clientX, sy: event.clientY, left, top};
    }}
    onPointerMove={event => {
      if (!drag.current || drag.current.pointerId !== event.pointerId) return;
      onMove(drag.current.left + event.clientX - drag.current.sx, drag.current.top + event.clientY - drag.current.sy);
    }}
    onPointerUp={event => {
      if (!drag.current || drag.current.pointerId !== event.pointerId) return;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      drag.current = null;
    }}
    onPointerCancel={event => endDrag(event.pointerId)}
    onLostPointerCapture={event => endDrag(event.pointerId)}
  >
    <span className={titleClassName}>{title}</span>
    {actions ? <div className="flex gap-1">{actions}{close}</div> : close}
  </div>;
}
