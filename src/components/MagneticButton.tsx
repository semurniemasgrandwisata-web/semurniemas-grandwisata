import React, { useEffect, useRef } from 'react';

interface MagneticButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  strength?: number;
  children: React.ReactNode;
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Tactile cursor-following magnetic button micro-interaction.
 * Updates transform directly via rAF to avoid React re-renders on mousemove.
 */
export function MagneticButton({
  strength = 0.2,
  className = '',
  onMouseMove,
  onMouseLeave,
  children,
  type = 'button',
  ...rest
}: MagneticButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    const el = ref.current;
    if (el && !prefersReducedMotion()) {
      const clientX = e.clientX;
      const clientY = e.clientY;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        const rect = el.getBoundingClientRect();
        const dx = Math.max(-6, Math.min(6, (clientX - (rect.left + rect.width / 2)) * strength));
        const dy = Math.max(-4, Math.min(4, (clientY - (rect.top + rect.height / 2)) * strength));
        el.style.transition =
          'transform 80ms ease-out, background-color 150ms ease, border-color 150ms ease, color 150ms ease';
        el.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0)`;
      });
    }
    onMouseMove?.(e);
  };

  const handleLeave = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    const el = ref.current;
    if (el) {
      el.style.transition =
        'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms ease, border-color 150ms ease, color 150ms ease';
      el.style.transform = 'translate3d(0, 0, 0)';
    }
    onMouseLeave?.(e);
  };

  return (
    <button
      ref={ref}
      type={type}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      className={`magnetic-btn cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B88719]/60 ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
