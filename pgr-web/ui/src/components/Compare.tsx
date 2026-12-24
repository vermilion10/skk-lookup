import { Fragment, useState } from "react";
import { api, type BuildResponse, type CharacterShow, type CollectionResponse, type OutfitsResponse, type PlayerResponse, type ServerInfo, type Visibility } from "@/lib/api";
import { buildRows, type CompareRow } from "@/lib/compare";
import { formatNumber } from "@/lib/format";
import { usePack } from "@/lib/pack";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { fashionOf } from "@/components/CharacterList";
import { GameIcon } from "@/components/GameIcon";
import { ownedOutfits } from "@/components/Outfits";
import { useSection } from "@/components/Section";

export type Candidate = { server: string; uid: string; name: string };

type Side = { server: string; uid: string };
type Loaded<T> = { data: T | null; error: string | null; busy: boolean; run: (refresh: boolean) => void };

const TABLE = "w-full table-fixed border-collapse text-sm tabular-nums";
const HEAD = "px-2 py-2 text-left align-bottom text-xs font-normal text-muted-foreground sm:px-3";
const CELL = "px-2 py-2 align-top break-words sm:px-3";

export function Compare({
  player,
  servers,
  candidates,
  onSettled,
}: {
  player: PlayerResponse;
  servers: ServerInfo[];
  candidates: Candidate[];
  onSettled: () => void;
}) {
  const [other, setOther] = useState<Side | null>(null);

  if (!other) return <Picker player={player} servers={servers} candidates={candidates} onPick={setOther} />;
  return <Comparison key={`${other.server}-${other.uid}`} player={player} other={other} onChange={() => setOther(null)} onSettled={onSettled} />;
}

function Picker({
  player,
  servers,
  candidates,
  onPick,
}: {
  player: PlayerResponse;
  servers: ServerInfo[];
  candidates: Candidate[];
  onPick: (side: Side) => void;
}) {
  const [server, setServer] = useState(player.server);
  const [uid, setUid] = useState("");
  const trimmed = uid.trim();
  const valid = /^\d{1,12}$/.test(trimmed);
  const same = valid && server === player.server && Number(trimmed) === player.uid;

  return (
    <section aria-label="Compare" className="max-w-2xl pt-5">
      <h2 className="text-sm font-semibold">Compare {player.player.Name} with another player</h2>
      <form
        className="mt-4 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !same) onPick({ server, uid: String(Number(trimmed)) });
        }}
      >
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
          Server
          <Select value={server} onChange={(e) => setServer(e.target.value)} className="text-foreground">
            {servers.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name.toUpperCase()}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex min-w-40 flex-1 flex-col gap-1.5 text-xs text-muted-foreground">
          Other player's UID
          <Input
            inputMode="numeric"
            autoComplete="off"
            value={uid}
            onChange={(e) => setUid(e.target.value)}
            aria-invalid={(trimmed !== "" && !valid) || same}
            className="text-foreground"
          />
        </label>
        <Button type="submit" disabled={!valid || same}>
          Compare
        </Button>
        {trimmed !== "" && !valid ? <p className="basis-full text-xs text-destructive">A UID is digits only.</p> : null}
        {same ? <p className="basis-full text-xs text-destructive">That is the player you are already viewing.</p> : null}
      </form>
      {candidates.length ? (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-xs text-muted-foreground">Favourites and recent</span>
          {candidates.map((c) => (
            <Button key={`${c.server}-${c.uid}`} variant="outline" size="sm" onClick={() => onPick({ server: c.server, uid: c.uid })}>
              {c.name} <span className="text-muted-foreground">{c.server.toUpperCase()}</span>
            </Button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function Comparison({ player, other, onChange, onSettled }: { player: PlayerResponse; other: Side; onChange: () => void; onSettled: () => void }) {
  const section = useSection((refresh, signal) => api.player(other.server, other.uid, refresh, signal), onSettled);

  return (
    <section aria-label="Compare" aria-busy={section.busy} className="pt-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">
          {player.player.Name} and {section.data?.player.Name ?? `${other.uid} on ${other.server.toUpperCase()}`}
        </h2>
        <Button variant="outline" size="sm" onClick={onChange}>
          Compare with someone else
        </Button>
      </div>
      {section.data ? (
        <>
          <Overview left={player} right={section.data} onSettled={onSettled} />
          <Characters left={player} right={section.data} onSettled={onSettled} />
        </>
      ) : section.error ? (
        <LoadError what="the other player" section={section} />
      ) : (
        <Skeleton className="h-60 w-full" />
      )}
    </section>
  );
}

function LoadError({ what, section }: { what: string; section: Loaded<unknown> }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 text-sm">
      <span className="text-destructive">
        Could not load {what}: {section.error}.
      </span>
      <Button variant="outline" size="sm" onClick={() => section.run(false)} disabled={section.busy}>
        Try again
      </Button>
    </div>
  );
}

function Columns({ first, left, right }: { first: string; left: PlayerResponse; right: PlayerResponse }) {
  return (
    <thead>
      <tr className="border-b">
        <th scope="col" className={cn(HEAD, "w-[34%]")}>
          {first}
        </th>
        {[left, right].map((p, i) => (
          <th key={i} scope="col" className={cn(HEAD, "break-words")}>
            <span className="font-medium text-foreground">{p.player.Name}</span> {p.server.toUpperCase()}
          </th>
        ))}
      </tr>
    </thead>
  );
}

type Figure = { value: number | null; text?: string };

function Overview({ left, right, onSettled }: { left: PlayerResponse; right: PlayerResponse; onSettled: () => void }) {
  const pack = usePack();
  const sections = [useCounts(left, onSettled), useCounts(right, onSettled)];
  const players = [left, right];

  const listed = (p: PlayerResponse, count: number): Figure => (p.charactersMessage ? { value: null, text: "Unavailable" } : { value: count });
  const ranks = [...new Set(players.flatMap((p) => p.characters.map((c) => c.Quality ?? 0)))].sort((a, b) => b - a).slice(0, 3);
  const outfits = (data: OutfitsResponse) => pack.outfits(ownedOutfits(data)).filter((o) => o.owned).length;

  const rows: { label: string; values: Figure[] }[] = [
    { label: "Level", values: players.map((p) => ({ value: p.player.Level })) },
    { label: "Achievements", values: players.map((p) => ({ value: p.player.AchievementDetail?.Achievement ?? null })) },
    { label: "Likes", values: players.map((p) => ({ value: p.player.Likes ?? null })) },
    { label: "Showcased characters", values: players.map((p) => listed(p, p.characters.length)) },
    ...ranks.map((rank) => ({
      label: `At rank ${pack.rank(rank).label}`,
      values: players.map((p) => listed(p, p.characters.filter((c) => (c.Quality ?? 0) === rank).length)),
    })),
    { label: "Collectibles", values: sections.map((s) => countOf(s.collection, (d) => d.visibility, (d) => d.titles.length)) },
    { label: "Character outfits", values: sections.map((s) => countOf(s.outfits, (d) => d.outfitsVisibility, outfits)) },
    { label: "Weapon coatings", values: sections.map((s) => countOf(s.outfits, (d) => d.coatingsVisibility, (d) => d.coatings.length)) },
  ];
  const failed = sections.flatMap((s, i) => [
    { what: `${players[i].player.Name}'s collection`, section: s.collection as Loaded<unknown> },
    { what: `${players[i].player.Name}'s outfits`, section: s.outfits as Loaded<unknown> },
  ]).filter((s) => s.section.error);

  return (
    <>
      <table className={TABLE}>
        <Columns first="Overview" left={left} right={right} />
        <tbody>
          {rows.map(({ label, values: [a, b] }) => (
            <tr key={label} className="border-b">
              <th scope="row" className={cn(CELL, "text-left font-normal text-muted-foreground")}>
                {label}
              </th>
              <FigureCell figure={a} against={b} />
              <FigureCell figure={b} against={a} />
            </tr>
          ))}
        </tbody>
      </table>
      {failed.length ? (
        <div className="mt-3 space-y-2">
          {failed.map((f) => (
            <LoadError key={f.what} {...f} />
          ))}
        </div>
      ) : null}
    </>
  );
}

function useCounts(player: PlayerResponse, onSettled: () => void) {
  const uid = String(player.uid);
  return {
    collection: useSection<CollectionResponse>((refresh, signal) => api.collection(player.server, uid, refresh, signal), onSettled),
    outfits: useSection<OutfitsResponse>((refresh, signal) => api.outfits(player.server, uid, refresh, signal), onSettled),
  };
}

function countOf<T>(section: Loaded<T>, visibility: (data: T) => Visibility, count: (data: T) => number): Figure {
  if (!section.data) return { value: null, text: section.error ? "Not loaded" : "Loading…" };
  const shown = visibility(section.data);
  if (shown !== "everyone") return { value: null, text: shown === "friends" ? "Friends only" : "Private" };
  return { value: count(section.data) };
}

function FigureCell({ figure, against }: { figure: Figure; against: Figure }) {
  const ahead = figure.value != null && against.value != null && figure.value > against.value;
  return (
    <td className={cn(CELL, figure.value == null && "text-muted-foreground", ahead && "font-semibold")}>
      {figure.text ?? formatNumber(figure.value)}
      {ahead ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">+{formatNumber(figure.value! - against.value!)}</span> : null}
    </td>
  );
}

type Filter = "all" | "different" | "left" | "right";

function progress(c: CharacterShow | undefined) {
  return c ? (c.Quality ?? 0) * 1000 + (c.Level ?? 0) : -1;
}

function Characters({ left, right, onSettled }: { left: PlayerResponse; right: PlayerResponse; onSettled: () => void }) {
  const pack = usePack();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<number | null>(null);

  const unavailable = [left, right].find((p) => p.charactersMessage);
  if (unavailable) {
    return (
      <p className="mt-8 rounded-md border border-dashed p-4 text-sm text-muted-foreground">
        Characters can't be compared: {unavailable.player.Name}'s list is unavailable ({unavailable.charactersMessage}).
      </p>
    );
  }

  const lefts = new Map(left.characters.map((c) => [c.Id, c]));
  const rights = new Map(right.characters.map((c) => [c.Id, c]));
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const all = [...new Set([...lefts.keys(), ...rights.keys()])].map((id) => {
    const a = lefts.get(id);
    const b = rights.get(id);
    return { id, a, b, view: pack.character(id, fashionOf((a ?? b)!)) };
  });
  const shown = all
    .filter(({ id, a, b, view }) => {
      const matches =
        filter === "all" || (filter === "different" ? progress(a) !== progress(b) : filter === "left" ? !b : !a);
      const text = `${view.fullName} ${view.element?.name ?? ""} ${id}`.toLowerCase();
      return matches && words.every((w) => text.includes(w));
    })
    .sort(
      (x, y) =>
        Math.max(progress(y.a), progress(y.b)) - Math.max(progress(x.a), progress(x.b)) || x.view.fullName.localeCompare(y.view.fullName),
    );

  if (all.length === 0) return <p className="mt-8 text-sm text-muted-foreground">Neither player showcases any characters.</p>;

  return (
    <div className="mt-8">
      <div className="mb-2 flex flex-wrap items-end justify-between gap-3">
        <h3 className="text-sm font-semibold">
          Characters <span className="font-normal text-muted-foreground">{shown.length}</span>
        </h3>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Input
            type="search"
            aria-label="Search characters"
            placeholder="Search by name or element"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-w-48 flex-1"
          />
          <Select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="max-w-full">
            <option value="all">All characters</option>
            <option value="different">Different rank or level</option>
            <option value="left">Only {left.player.Name}</option>
            <option value="right">Only {right.player.Name}</option>
          </Select>
        </div>
      </div>
      <p className="mb-2 text-xs text-muted-foreground">Open a character both players have to compare their builds.</p>
      <table className={TABLE}>
        <Columns first="Character" left={left} right={right} />
        <tbody>
          {shown.map(({ id, a, b, view }) => {
            const expanded = open === id;
            const name = (
              <span className="flex min-w-0 items-center gap-2.5">
                {pack.loaded ? <GameIcon src={view.headIcon} alt="" className="hidden size-9 rounded-full sm:block" /> : null}
                <span className="min-w-0">
                  <span className="block">{view.name}</span>
                  {view.fullName !== view.name ? (
                    <span className="block text-xs text-muted-foreground">{view.fullName.slice(view.name.length + 2)}</span>
                  ) : null}
                </span>
              </span>
            );
            return (
              <Fragment key={id}>
                <tr className="border-b">
                  <th scope="row" className="p-0 text-left font-normal">
                    {a && b ? (
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => setOpen(expanded ? null : id)}
                        className={cn("w-full cursor-pointer px-2 py-2 text-left hover:bg-muted sm:px-3", expanded && "bg-muted font-medium")}
                      >
                        {name}
                      </button>
                    ) : (
                      <div className="px-2 py-2 sm:px-3">{name}</div>
                    )}
                  </th>
                  <CharacterCell character={a} against={b} />
                  <CharacterCell character={b} against={a} />
                </tr>
                {expanded ? (
                  <tr className="border-b">
                    <td colSpan={3} className="bg-muted/40 p-0">
                      <Builds left={left} right={right} characterId={id} onSettled={onSettled} />
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {shown.length === 0 ? (
        <p role="status" className="p-4 text-sm text-muted-foreground">
          No character matches.
        </p>
      ) : null}
    </div>
  );
}

function CharacterCell({ character, against }: { character: CharacterShow | undefined; against: CharacterShow | undefined }) {
  const pack = usePack();
  if (!character) return <td className={cn(CELL, "align-middle text-muted-foreground")}>Not shown</td>;
  const rankAhead = !!against && (character.Quality ?? 0) > (against.Quality ?? 0);
  const levelAhead = !!against && (character.Level ?? 0) > (against.Level ?? 0);
  return (
    <td className={cn(CELL, "align-middle")}>
      <span className={cn(rankAhead && "font-semibold")}>{pack.rank(character.Quality).label}</span>{" "}
      <span className={levelAhead ? "font-semibold" : "text-muted-foreground"}>Lv. {character.Level ?? "–"}</span>
    </td>
  );
}

function Builds({ left, right, characterId, onSettled }: { left: PlayerResponse; right: PlayerResponse; characterId: number; onSettled: () => void }) {
  const pack = usePack();
  const a = useSection<BuildResponse>((refresh, signal) => api.build(left.server, String(left.uid), characterId, refresh, signal), onSettled);
  const b = useSection<BuildResponse>((refresh, signal) => api.build(right.server, String(right.uid), characterId, refresh, signal), onSettled);

  if (a.error || b.error) {
    return (
      <div className="space-y-2 p-3">
        {a.error ? <LoadError what={`${left.player.Name}'s build`} section={a} /> : null}
        {b.error ? <LoadError what={`${right.player.Name}'s build`} section={b} /> : null}
      </div>
    );
  }
  if (!a.data || !b.data) return <p className="p-3 text-sm text-muted-foreground">Loading both builds from the game server…</p>;

  return (
    <table className={TABLE}>
      <caption className="sr-only">Builds side by side</caption>
      <colgroup>
        <col className="w-[34%]" />
        <col />
        <col />
      </colgroup>
      <tbody>
        {buildRows(characterId, a.data.build, b.data.build, pack).map((row) => (
          <tr key={row.key} className="border-b last:border-b-0">
            <th scope="row" className={cn(CELL, "text-left font-normal text-muted-foreground")}>
              {row.label}
            </th>
            <BuildCell row={row} side="left" />
            <BuildCell row={row} side="right" />
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function BuildCell({ row, side }: { row: CompareRow; side: "left" | "right" }) {
  const lines = row[side];
  if (side === "right" && lines.length > 1 && lines.join("\n") === row.left.join("\n")) {
    return <td className={cn(CELL, "text-muted-foreground")}>Same</td>;
  }
  return (
    <td className={cn(CELL, row.ahead === side && "font-semibold")}>
      {lines.length === 0 ? <span className="text-muted-foreground">None</span> : null}
      {lines.map((line, i) => (
        <div key={i} className={cn(i > 0 && "text-xs text-muted-foreground")}>
          {line}
        </div>
      ))}
    </td>
  );
}
