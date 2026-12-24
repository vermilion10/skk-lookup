import type { BuildResponse, Equip } from "@/lib/api";
import { formatAgo, formatNumber } from "@/lib/format";
import { usePack, type Pack } from "@/lib/pack";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Cub } from "@/components/Cub";
import { EquipTags, Weapon } from "@/components/Equipment";
import { GameIcon } from "@/components/GameIcon";
import { Memories } from "@/components/Memories";
import { RawJson } from "@/components/RawJson";
import { Skills } from "@/components/Skills";
import { PANE_SCROLL } from "@/components/SplitPanes";

type State =
  | { kind: "idle" }
  | { kind: "loading"; characterId: number }
  | { kind: "error"; characterId: number; message: string; status: number }
  | { kind: "ready"; data: BuildResponse; refreshing: boolean };

export type BuildState = State;

const AWAKENING = ["", "None", "Elementary", "Advanced", "Ultimate", "Infinitas"];

function Stat({ label, value, icon, glyph }: { label: string; value: React.ReactNode; icon?: string | null; glyph?: boolean }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="flex items-center gap-1.5 text-lg font-semibold whitespace-nowrap tabular-nums">
        {icon ? <img src={icon} alt="" className={cn("size-6 rounded-sm object-contain", glyph && "bg-glyph p-0.5")} /> : null}
        {value}
      </div>
    </div>
  );
}

function EquipRow({ equip, pack }: { equip: Equip; pack: Pack }) {
  const info = pack.equip(equip.TemplateId);
  return (
    <li className="border-b py-2.5 last:border-b-0">
      <div className={info.known ? "font-medium" : "font-mono text-[13px]"}>{info.name}</div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
        <EquipTags equip={equip} pack={pack} />
      </div>
    </li>
  );
}

function splitEquips(equips: Equip[], pack: Pack) {
  if (!pack.loaded) return { weapons: [], memories: [], other: equips };
  const weapons: Equip[] = [];
  const memories: Equip[] = [];
  const other: Equip[] = [];
  for (const e of equips) {
    const site = pack.equip(e.TemplateId).site;
    if (site === 0) weapons.push(e);
    else if (site != null && site >= 1 && site <= 6) memories.push(e);
    else other.push(e);
  }
  return { weapons, memories, other };
}

function Title({ characterId, pack, fashionId }: { characterId: number; pack: Pack; fashionId?: number | null }) {
  const view = pack.character(characterId, fashionId);
  return (
    <div className="flex items-center gap-3">
      {pack.loaded ? <GameIcon src={view.portrait ?? view.headIcon} alt="" className="size-14" /> : null}
      <div className="min-w-0">
        <CardTitle className={pack.loaded ? "" : "font-mono"}>{view.fullName}</CardTitle>
        {view.element ? (
          <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
            {view.element.icon ? <img src={view.element.icon} alt="" className="size-3.5 dark:invert" /> : null}
            {view.element.name}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function BuildPanel({ state, onRefresh }: { state: State; onRefresh: () => void }) {
  const pack = usePack();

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
          <Title characterId={state.characterId} pack={pack} />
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
          <Title characterId={state.characterId} pack={pack} />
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
  const skills = [...(character.SkillList ?? []), ...(character.EnhanceSkillList ?? [])];
  const { weapons, memories, other } = splitEquips(equips, pack);
  const overrun = weapons[0]?.WeaponOverrunData;
  const harmonySuit = overrun?.Level ? (overrun.ChoseSuit ?? 0) : 0;
  const rank = pack.rank(character.Quality);
  const grade = pack.grade(data.characterId, character.Grade);

  return (
    <Card key={data.characterId} tabIndex={0} className={PANE_SCROLL}>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <Title characterId={data.characterId} pack={pack} fashionId={character.FashionId} />
          <p className="mt-2 text-xs text-muted-foreground">
            {data.cached ? "Cached" : "Fetched"} {formatAgo(data.fetchedAt)}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={onRefresh} disabled={refreshing}>
          {refreshing ? "Refreshing…" : "Refresh"}
        </Button>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          <Stat label="Power" value={formatNumber(character.Ability)} />
          <Stat label="Level" value={character.Level ?? "–"} />
          <Stat label="Rank" value={rank.label} icon={rank.icon} />
          <Stat label="Grade" value={grade.label} icon={grade.icon} glyph />
          <Stat label="Awakening" value={AWAKENING[character.LiberateLv ?? 0] ?? character.LiberateLv ?? "–"} />
        </div>

        {weapons.length ? (
          <section>
            <h3 className="mb-2 text-sm font-semibold">Weapon</h3>
            {weapons.map((e, i) => (
              <Weapon key={e.Id ?? i} weapon={e} characterId={data.characterId} pack={pack} />
            ))}
          </section>
        ) : null}

        {memories.length ? <Memories memories={memories} harmonySuit={harmonySuit} characterId={data.characterId} pack={pack} /> : null}

        {other.length ? (
          <section>
            <h3 className="mb-1 text-sm font-semibold">{pack.loaded ? "Other equipment" : "Equipment"}</h3>
            <ul>
              {other.map((e, i) => (
                <EquipRow key={e.Id ?? i} equip={e} pack={pack} />
              ))}
            </ul>
          </section>
        ) : null}

        {equips.length === 0 ? <p className="text-sm text-muted-foreground">No equipment in the reply.</p> : null}

        {partner ? <Cub partner={partner} pack={pack} /> : null}

        <Skills skills={skills} pack={pack} />

        <RawJson value={data.build} label="Raw build reply" />
      </CardContent>
    </Card>
  );
}
