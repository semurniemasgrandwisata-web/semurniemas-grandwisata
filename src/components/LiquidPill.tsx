import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface LiquidPillOption<T extends string> {
  value: T;
  label: string;
}

interface LiquidPillProps<T extends string> {
  options: ReadonlyArray<LiquidPillOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  variant?: 'obsidian' | 'gold' | 'ivory';
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Interactive segmented control with a spring-animated translucent liquid capsule
 * that measures the active tab and glides smoothly between selections.
 */
export function LiquidPill<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  variant = 'obsidian',
  size = 'md',
  className = '',
}: LiquidPillProps<T>) {
  const trackRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const measure = () => {
    const track = trackRef.current;
    const activeBtn = btnRefs.current[value];
    if (!track || !activeBtn) return;
    setIndicator({
      left: activeBtn.offsetLeft,
      width: activeBtn.offsetWidth,
      ready: true,
    });
  };

  useLayoutEffect(() => {
    measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, options.length]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const ro = new ResizeObserver(measure);
    ro.observe(track);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const trackCls =
    variant === 'gold'
      ? 'bg-black/35 ring-1 ring-[#E6C678]/26 backdrop-blur-xl shadow-[inset_0_1px_2px_rgba(0,0,0,0.4)]'
      : variant === 'ivory'
      ? 'bg-white/8 ring-1 ring-white/18 backdrop-blur-xl shadow-[inset_0_1px_2px_rgba(0,0,0,0.35)]'
      : 'bg-black/40 ring-1 ring-[#E6C678]/24 backdrop-blur-xl shadow-[inset_0_1px_2px_rgba(0,0,0,0.45)]';

  const capsuleCls =
    variant === 'gold'
      ? 'bg-gradient-to-b from-[#E0B144] to-[#B07E14] shadow-[0_5px_16px_-2px_rgba(218,168,52,0.46),inset_0_1px_0_rgba(255,249,224,0.65)]'
      : variant === 'ivory'
      ? 'bg-gradient-to-b from-white/24 to-white/10 shadow-[0_4px_14px_-2px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.36)] ring-1 ring-white/30 backdrop-blur-md'
      : 'bg-gradient-to-b from-[#3A2D17]/95 to-[#1B150B]/95 shadow-[0_5px_16px_-2px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(246,212,126,0.42)] ring-1 ring-[#E6BC5A]/45';

  const activeTextCls =
    variant === 'ivory'
      ? 'text-[#FCF8EE]'
      : variant === 'gold'
      ? 'text-[#141008]'
      : 'text-[#F5D37F]';

  const inactiveTextCls = 'text-[#BFB6A4] hover:text-[#FAF5E8]';

  const padCls =
    size === 'sm' ? 'px-3 py-1 text-[11.5px]' : 'px-3.5 py-1.5 text-[12px]';

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`liquid-pill-track relative inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full p-1 ${trackCls} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`liquid-pill-thumb pointer-events-none absolute top-1 bottom-1 rounded-full ${capsuleCls} ${
          indicator.ready ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          transform: `translate3d(${indicator.left}px, 0, 0)`,
          width: `${indicator.width}px`,
        }}
      >
        <span className="liquid-pill-sheen absolute inset-x-2 top-[2px] h-[38%] rounded-full bg-gradient-to-b from-white/30 to-transparent" />
      </span>

      {options.map((opt) => {
        const isActive = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[opt.value] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(opt.value)}
            className={`relative z-10 shrink-0 whitespace-nowrap rounded-full font-semibold transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B88719]/60 ${padCls} ${
              isActive ? activeTextCls : inactiveTextCls
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
