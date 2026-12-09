import type { BuildResponse, Equip } from "@/lib/api";
import { formatAgo, formatNumber, isScalar } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { RawJson } from "@/components/RawJson";

type State =
  | { kind: "idle" }
  | { kind: "loading"; characterId: number }
  | { kind: "error"; characterId: number; message: string; status: number }
  | { kind: "ready"; data: BuildResponse; refreshing: boolean };

export type BuildState = State;

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function EquipRow({ equip }: { equip: Equip }) {
  const resonances = equip.ResonanceInfo?.length ?? 0;
  const awakened = equip.AwakeSlotList?.length ?? 0;
  const overrun = equip.WeaponOverrunData?.Level ?? 0;
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b py-2.5 last:border-b-0">
      <span className="font-mono text-[13px]">{equip.TemplateId}</span>
      <span className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
        <Badge>Lv. {equip.Level ?? "–"}</Badge>
        <Badge>Breakthrough {equip.Breakthrough ?? 0}</Badge>
        {resonances > 0 ? <Badge>{resonances} resonance{resonances > 1 ? "s" : ""}</Badge> : null}
        {awakened > 0 ? <Badge>Awakened {awakened}</Badge> : null}
        {overrun > 0 ? <Badge>Overclock {overrun}</Badge> : null}
      </span>
    </li>
  );
}

export function BuildPanel({ state, onRefresh }: { state: State; onRefresh: () => void }) {
  if (state.kind === "idle") {
    return (
      <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
        Pick a character to load their build. Each build is one request to the game server, so they load one at a time.
      </div>
    );
  }

  if (state.kind === "loading") {
    return (
      <Card aria-busy="true">
        <CardHeader>
          <CardTitle className="font-mono">{state.characterId}</CardTitle>
          <p className="text-sm text-muted-foreground">Loading build from the game server…</p>
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-24 w-full" />
        </CardContent>
      </Card>
    );
  }

  if (state.kind === "error") {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="font-mono">{state.characterId}</CardTitle>
          <p className="text-sm text-destructive">Could not load this build: {state.message}.</p>
        </CardHeader>
        {state.status === 403 || state.status === 404 ? null : (
          <CardContent>
            <Button variant="outline" size="sm" onClick={onRefresh}>
              Try again
            </Button>
          </CardContent>
        )}
      </Card>
    );
  }

  const { data, refreshing } = state;
  const character = data.build.CharacterData ?? {};
  const equips = data.build.EquipData ?? [];
  const partner = data.build.PartnerData;
  const skills = [...(character.SkillList ?? [])].sort((a, b) => a.Id - b.Id);
  const enhance = character.EnhanceSkillList ?? [];

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="font-mono">{data.characterId}</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            {data.cached ? "Cached" : "Fetched"} {formatAgo(data.fetchedAt)}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={onRefresh} disabled={refreshing}>
          {refreshing ? "Refreshing…" : "Refresh"}
        </Button>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid grid-cols-3 gap-4 sm:grid-cols-5">
          <Stat label="Power" value={formatNumber(character.Ability)} />
          <Stat label="Level" value={character.Level ?? "–"} />
          <Stat label="Rank" value={character.Quality ?? "–"} />
          <Stat label="Grade" value={character.Grade ?? "–"} />
          <Stat label="Ascension" value={character.LiberateLv ?? "–"} />
        </div>

        <section>
          <h3 className="mb-1 text-sm font-semibold">Equipment</h3>
          {equips.length ? (
            <ul>
              {equips.map((e, i) => (
                <EquipRow key={e.Id ?? i} equip={e} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No equipment in the reply.</p>
          )}
        </section>

        {partner ? (
          <section>
            <h3 className="mb-2 text-sm font-semibold">CUB</h3>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
              {Object.entries(partner)
                .filter(([, v]) => isScalar(v))
                .map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs text-muted-foreground">{k}</dt>
                    <dd className="font-mono text-[13px]">{String(v)}</dd>
                  </div>
                ))}
            </dl>
          </section>
        ) : null}

        <section>
          <h3 className="mb-2 text-sm font-semibold">Skills</h3>
          {skills.length ? (
            <div className="flex flex-wrap gap-1.5">
              {skills.map((s) => (
                <Badge key={s.Id} className="font-mono">
                  {s.Id} · {s.Level}
                </Badge>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No skills in the reply.</p>
          )}
          {enhance.length ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {enhance.map((s) => (
                <Badge key={s.Id} className="font-mono">
                  {s.Id} · {s.Level}
                </Badge>
              ))}
            </div>
          ) : null}
        </section>

        <RawJson value={data.build} label="Raw build reply" />
      </CardContent>
    </Card>
  );
}
