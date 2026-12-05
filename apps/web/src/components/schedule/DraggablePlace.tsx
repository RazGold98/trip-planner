import { useDraggable } from '@dnd-kit/core';
import type { CSSProperties, PointerEventHandler, ReactNode, TouchEventHandler } from 'react';
import type { Place } from '../../api/trips';
import type { DragData } from './schedule-context';

type Props = { place: Place; className: string; style?: CSSProperties; children: ReactNode };

/**
 * A bank card that can be dragged to the schedule with a mouse (or a long press on touch).
 * Keyboard users add with the card's "הוסף ליום" button, so no key listeners here.
 */
export function DraggablePlace({ place, className, style, children }: Props) {
  const data: DragData = { kind: 'bank', placeId: place.id, place };
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: `bank:${place.id}`, data });
  const onPointerDown = listeners?.onPointerDown as PointerEventHandler | undefined;
  const onTouchStart = listeners?.onTouchStart as TouchEventHandler | undefined;
  return (
    <li
      ref={setNodeRef}
      className={`${className}${isDragging ? ' is-dragging' : ''}`}
      style={style}
      onPointerDown={onPointerDown}
      onTouchStart={onTouchStart}
    >
      {children}
    </li>
  );
}
