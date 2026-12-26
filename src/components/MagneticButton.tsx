import React, { useRef, useState } from 'react';

interface MagneticButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  strength?: number;
  children: React.ReactNode;
}

/**
 * Tactile cursor-following magnetic button micro-interaction.
 * Automatically disabled when the user prefers reduced motion.
 */
export function MagneticButton({
  strength = 0.22,
  className = '',
  onMouseMove,
  onMouseLeave,
  children,
  type = 'button',
  ...rest
}: MagneticButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  const handleMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    const el = ref.current;
    if (el && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const rect = el.getBoundingClientRect();
      const dx = (e.clientX - (rect.left + rect.width / 2)) * strength;
      const dy = (e.clientY - (rect.top + rect.height / 2)) * strength;
      setOffset({
        x: Math.max(-6, Math.min(6, dx)),
        y: Math.max(-4, Math.min(4, dy)),
      });
    }
    onMouseMove?.(e);
  };

  const handleLeave = (e: React.MouseEvent<HTMLButtonElement>) => {
    setOffset({ x: 0, y: 0 });
    onMouseLeave?.(e);
  };

  return (
    <button
      ref={ref}
      type={type}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{
        transform: `translate3d(${offset.x.toFixed(2)}px, ${offset.y.toFixed(2)}px, 0)`,
        transition:
          offset.x === 0 && offset.y === 0
            ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms ease, border-color 150ms ease, color 150ms ease'
            : 'transform 80ms ease-out, background-color 150ms ease, border-color 150ms ease, color 150ms ease',
      }}
      className={`magnetic-btn cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B88719]/60 ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
