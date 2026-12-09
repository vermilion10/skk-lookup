import type { CharacterShow } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export function CharacterList({
  characters,
  selected,
  onSelect,
  message,
}: {
  characters: CharacterShow[];
  selected: number | null;
  onSelect: (id: number) => void;
  message: string | null;
}) {
  if (message) {
    return <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Showcased characters are unavailable: {message}.</p>;
  }

  if (characters.length === 0) {
    return <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">This player showcases no characters.</p>;
  }

  const sorted = [...characters].sort((a, b) => (b.Ability ?? 0) - (a.Ability ?? 0));

  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="grid grid-cols-[1fr_3.5rem_3.5rem_5.5rem] gap-2 border-b px-3 py-2 text-xs text-muted-foreground">
        <span>Character</span>
        <span className="text-right">Level</span>
        <span className="text-right">Rank</span>
        <span className="text-right">Power</span>
      </div>
      <ul>
        {sorted.map((c) => {
          const active = c.Id === selected;
          return (
            <li key={c.Id} className="border-b last:border-b-0">
              <button
                type="button"
                onClick={() => onSelect(c.Id)}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "grid w-full cursor-pointer grid-cols-[1fr_3.5rem_3.5rem_5.5rem] gap-2 px-3 py-2.5 text-left text-sm tabular-nums transition-colors hover:bg-muted",
                  active && "bg-muted font-medium shadow-[inset_3px_0_0_var(--color-primary)]",
                )}
              >
                <span className="truncate font-mono text-[13px]">{c.Id}</span>
                <span className="text-right">{c.Level ?? "–"}</span>
                <span className="text-right">{c.Quality ?? "–"}</span>
                <span className="text-right">{formatNumber(c.Ability)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
