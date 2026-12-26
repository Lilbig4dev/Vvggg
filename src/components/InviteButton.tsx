import { useState } from 'react';
import { Check, Share2 } from 'lucide-react';

interface InviteButtonProps {
  channel: string;
  isPrivate: boolean;
  variant?: 'primary' | 'subtle';
  label?: string;
}

export function InviteButton({
  channel,
  isPrivate,
  variant = 'primary',
  label = 'Share link',
}: InviteButtonProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set('ch', channel);
    if (isPrivate) {
      url.searchParams.set('mode', 'private');
    } else {
      url.searchParams.delete('mode');
    }
    const shareUrl = url.toString();

    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const input = document.createElement('textarea');
      input.value = shareUrl;
      input.style.position = 'fixed';
      input.style.opacity = '0';
      document.body.appendChild(input);
      input.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } catch {
        // ignore fallback failure
      }
      document.body.removeChild(input);
    }
  };

  if (variant === 'subtle') {
    return (
      <button
        type="button"
        onClick={handleCopy}
        className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-[#34403a] bg-lcd-surface px-3.5 py-2 text-xs font-medium text-lcd-text transition-colors hover:bg-[#27302c] whitespace-nowrap shrink-0 cursor-pointer"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-lcd-amber" /> : <Share2 className="h-3.5 w-3.5" />}
        <span>{copied ? 'Link copied' : label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-ink px-4 py-2 text-xs font-medium text-panel transition-colors hover:bg-[#313634] whitespace-nowrap shrink-0 cursor-pointer"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-amber-400" /> : <Share2 className="h-3.5 w-3.5" />}
      <span>{copied ? 'Copied' : label}</span>
    </button>
  );
}
