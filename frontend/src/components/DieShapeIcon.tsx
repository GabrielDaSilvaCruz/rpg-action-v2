import React from 'react';

/** Ícone SVG fiel ao formato real de cada dado de RPG (d4, d6, d8, d10, d12, d20, d100). */
export function DieShapeIcon({
  sides,
  className = 'h-4 w-4',
  spinning = false,
  strokeColor = 'currentColor',
  fillColor = 'rgba(35, 30, 23, 0.85)',
}: {
  sides: number;
  className?: string;
  spinning?: boolean;
  strokeColor?: string;
  fillColor?: string;
}) {
  const cls = `${className}${spinning ? ' animate-spin' : ''}`;
  if (sides === 4) {
    return (
      <svg viewBox="0 0 48 48" className={cls} fill="none">
        <polygon points="24,5 43,39 5,39" fill={fillColor} stroke={strokeColor} strokeWidth="2.6" strokeLinejoin="round" />
        <line x1="24" y1="5" x2="24" y2="39" stroke={strokeColor} strokeOpacity="0.4" strokeWidth="1.5" />
      </svg>
    );
  }
  if (sides === 6) {
    return (
      <svg viewBox="0 0 48 48" className={cls} fill="none">
        <rect x="7" y="7" width="34" height="34" rx="4" fill={fillColor} stroke={strokeColor} strokeWidth="2.6" />
        <circle cx="17" cy="17" r="2.2" fill={strokeColor} fillOpacity="0.75" />
        <circle cx="31" cy="31" r="2.2" fill={strokeColor} fillOpacity="0.75" />
        <circle cx="24" cy="24" r="2.2" fill={strokeColor} fillOpacity="0.75" />
      </svg>
    );
  }
  if (sides === 8) {
    return (
      <svg viewBox="0 0 48 48" className={cls} fill="none">
        <polygon points="24,4 43,24 24,44 5,24" fill={fillColor} stroke={strokeColor} strokeWidth="2.6" strokeLinejoin="round" />
        <polygon points="24,11 36,24 24,37 12,24" stroke={strokeColor} strokeOpacity="0.45" strokeWidth="1.4" />
      </svg>
    );
  }
  if (sides === 10 || sides === 100) {
    return (
      <svg viewBox="0 0 48 48" className={cls} fill="none">
        <polygon points="24,4 42,20 35,38 24,44 13,38 6,20" fill={fillColor} stroke={strokeColor} strokeWidth="2.6" strokeLinejoin="round" />
        <polyline points="6,20 24,29 42,20" stroke={strokeColor} strokeOpacity="0.45" strokeWidth="1.5" />
        <line x1="24" y1="4" x2="24" y2="29" stroke={strokeColor} strokeOpacity="0.4" strokeWidth="1.4" />
      </svg>
    );
  }
  if (sides === 12) {
    return (
      <svg viewBox="0 0 48 48" className={cls} fill="none">
        <polygon points="24,4 38,10 44,24 38,38 24,44 10,38 4,24 10,10" fill={fillColor} stroke={strokeColor} strokeWidth="2.6" strokeLinejoin="round" />
        <polygon points="24,12 35,20 31,34 17,34 13,20" stroke={strokeColor} strokeOpacity="0.45" strokeWidth="1.5" />
      </svg>
    );
  }
  // d20: icosaedro hexagonal com facetas triangulares
  return (
    <svg viewBox="0 0 48 48" className={cls} fill="none">
      <polygon points="24,3 42,13.5 42,34.5 24,45 6,34.5 6,13.5" fill={fillColor} stroke={strokeColor} strokeWidth="2.6" strokeLinejoin="round" />
      <polygon points="24,11 36,32 12,32" stroke={strokeColor} strokeOpacity="0.5" strokeWidth="1.5" />
      <line x1="24" y1="3" x2="24" y2="11" stroke={strokeColor} strokeOpacity="0.4" strokeWidth="1.3" />
      <line x1="42" y1="13.5" x2="36" y2="32" stroke={strokeColor} strokeOpacity="0.4" strokeWidth="1.3" />
      <line x1="6" y1="13.5" x2="12" y2="32" stroke={strokeColor} strokeOpacity="0.4" strokeWidth="1.3" />
      <line x1="24" y1="45" x2="36" y2="32" stroke={strokeColor} strokeOpacity="0.4" strokeWidth="1.3" />
      <line x1="24" y1="45" x2="12" y2="32" stroke={strokeColor} strokeOpacity="0.4" strokeWidth="1.3" />
    </svg>
  );
}
