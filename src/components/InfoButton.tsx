import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Info, X } from 'lucide-react';
import { useScrollLock } from '../lib/useScrollLock';

interface InfoButtonProps {
  title: string;
  content: React.ReactNode;
}

export const InfoButton: React.FC<InfoButtonProps> = ({ title, content }) => {
  const [open, setOpen] = useState(false);
  useScrollLock(open);

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className="inline-flex items-center justify-center -m-2 p-2 rounded-full text-neutral-400 hover:text-neutral-600 active:text-neutral-800 transition shrink-0"
        aria-label={`${title}の説明を表示`}
      >
        <Info className="w-3.5 h-3.5" />
      </button>

      {open &&
        createPortal(
          <div
            className="animate-ios-fade fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-[2px] px-6"
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpen(false);
            }}
          >
            <div className="animate-ios-pop ios-card w-full max-w-xs p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#1C1C1E]">{title}</h3>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="w-7 h-7 rounded-full bg-black/[0.05] active:bg-black/[0.1] flex items-center justify-center text-[#8E8E93] hover:text-[#1C1C1E] transition"
                  aria-label="閉じる"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="text-xs text-[#636366] leading-relaxed">{content}</div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
