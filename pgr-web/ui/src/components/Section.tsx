import { useCallback, useEffect, useRef, useState } from "react";
import type { Visibility } from "@/lib/api";
import { formatAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { GameIcon } from "@/components/GameIcon";
import { RARITY } from "@/components/Rarity";

type Loader<T> = (refresh: boolean, signal: AbortSignal) => Promise<T>;

type SectionState<T> = { data: T | null; error: string | null; busy: boolean };

export function useSection<T>(load: Loader<T>, onSettled: () => void) {
  const [state, setState] = useState<SectionState<T>>({ data: null, error: null, busy: true });
  const latest = useRef({ load, onSettled });
  latest.current = { load, onSettled };
  const abort = useRef<AbortController | null>(null);

  const run = useCallback((refresh: boolean) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setState((prev) => ({ ...prev, error: null, busy: true }));
    latest.current
      .load(refresh, controller.signal)
      .then((data) => setState({ data, error: null, busy: false }))
      .catch((e) => {
        if (!controller.signal.aborted) setState((prev) => ({ ...prev, error: e instanceof Error ? e.message : String(e), busy: false }));
      })
      .finally(() => latest.current.onSettled());
  }, []);

  useEffect(() => {
    run(false);
    return () => abort.current?.abort();
  }, [run]);

  return { ...state, run };
}

export function SectionFrame<T extends { fetchedAt: string; cached: boolean }>({
  name,
  section,
  children,
}: {
  name: string;
  section: SectionState<T> & { run: (refresh: boolean) => void };
  children: (data: T) => React.ReactNode;
}) {
  const { data, error, busy, run } = section;
  return (
    <section aria-label={name} aria-busy={busy} className="pt-5">
      {error ? (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-3 text-sm">
          <span className="text-destructive">
            Could not load the {name.toLowerCase()}: {error}.
          </span>
          <Button variant="outline" size="sm" onClick={() => run(false)} disabled={busy}>
            Try again
          </Button>
        </div>
      ) : null}
      {data ? (
        <>
          <div className="mb-4 flex items-center justify-end gap-3 text-xs text-muted-foreground">
            {data.cached ? "Cached" : "Fetched"} {formatAgo(data.fetchedAt)}
            <Button variant="outline" size="sm" onClick={() => run(true)} disabled={busy}>
              {busy ? "Refreshing…" : "Refresh"}
            </Button>
          </div>
          {children(data)}
        </>
      ) : busy ? (
        <div className={GRID}>
          {Array.from({ length: 12 }, (_, i) => (
            <Skeleton key={i} className="h-44 w-full" />
          ))}
        </div>
      ) : null}
    </section>
  );
}

export const GRID = "grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6";

export function Private({ what, visibility }: { what: string; visibility: Visibility }) {
  return (
    <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
      {visibility === "friends" ? `This player shows their ${what} to friends only.` : `This player keeps their ${what} private.`}
    </p>
  );
}

export function Tile({
  image,
  quality,
  name,
  detail,
  note,
  title,
  missing,
}: {
  image: string | null;
  quality: number | null;
  name: string;
  detail?: string | null;
  note?: string | null;
  title?: string;
  missing?: boolean;
}) {
  const color = quality ? RARITY[quality] : undefined;
  return (
    <li className={cn("flex min-w-0 flex-col rounded-md border p-2.5", missing && "border-dashed")} title={title}>
      <span
        className="mb-2 block h-24 rounded-sm"
        style={color && !missing ? { backgroundColor: `color-mix(in oklab, ${color} 18%, transparent)`, boxShadow: `inset 0 -2px 0 ${color}` } : undefined}
      >
        <GameIcon src={image} alt="" className={cn("size-full rounded-none bg-transparent object-contain p-1", missing && "opacity-40 grayscale")} />
      </span>
      <span className={cn("text-sm leading-snug font-medium break-words", missing && "text-muted-foreground")}>{name}</span>
      {detail ? <span className="text-xs text-muted-foreground">{detail}</span> : null}
      {note ? <span className="mt-1 text-xs text-muted-foreground tabular-nums">{note}</span> : null}
    </li>
  );
}
