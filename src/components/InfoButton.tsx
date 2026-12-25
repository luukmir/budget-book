import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Info, X } from 'lucide-react';

interface InfoButtonProps {
  title: string;
  content: React.ReactNode;
}

export const InfoButton: React.FC<InfoButtonProps> = ({ title, content }) => {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className="inline-flex items-center justify-center p-0.5 rounded-full text-neutral-400 hover:text-neutral-600 active:text-neutral-800 transition shrink-0"
        aria-label={`${title}の説明を表示`}
      >
        <Info className="w-3.5 h-3.5" />
      </button>

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-[1px] px-6"
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpen(false);
            }}
          >
            <div className="w-full max-w-xs rounded-2xl bg-white border border-neutral-200 p-4 shadow-xl space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-neutral-900">{title}</h3>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-1 rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition"
                  aria-label="閉じる"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="text-xs text-neutral-600 leading-relaxed">{content}</div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
