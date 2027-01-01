import type { FC } from 'react';

interface ChatioLogoProps {
  showWordmark?: boolean;
}

export const ChatioIcon: FC = () => (
  <svg
    width="40"
    height="40"
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="shrink-0"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="chatioTileGrad" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#4F46E5" />
        <stop offset="100%" stopColor="#7C3AED" />
      </linearGradient>
    </defs>

    {/* 40x40 tile, 12px corner radius, 135° gradient #4F46E5 -> #7C3AED */}
    <rect width="40" height="40" rx="12" fill="url(#chatioTileGrad)" />

    {/* 24x22 solid #FFFFFF speech bubble centered, tail bottom left */}
    <path
      d="M15.5 9H24.5C28.642 9 32 12.358 32 16.5V19C32 23.142 28.642 26.5 24.5 26.5H16.5L10.6 30.8C9.85 31.3 8.85 30.65 9.1 29.75L10.1 25.7C8.8 24.3 8 22.25 8 19V16.5C8 12.358 11.358 9 15.5 9Z"
      fill="#FFFFFF"
    />

    {/* Keyhole cutout: 6px circle + 4x6px stem, filled #5B3FE8 */}
    <circle cx="20" cy="15.5" r="3" fill="#5B3FE8" />
    <rect x="18" y="17.5" width="4" height="6" rx="1.5" fill="#5B3FE8" />
  </svg>
);

export const ChatioLogo: FC<ChatioLogoProps> = ({ showWordmark = true }) => (
  <div className="inline-flex items-center gap-[12px] select-none">
    <ChatioIcon />
    {showWordmark && (
      <span className="text-[22px] font-bold leading-none tracking-tight text-[#F2F3F7]">
        Chatio
      </span>
    )}
  </div>
);

export default ChatioLogo;
