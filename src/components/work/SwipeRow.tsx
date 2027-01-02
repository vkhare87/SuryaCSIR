import { useRef, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { swipeResult } from '../../utils/gestures';

interface SwipeRowProps {
  onOpen: () => void;
  onLater?: () => void;
  children: ReactNode;
}

export function SwipeRow({ onOpen, onLater, children }: SwipeRowProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);
  const sideways = useRef(false);

  return (
    <div data-testid="swipe-row" className="relative overflow-hidden rounded-xl">
      <div aria-hidden="true" className="absolute inset-0 flex text-xs font-medium">
        <div className="flex-1 flex items-center pl-4 bg-archive-green/15 text-archive-green">
          Open
        </div>
        {onLater && (
          <div className="flex-1 flex items-center justify-end pr-4 bg-turmeric/20 text-turmeric">
            Tomorrow
          </div>
        )}
      </div>
      <motion.div
        ref={cardRef}
        drag="x"
        dragDirectionLock
        dragSnapToOrigin
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={{ left: onLater ? 0.9 : 0, right: 0.9 }}
        onDragStart={() => { dragged.current = true; }}
        onDirectionLock={(axis) => { sideways.current = axis === 'x'; }}
        onDragEnd={(_, info) => {
          // info.offset follows the finger, also when the lock kept the card still.
          const offsetX = sideways.current ? info.offset.x : 0;
          const result = swipeResult(offsetX, cardRef.current?.offsetWidth ?? 0, !!onLater);
          if (result === 'open') onOpen();
          if (result === 'later') onLater?.();
          window.setTimeout(() => { dragged.current = false; }, 0);
        }}
        onClickCapture={(e) => {
          if (dragged.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        className="relative bg-surface border border-border rounded-xl touch-pan-y"
      >
        {children}
      </motion.div>
    </div>
  );
}
