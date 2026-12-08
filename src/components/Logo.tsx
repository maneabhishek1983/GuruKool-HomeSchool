'use client';

import React from 'react';
import { RingsMark, Wordmark } from '@/components/brand/BrandLogo';

interface LogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showText?: boolean;
  variant?: 'default' | 'icon-only' | 'text-only';
  className?: string;
}

const SIZES = {
  sm: { mark: 28, text: 'text-xl' },
  md: { mark: 40, text: 'text-2xl' },
  lg: { mark: 52, text: 'text-3xl' },
  xl: { mark: 64, text: 'text-4xl' },
} as const;

/**
 * The GuruKool logo. The wordmark carries the mark (its "oo" are the linked
 * rings), so the default shows the wordmark alone; icon-only shows the rings.
 */
export function Logo({
  size = 'md',
  showText = true,
  variant = 'default',
  className = '',
}: LogoProps) {
  const s = SIZES[size];
  if (variant === 'icon-only' || !showText) {
    return <RingsMark size={s.mark} title="GuruKool" className={className} />;
  }
  return <Wordmark className={`${s.text} ${className}`} />;
}

export default Logo;
