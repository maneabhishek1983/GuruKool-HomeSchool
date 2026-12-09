'use client';

import { MessageCircle } from 'lucide-react';
import { whatsappShareUrl } from '@/lib/whatsapp';

/**
 * Opens WhatsApp with `text` ready to send. The person chooses the chat or
 * group; nothing is sent until they press send in WhatsApp.
 */
export function WhatsAppShare({
  text,
  label = 'Share on WhatsApp',
  size = 'md',
  className = '',
}: {
  text: string;
  label?: string;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const sizing =
    size === 'sm'
      ? 'min-h-[36px] px-2.5 text-xs gap-1.5'
      : 'min-h-[44px] px-4 text-sm gap-2';
  return (
    <a
      href={whatsappShareUrl(text)}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center rounded-xl border border-gk-line bg-white font-semibold text-gk-ink hover:bg-gk-sage-tint ${sizing} ${className}`}
    >
      <MessageCircle
        size={size === 'sm' ? 14 : 18}
        strokeWidth={1.75}
        aria-hidden="true"
      />
      {label}
      <span className="sr-only"> (opens WhatsApp)</span>
    </a>
  );
}
