"use client";

import { useState } from "react";
import { uploadPhoto } from "./shared";

/** Pick up to `max` photos; each is shrunk and sent at once, `onChange` gets the ids. Give it a new key to empty it.
 * With `camera`, a phone opens the camera instead of the photo library. */
export default function PhotoPicker({ max, onChange, camera = false }: { max: number; onChange: (ids: string[]) => void; camera?: boolean }) {
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(files: FileList | null) {
    if (!files) return;
    setBusy(true);
    setError(null);
    const next = [...ids];
    for (const file of Array.from(files).slice(0, max - next.length)) {
      const r = await uploadPhoto(file);
      if (r.id) next.push(r.id);
      else setError(r.error ?? "Không gửi được ảnh.");
    }
    setIds(next);
    onChange(next);
    setBusy(false);
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
      {ids.map((id) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={id} src={`/api/photos/${id}`} alt="Ảnh đính kèm" className="h-16 w-16 rounded-lg object-cover ring-1 ring-slate-200" />
      ))}
      {ids.length < max && (
        <label className="cursor-pointer rounded-lg border border-dashed border-slate-300 px-3 py-2 text-slate-600 hover:border-red-400">
          {busy ? "Đang tải ảnh..." : camera ? "📷 Chụp ảnh" : "📷 Thêm ảnh"}
          <input
            type="file"
            accept="image/*"
            capture={camera ? "environment" : undefined}
            multiple={max > 1 && !camera}
            disabled={busy}
            onChange={(e) => {
              add(e.target.files);
              e.target.value = "";
            }}
            className="sr-only"
          />
        </label>
      )}
      {error && <span className="text-red-600">{error}</span>}
    </div>
  );
}
