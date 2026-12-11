import Hint from "@/components/Hint";

/** Shared gradient banner shown at the top of every staff page. */
export default function PageHeader({
  title,
  note,
  children,
}: {
  title: string;
  /** Explanation behind an exclamation mark. */
  note?: string;
  /** Optional right-hand content (buttons, counters). */
  children?: React.ReactNode;
}) {
  return (
    <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-red-600 via-red-600 to-red-500 px-5 py-4 text-white shadow-lg shadow-red-200/70 animate-rise-in sm:px-7 sm:py-5">
      <div className="pointer-events-none absolute -right-8 -top-10 h-40 w-40 rounded-full bg-white/10" />
      <div className="pointer-events-none absolute -bottom-14 right-32 h-32 w-32 rounded-full bg-white/10" />
      <div className="relative flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold leading-tight sm:text-2xl">{title}</h1>
            {note && <Hint>{note}</Hint>}
          </div>
        </div>
        {children && <div className="flex items-center gap-2">{children}</div>}
      </div>
    </div>
  );
}
