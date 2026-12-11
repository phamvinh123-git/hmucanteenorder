"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** A note kept out of the way: an exclamation mark that shows it when tapped. */
export default function Hint({ children, label = "Xem chú thích" }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        aria-label={label}
        title={label}
        // May sit inside a label, a summary or a clickable card: the tap is for the note only.
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-amber-400 bg-amber-50 align-middle text-xs font-bold leading-none text-amber-700 hover:bg-amber-100 print:hidden"
      >
        !
      </button>
      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-label="Chú thích"
              onClick={(e) => e.stopPropagation()}
              className="max-h-[80vh] w-full max-w-sm overflow-y-auto rounded-2xl bg-white p-4 text-left text-sm font-normal normal-case leading-relaxed tracking-normal text-slate-700 shadow-2xl animate-pop-in"
            >
              {children}
              <button type="button" onClick={() => setOpen(false)} className="mt-3 w-full rounded-full bg-red-600 py-2 text-sm font-semibold text-white hover:bg-red-700">
                Đã hiểu
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
