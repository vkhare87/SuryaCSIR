import { useId, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { cn } from '../../utils/cn';
import { sheetDragCloses } from '../../utils/gestures';
import { useDialog } from '../../utils/useDialog';

interface SheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  /** which edge the panel slides from */
  side?: 'right' | 'left' | 'bottom';
  className?: string;
}

export function Sheet({ isOpen, onClose, title, children, side = 'right', className }: SheetProps) {
  const panelRef = useDialog<HTMLElement>(isOpen, onClose);
  const titleId = useId();
  const dragControls = useDragControls();

  const isBottom = side === 'bottom';
  const off = side === 'right' ? '100%' : '-100%';

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50">
          <motion.div
            className="absolute inset-0 bg-near-black/40 backdrop-blur-[2px]"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.aside
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            tabIndex={-1}
            className={cn(
              'absolute bg-surface-raised border-border shadow-[var(--shadow-e4)] flex flex-col outline-none',
              isBottom
                ? 'left-0 right-0 bottom-0 top-auto max-w-none max-h-[85vh] rounded-t-2xl border-t pb-[env(safe-area-inset-bottom)]'
                : cn('top-0 bottom-0 w-full max-w-md', side === 'right' ? 'right-0 border-l' : 'left-0 border-r'),
              className
            )}
            initial={isBottom ? { y: '100%' } : { x: off }}
            animate={isBottom ? { y: 0 } : { x: 0 }}
            exit={isBottom ? { y: '100%' } : { x: off }}
            transition={{ type: 'spring', stiffness: 320, damping: 34 }}
            {...(isBottom
              ? {
                  drag: 'y' as const,
                  dragControls,
                  dragListener: false,
                  dragConstraints: { top: 0, bottom: 0 },
                  dragElastic: { top: 0, bottom: 1 },
                  onDragEnd: (_: unknown, info: { offset: { y: number }; velocity: { y: number } }) => {
                    if (sheetDragCloses(info.offset.y, info.velocity.y)) onClose();
                  },
                }
              : {})}
          >
            {isBottom && (
              <div
                onPointerDown={(e) => dragControls.start(e)}
                className="h-7 touch-none flex items-center justify-center shrink-0 cursor-grab active:cursor-grabbing"
              >
                <div aria-hidden="true" className="h-1 w-10 rounded-full bg-border" />
              </div>
            )}
            <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
              <div id={titleId} className="text-lg font-[500] font-serif text-text">{title}</div>
              <button onClick={onClose} aria-label="Close" className="p-1 max-md:size-11 max-md:-my-2 max-md:-mr-3 inline-flex items-center justify-center shrink-0 rounded-lg hover:bg-surface-hover text-text-muted">
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
