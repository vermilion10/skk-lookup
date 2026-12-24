import { useState } from "react";
import type { CharacterShow } from "@/lib/api";
import { usePack } from "@/lib/pack";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { GameIcon } from "@/components/GameIcon";
import { PANE_SCROLL } from "@/components/SplitPanes";

const SEARCH_FROM = 10;

export function fashionOf(c: CharacterShow) {
  const head = c.CharacterHeadInfo as { HeadFashionId?: number } | undefined;
  return c.FashionId || head?.HeadFashionId || null;
}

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
  const pack = usePack();
  const [query, setQuery] = useState("");

  if (message) {
    return <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Showcased characters are unavailable: {message}.</p>;
  }

  if (characters.length === 0) {
    return <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">This player showcases no characters.</p>;
  }

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = characters
    .map((c) => ({ c, view: pack.character(c.Id, fashionOf(c)) }))
    .filter(({ c, view }) => {
      const text = `${view.fullName} ${view.element?.name ?? ""} ${c.Id}`.toLowerCase();
      return words.every((w) => text.includes(w));
    })
    .sort(
      (a, b) =>
        (b.c.Quality ?? 0) - (a.c.Quality ?? 0) || (b.c.Level ?? 0) - (a.c.Level ?? 0) || a.view.fullName.localeCompare(b.view.fullName),
    );

  return (
    <div className={cn("overflow-hidden rounded-lg border bg-card", PANE_SCROLL)}>
      <div className="border-b bg-card lg:sticky lg:top-0 lg:z-10">
        {characters.length >= SEARCH_FROM ? (
          <div className="px-3 pt-3 pb-1">
            <Input
              type="search"
              aria-label="Search characters"
              placeholder="Search by name or element"
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full"
            />
          </div>
        ) : null}
        <div className="grid grid-cols-[1fr_3rem_3.5rem] gap-2 px-3 py-2 text-xs text-muted-foreground">
          <span>Character</span>
          <span className="text-right">Level</span>
          <span className="text-right">Rank</span>
        </div>
      </div>
      {shown.length === 0 ? (
        <p role="status" className="p-4 text-sm text-muted-foreground">
          No character matches “{query.trim()}”.
        </p>
      ) : null}
      <ul>
        {shown.map(({ c, view }) => {
          const active = c.Id === selected;
          return (
            <li key={c.Id} className="border-b last:border-b-0">
              <button
                type="button"
                onClick={() => onSelect(c.Id)}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "grid w-full cursor-pointer grid-cols-[1fr_3rem_3.5rem] items-center gap-2 px-3 py-2 text-left text-sm tabular-nums transition-colors hover:bg-muted",
                  active && "bg-muted font-medium shadow-[inset_3px_0_0_var(--color-primary)]",
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  {pack.loaded ? <GameIcon src={view.headIcon} alt="" className="size-9 rounded-full" /> : null}
                  <span className="min-w-0">
                    <span className={cn("block truncate", !pack.loaded && "font-mono text-[13px]")}>{view.name}</span>
                    {pack.loaded && view.fullName !== view.name ? (
                      <span className="flex items-center gap-1 truncate text-xs font-normal text-muted-foreground">
                        {view.element?.icon ? <img src={view.element.icon} alt={view.element.name} className="size-3.5 dark:invert" /> : null}
                        {view.fullName.slice(view.name.length + 2)}
                      </span>
                    ) : null}
                  </span>
                </span>
                <span className="text-right">{c.Level ?? "–"}</span>
                <span className="text-right">{pack.rank(c.Quality).label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
