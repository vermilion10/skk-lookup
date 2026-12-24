import { useEffect, useRef, useState } from "react";
import { api, type HistoryResponse, type PlayerResponse } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { changeGroups, recordedSince, type Change, type ChangeGroup } from "@/lib/history";
import { usePack } from "@/lib/pack";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { GameIcon } from "@/components/GameIcon";

const CHECKS = ["profile", "collection", "outfits"] as const;
const COLLAPSED = 12;

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function History({
  server,
  uid,
  favourite,
  onPlayer,
  onSettled,
}: {
  server: string;
  uid: string;
  favourite: boolean;
  onPlayer: (data: PlayerResponse) => void;
  onSettled: () => void;
}) {
  const pack = usePack();
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .history(server, uid, controller.signal)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(messageOf(e));
      });
    return () => controller.abort();
  }, [server, uid, favourite]);

  useEffect(() => () => abort.current?.abort(), []);

  const check = async () => {
    const controller = new AbortController();
    abort.current = controller;
    setError(null);
    try {
      for (const part of CHECKS) {
        setChecking(part);
        if (part === "profile") onPlayer(await api.player(server, uid, true, controller.signal));
        else await api[part](server, uid, true, controller.signal);
      }
    } catch (e) {
      if (!controller.signal.aborted) setError(messageOf(e));
    }
    if (controller.signal.aborted) return;
    try {
      setData(await api.history(server, uid, controller.signal));
    } catch (e) {
      if (!controller.signal.aborted) setError(messageOf(e));
    }
    setChecking(null);
    onSettled();
  };

  const clear = async () => {
    setConfirming(false);
    setError(null);
    try {
      setData(await api.clearHistory(server, uid));
    } catch (e) {
      setError(messageOf(e));
    }
    onSettled();
  };

  const failure = error ? (
    <p role="status" className="mb-4 text-sm text-destructive">
      History problem: {error}.
    </p>
  ) : null;

  if (!data) return <div className="pt-5">{failure ?? <Skeleton className="h-32 w-full" />}</div>;

  const since = recordedSince(data.sections);
  const groups = changeGroups(data.sections, pack);

  return (
    <section aria-label="History" aria-busy={checking !== null} className="pt-5">
      {failure}
      {favourite || since ? (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {since ? `Recording since ${formatDateTime(since)}.` : "Nothing recorded yet."}
            {favourite ? null : " Recording is paused because this player is not a favourite."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {favourite ? (
              <Button variant="outline" size="sm" onClick={check} disabled={checking !== null}>
                {checking ? `Checking ${checking}…` : "Check for changes"}
              </Button>
            ) : null}
            {since && confirming ? (
              <>
                <span className="text-xs">Delete all recorded history for this player?</span>
                <Button variant="outline" size="sm" className="text-destructive" onClick={clear}>
                  Delete
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                  Keep
                </Button>
              </>
            ) : since ? (
              <Button variant="ghost" size="sm" onClick={() => setConfirming(true)} disabled={checking !== null}>
                Delete history
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      {groups.length > 0 ? (
        <ol className="space-y-8">
          {groups.map((g) => (
            <Group key={g.key} group={g} />
          ))}
        </ol>
      ) : (
        <p className="max-w-prose text-sm text-muted-foreground">
          {favourite
            ? "No changes so far. Lookups of this player are compared with the last one. Collectibles, outfits and builds are compared once you have opened them, and Check for changes covers everything except builds."
            : since
              ? "No changes were recorded."
              : "Add this player to your favourites to record what changes between lookups."}
        </p>
      )}
    </section>
  );
}

function Group({ group }: { group: ChangeGroup }) {
  const [all, setAll] = useState(false);
  const shown = all ? group.changes : group.changes.slice(0, COLLAPSED);
  return (
    <li>
      <h2 className="text-sm font-semibold">{group.title}</h2>
      <p className="mb-3 text-xs text-muted-foreground">
        Between {formatDateTime(group.since)} and {formatDateTime(group.at)}
      </p>
      <ul className="grid gap-x-8 sm:grid-cols-2">
        {shown.map((c) => (
          <ChangeRow key={c.key} change={c} />
        ))}
      </ul>
      {group.changes.length > COLLAPSED ? (
        <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${group.changes.length}`}
        </Button>
      ) : null}
    </li>
  );
}

const KIND = { added: "New", removed: "Gone", changed: null };

function ChangeRow({ change }: { change: Change }) {
  return (
    <li className="flex min-w-0 items-start gap-3 border-b py-2.5">
      {change.icon ? <GameIcon src={change.icon} alt="" className={cn("size-10 object-contain", change.kind === "removed" && "opacity-50 grayscale")} /> : null}
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-medium break-words">{change.name}</div>
        {change.detail ? <div className="text-xs text-muted-foreground">{change.detail}</div> : null}
        {change.lines.map((line) => (
          <div key={line} className="text-muted-foreground tabular-nums">
            {line}
          </div>
        ))}
      </div>
      {KIND[change.kind] ? <span className="text-xs text-muted-foreground">{KIND[change.kind]}</span> : null}
    </li>
  );
}
