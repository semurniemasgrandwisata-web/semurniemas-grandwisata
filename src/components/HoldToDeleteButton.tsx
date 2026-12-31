import { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';

interface HoldToDeleteButtonProps {
  onConfirm: () => void;
  ariaLabel: string;
  holdDurationMs?: number;
  title?: string;
}

/**
 * Trash icon button that requires pressing and holding (~900ms) to confirm deletion.
 * Works cleanly with mouse, touch (pointer events), and keyboard (Space / Enter hold).
 */
export function HoldToDeleteButton({
  onConfirm,
  ariaLabel,
  holdDurationMs = 900,
  title = 'Tahan untuk menghapus',
}: HoldToDeleteButtonProps) {
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0);
  const [hintVisible, setHintVisible] = useState(false);

  const rafRef = useRef<number>(0);
  const startTimeRef = useRef<number>(0);
  const completedRef = useRef(false);
  const hintTimerRef = useRef<number>(0);

  const stopLoop = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
  };

  useEffect(() => {
    return () => {
      stopLoop();
      if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
    };
  }, []);

  const showQuickHint = () => {
    setHintVisible(true);
    if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
    hintTimerRef.current = window.setTimeout(() => setHintVisible(false), 1300);
  };

  const cancelHold = (showHintIfEarly = false) => {
    const wasHolding = rafRef.current !== 0 || holding;
    stopLoop();
    setHolding(false);
    setProgress(0);
    if (showHintIfEarly && wasHolding && !completedRef.current) {
      showQuickHint();
    }
  };

  const startHold = () => {
    if (rafRef.current) return;
    completedRef.current = false;
    setHintVisible(false);
    setHolding(true);
    startTimeRef.current = performance.now();

    const tick = (now: number) => {
      const ratio = Math.min(1, (now - startTimeRef.current) / holdDurationMs);
      setProgress(ratio);
      if (ratio >= 1) {
        completedRef.current = true;
        stopLoop();
        setHolding(false);
        setProgress(0);
        onConfirm();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  };

  const pct = Math.round(progress * 100);

  return (
    <span className="relative inline-flex items-center">
      {hintVisible && (
        <span
          role="status"
          className="pointer-events-none absolute bottom-full right-0 z-20 mb-1.5 whitespace-nowrap rounded-md bg-[#16120B] px-2 py-0.5 text-[10.5px] font-semibold text-[#FCF6E6] shadow-md"
        >
          Tahan untuk hapus
        </span>
      )}
      <button
        type="button"
        aria-label={`${ariaLabel} (tahan untuk konfirmasi)`}
        title={title}
        onClick={(e) => {
          e.stopPropagation();
        }}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture?.(e.pointerId);
          startHold();
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          cancelHold(true);
        }}
        onPointerCancel={() => cancelHold(false)}
        onPointerLeave={() => {
          if (holding) cancelHold(false);
        }}
        onKeyDown={(e) => {
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat) startHold();
          }
        }}
        onKeyUp={(e) => {
          if (e.key === ' ' || e.key === 'Enter') {
            e.stopPropagation();
            cancelHold(true);
          }
        }}
        className={`relative inline-flex h-7 w-7 shrink-0 touch-none select-none items-center justify-center overflow-hidden rounded-md border transition ${
          holding
            ? 'scale-95 border-[#B91C1C] bg-red-50 text-[#991B1B] shadow-inner'
            : 'border-transparent text-[#A0947D] hover:border-red-200 hover:bg-red-50 hover:text-[#B91C1C]'
        }`}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 bg-[#DC2626]/28"
          style={{ height: `${pct}%` }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 h-[2.5px] bg-[#B91C1C]"
          style={{ width: `${pct}%` }}
        />
        <Trash2 className="relative z-10 h-3.5 w-3.5" />
      </button>
    </span>
  );
}
