import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, type Favourite, type PlayerResponse, type ServersResponse, type SessionStatus } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Collection } from "@/components/Collection";
import { Compare } from "@/components/Compare";
import { History } from "@/components/History";
import { Outfits } from "@/components/Outfits";
import { PlayerSummary } from "@/components/PlayerSummary";
import { ProfileTabs } from "@/components/ProfileTabs";
import { SplitPanes } from "@/components/SplitPanes";
import { CharacterList } from "@/components/CharacterList";
import { BuildPanel, type BuildState } from "@/components/BuildPanel";
import { formatAgo } from "@/lib/format";
import { loadPack, Pack, PackContext } from "@/lib/pack";

type Recent = { server: string; uid: string; name: string };

type PlayerState =
  | { kind: "empty" }
  | { kind: "loading"; server: string; uid: string }
  | { kind: "error"; server: string; uid: string; message: string; status: number }
  | { kind: "ready"; data: PlayerResponse; refreshing: boolean };

const RECENT_KEY = "recentLookups";

function readRecent(): Recent[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
  } catch {
    return [];
  }
}

function readUrl() {
  const params = new URLSearchParams(location.search);
  const character = Number(params.get("character"));
  return {
    server: params.get("server") ?? "",
    uid: params.get("uid") ?? "",
    character: Number.isFinite(character) && character > 0 ? character : null,
  };
}

function writeUrl(server: string, uid: string, character: number | null, push: boolean) {
  const params = new URLSearchParams();
  if (server && uid) {
    params.set("server", server);
    params.set("uid", uid);
  }
  if (character) params.set("character", String(character));
  const url = params.size ? `?${params}` : location.pathname;
  if (url === location.search || (!params.size && !location.search)) return;
  if (push) history.pushState(null, "", url);
  else history.replaceState(null, "", url);
}

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => {
        const next = !dark;
        setDark(next);
        document.documentElement.classList.toggle("dark", next);
        localStorage.setItem("theme", next ? "dark" : "light");
      }}
    >
      {dark ? "Light theme" : "Dark theme"}
    </Button>
  );
}

function SessionIndicator({ sessions }: { sessions: SessionStatus[] }) {
  const live = sessions.filter((s) => s.connected);
  if (live.length === 0) return <span className="text-xs text-muted-foreground">Not logged in</span>;
  return (
    <span className="flex items-center gap-2 text-xs text-muted-foreground" title="Game sessions close after 5 idle minutes">
      <span className="size-2 rounded-full bg-emerald-600 dark:bg-emerald-400" aria-hidden="true" />
      Logged in: {live.map((s) => (s.name ?? s.loginServer).toUpperCase()).join(", ")}
    </span>
  );
}

export function App() {
  const initial = useRef(readUrl());
  const [config, setConfig] = useState<ServersResponse | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SessionStatus[]>([]);
  const [server, setServer] = useState(initial.current.server);
  const [uid, setUid] = useState(initial.current.uid);
  const [player, setPlayer] = useState<PlayerState>({ kind: "empty" });
  const [selected, setSelected] = useState<number | null>(null);
  const [build, setBuild] = useState<BuildState>({ kind: "idle" });
  const [recent, setRecent] = useState<Recent[]>(readRecent);
  const [favourites, setFavourites] = useState<Favourite[]>([]);
  const [favouriteError, setFavouriteError] = useState<string | null>(null);
  const [pack, setPack] = useState(() => new Pack(null));
  const playerAbort = useRef<AbortController | null>(null);
  const buildAbort = useRef<AbortController | null>(null);

  const refreshSessions = useCallback(() => {
    api.status().then(setSessions).catch(() => setSessions([]));
  }, []);

  const refreshFavourites = useCallback(() => {
    api.favourites().then(setFavourites).catch(() => setFavourites([]));
  }, []);

  const loadBuild = useCallback(
    (srv: string, id: string, characterId: number, refresh: boolean) => {
      buildAbort.current?.abort();
      const controller = new AbortController();
      buildAbort.current = controller;
      setBuild((prev) =>
        refresh && prev.kind === "ready" && prev.data.characterId === characterId
          ? { ...prev, refreshing: true }
          : { kind: "loading", characterId },
      );
      api
        .build(srv, id, characterId, refresh, controller.signal)
        .then((data) => setBuild({ kind: "ready", data, refreshing: false }))
        .catch((e) => {
          if (controller.signal.aborted) return;
          setBuild({ kind: "error", characterId, message: e instanceof Error ? e.message : String(e), status: e instanceof ApiError ? e.status : 0 });
        })
        .finally(refreshSessions);
    },
    [refreshSessions],
  );

  const lookup = useCallback(
    (srv: string, id: string, options: { refresh?: boolean; character?: number | null; push?: boolean } = {}) => {
      playerAbort.current?.abort();
      buildAbort.current?.abort();
      const controller = new AbortController();
      playerAbort.current = controller;
      const character = options.character ?? null;
      setSelected(character);
      setBuild({ kind: "idle" });
      setFavouriteError(null);
      writeUrl(srv, id, character, options.push ?? true);
      setPlayer((prev) =>
        options.refresh && prev.kind === "ready" ? { ...prev, refreshing: true } : { kind: "loading", server: srv, uid: id },
      );
      api
        .player(srv, id, options.refresh ?? false, controller.signal)
        .then((data) => {
          setPlayer({ kind: "ready", data, refreshing: false });
          refreshFavourites();
          const entry = { server: srv, uid: id, name: data.player.Name };
          setRecent((prev) => {
            const next = [entry, ...prev.filter((r) => !(r.server === srv && r.uid === id))].slice(0, 8);
            localStorage.setItem(RECENT_KEY, JSON.stringify(next));
            return next;
          });
          if (character) loadBuild(srv, id, character, false);
        })
        .catch((e) => {
          if (controller.signal.aborted) return;
          setPlayer({
            kind: "error",
            server: srv,
            uid: id,
            message: e instanceof Error ? e.message : String(e),
            status: e instanceof ApiError ? e.status : 0,
          });
        })
        .finally(refreshSessions);
    },
    [loadBuild, refreshSessions, refreshFavourites],
  );

  useEffect(() => {
    api
      .servers()
      .then((c) => {
        setConfig(c);
        if (c.packAvailable) loadPack().then(setPack);
        const start = initial.current;
        const known = c.servers.some((s) => s.name === start.server);
        const chosen = known ? start.server : (c.defaultServer ?? c.servers[0]?.name ?? "");
        setServer(chosen);
        if (known && /^\d+$/.test(start.uid) && c.accountConfigured) {
          lookup(start.server, start.uid, { character: start.character, push: false });
        }
      })
      .catch((e) => setConfigError(e instanceof Error ? e.message : String(e)));
    refreshSessions();
    refreshFavourites();
  }, [lookup, refreshSessions, refreshFavourites]);

  useEffect(() => {
    const onPop = () => {
      const state = readUrl();
      if (state.server && /^\d+$/.test(state.uid)) {
        setServer(state.server);
        setUid(state.uid);
        lookup(state.server, state.uid, { character: state.character, push: false });
      } else {
        playerAbort.current?.abort();
        setPlayer({ kind: "empty" });
        setSelected(null);
        setBuild({ kind: "idle" });
      }
    };
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, [lookup]);

  const trimmedUid = uid.trim();
  const uidValid = /^\d{1,12}$/.test(trimmedUid);
  const canSearch = !!config?.accountConfigured && !!server && uidValid;

  const selectCharacter = (id: number) => {
    if (player.kind !== "ready") return;
    setSelected(id);
    writeUrl(player.data.server, String(player.data.uid), id, true);
    loadBuild(player.data.server, String(player.data.uid), id, false);
  };

  const isFavourite = (srv: string, id: number) => favourites.some((f) => f.server === srv && f.uid === id);

  const setFavourite = async (srv: string, id: number, favourite: boolean) => {
    setFavouriteError(null);
    try {
      await api.setFavourite(srv, String(id), favourite);
    } catch (e) {
      setFavouriteError(e instanceof Error ? e.message : String(e));
    }
    refreshFavourites();
    refreshSessions();
  };

  const candidates =
    player.kind === "ready"
      ? [...favourites.map((f) => ({ server: f.server, uid: String(f.uid), name: f.name ?? String(f.uid) })), ...recent].filter(
          (c, i, all) =>
            !(c.server === player.data.server && c.uid === String(player.data.uid)) &&
            all.findIndex((o) => o.server === c.server && o.uid === c.uid) === i,
        )
      : [];

  const open = (srv: string, id: string) => {
    setServer(srv);
    setUid(id);
    lookup(srv, id);
  };

  return (
    <PackContext.Provider value={pack}>
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col px-4 sm:px-6">
      <header className="flex items-center justify-between gap-4 py-4">
        <span className="text-sm font-semibold">Player lookup</span>
        <div className="flex items-center gap-3">
          <SessionIndicator sessions={sessions} />
          <ThemeToggle />
        </div>
      </header>

      <form
        className="flex flex-wrap items-end gap-2 border-y py-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSearch) lookup(server, trimmedUid);
        }}
      >
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
          Server
          <Select value={server} onChange={(e) => setServer(e.target.value)} disabled={!config} className="text-foreground">
            {config?.servers.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name.toUpperCase()}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex min-w-48 flex-1 flex-col gap-1.5 text-xs text-muted-foreground">
          Player UID
          <Input
            inputMode="numeric"
            autoComplete="off"
            placeholder="UID from the player's profile"
            value={uid}
            onChange={(e) => setUid(e.target.value)}
            aria-invalid={trimmedUid !== "" && !uidValid}
            className="text-foreground"
          />
        </label>
        <Button type="submit" disabled={!canSearch || player.kind === "loading"}>
          {player.kind === "loading" ? "Looking up…" : "Look up"}
        </Button>
        {trimmedUid !== "" && !uidValid ? <p className="basis-full text-xs text-destructive">A UID is digits only.</p> : null}
      </form>

      {favourites.length > 0 ? (
        <nav aria-label="Favourites" className="flex flex-wrap items-center gap-x-1 gap-y-1 pt-3 text-xs">
          <span className="mr-1 text-muted-foreground">Favourites</span>
          {favourites.map((f) => (
            <button
              key={`${f.server}-${f.uid}`}
              type="button"
              className="cursor-pointer rounded-sm px-1.5 py-0.5 hover:bg-muted"
              title={f.lastChecked ? `Last checked ${formatAgo(f.lastChecked)}` : undefined}
              onClick={() => open(f.server, String(f.uid))}
            >
              {f.name ?? f.uid} <span className="text-muted-foreground">{f.server.toUpperCase()}</span>
            </button>
          ))}
        </nav>
      ) : null}

      {recent.length > 0 ? (
        <nav aria-label="Recent lookups" className="flex flex-wrap items-center gap-x-1 gap-y-1 py-3 text-xs">
          <span className="mr-1 text-muted-foreground">Recent</span>
          {recent.map((r) => (
            <button
              key={`${r.server}-${r.uid}`}
              type="button"
              className="cursor-pointer rounded-sm px-1.5 py-0.5 hover:bg-muted"
              onClick={() => open(r.server, r.uid)}
            >
              {r.name} <span className="text-muted-foreground">{r.server.toUpperCase()}</span>
            </button>
          ))}
          <button
            type="button"
            className="ml-1 cursor-pointer px-1.5 py-0.5 text-muted-foreground hover:text-foreground"
            onClick={() => {
              setRecent([]);
              localStorage.removeItem(RECENT_KEY);
            }}
          >
            Clear
          </button>
        </nav>
      ) : null}

      <main className="flex-1 py-6">
        {configError ? (
          <Notice title="Could not read the config">{configError}</Notice>
        ) : config && !config.accountConfigured ? (
          <Notice title="No game account configured">
            Fill in <code className="font-mono">UserId</code>, <code className="font-mono">SdkToken</code>,{" "}
            <code className="font-mono">DeviceId</code> and <code className="font-mono">PkgId</code> in{" "}
            <code className="font-mono break-all">{config.configPath}</code>, or run{" "}
            <code className="font-mono">capture.ps1 -WriteConfig</code> while logging in to the game, then reload this page.
          </Notice>
        ) : player.kind === "empty" ? (
          <p className="max-w-prose text-sm text-muted-foreground">
            Enter a UID and pick the server the player is on. The first lookup logs in to that server, which takes a few seconds; later
            lookups reuse the session.
          </p>
        ) : player.kind === "loading" ? (
          <div aria-busy="true" className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Looking up {player.uid} on {player.server.toUpperCase()}…
            </p>
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-4 w-72" />
            <Skeleton className="mt-6 h-40 w-full" />
          </div>
        ) : player.kind === "error" ? (
          <Notice title={player.status === 404 ? "Player not found" : player.status === 403 ? "Profile is hidden" : "Lookup failed"}>
            {player.status === 404
              ? `No player has UID ${player.uid} on ${player.server.toUpperCase()}. Player IDs belong to one server, so check the server too.`
              : player.status === 403
                ? "This player hides their profile in the game's privacy settings."
                : `${player.message}.`}
            {player.status !== 404 && player.status !== 403 ? (
              <div className="mt-3">
                <Button variant="outline" size="sm" onClick={() => lookup(player.server, player.uid, { push: false })}>
                  Try again
                </Button>
              </div>
            ) : null}
          </Notice>
        ) : (
          <>
            <PlayerSummary
              data={player.data}
              refreshing={player.refreshing}
              onRefresh={() => lookup(player.data.server, String(player.data.uid), { refresh: true, character: selected, push: false })}
              favourite={isFavourite(player.data.server, player.data.uid)}
              onFavourite={() => setFavourite(player.data.server, player.data.uid, !isFavourite(player.data.server, player.data.uid))}
            />
            {favouriteError ? (
              <p role="status" className="mt-3 text-sm text-destructive">
                Could not change the favourite: {favouriteError}.
              </p>
            ) : null}
            <ProfileTabs
              key={`${player.data.server}-${player.data.uid}`}
              tabs={[
                {
                  id: "characters",
                  label: "Characters",
                  keepMounted: true,
                  content: (
                    <SplitPanes>
                      <section aria-labelledby="characters-heading">
                        <h2 id="characters-heading" className="mb-3 text-sm font-semibold">
                          Showcased characters <span className="font-normal text-muted-foreground">{player.data.characters.length}</span>
                        </h2>
                        <CharacterList
                          key={`${player.data.server}-${player.data.uid}`}
                          characters={player.data.characters}
                          selected={selected}
                          onSelect={selectCharacter}
                          message={player.data.charactersMessage}
                        />
                      </section>
                      <section aria-label="Character build">
                        <BuildPanel
                          state={build}
                          onRefresh={() => selected && loadBuild(player.data.server, String(player.data.uid), selected, true)}
                        />
                      </section>
                    </SplitPanes>
                  ),
                },
                {
                  id: "collection",
                  label: "Collection",
                  content: <Collection server={player.data.server} uid={String(player.data.uid)} onSettled={refreshSessions} />,
                },
                {
                  id: "outfits",
                  label: "Outfits",
                  content: <Outfits server={player.data.server} uid={String(player.data.uid)} onSettled={refreshSessions} />,
                },
                {
                  id: "compare",
                  label: "Compare",
                  keepMounted: true,
                  content: (
                    <Compare player={player.data} servers={config?.servers ?? []} candidates={candidates} onSettled={refreshSessions} />
                  ),
                },
                {
                  id: "history",
                  label: "History",
                  content: (
                    <History
                      server={player.data.server}
                      uid={String(player.data.uid)}
                      favourite={isFavourite(player.data.server, player.data.uid)}
                      onPlayer={(data) => setPlayer({ kind: "ready", data, refreshing: false })}
                      onSettled={() => {
                        refreshFavourites();
                        refreshSessions();
                      }}
                    />
                  ),
                },
              ]}
            />
          </>
        )}
      </main>

      <footer className="border-t py-4 text-xs text-muted-foreground">
        {pack.loaded
          ? `Names and icons from the asset pack built ${new Date(pack.data!.builtAt).toLocaleDateString()}. Results are cached for 10 minutes.`
          : config && !config.packAvailable
            ? "No asset pack found, so characters, equipment and skills show game IDs. Build one with pgr-pack. Results are cached for 10 minutes."
            : "Results are cached for 10 minutes."}
      </footer>
    </div>
    </PackContext.Provider>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="status" className="max-w-prose rounded-lg border p-5">
      <h1 className="font-semibold">{title}</h1>
      <div className="mt-2 text-sm text-muted-foreground">{children}</div>
    </div>
  );
}
