import type { BuildResponse, Equip } from "@/lib/api";
import { formatAgo, formatNumber, isScalar } from "@/lib/format";
import { usePack, type Pack } from "@/lib/pack";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { GameIcon } from "@/components/GameIcon";
import { RawJson } from "@/components/RawJson";

type State =
  | { kind: "idle" }
  | { kind: "loading"; characterId: number }
  | { kind: "error"; characterId: number; message: string; status: number }
  | { kind: "ready"; data: BuildResponse; refreshing: boolean };

export type BuildState = State;

function Stat({ label, value, icon }: { label: string; value: React.ReactNode; icon?: string | null }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="flex items-center gap-1.5 text-lg font-semibold tabular-nums">
        {icon ? <img src={icon} alt="" className="size-6 object-contain" /> : null}
        {value}
      </div>
    </div>
  );
}

function Stars({ count }: { count: number | null }) {
  if (!count) return null;
  return (
    <span className="text-xs text-muted-foreground" aria-label={`${count} star`}>
      {count}★
    </span>
  );
}

function EquipRow({ equip, pack, slot }: { equip: Equip; pack: Pack; slot?: string }) {
  const info = pack.equip(equip.TemplateId);
  const resonances = equip.ResonanceInfo?.length ?? 0;
  const awakened = equip.AwakeSlotList?.length ?? 0;
  const overrun = equip.WeaponOverrunData?.Level ?? 0;
  return (
    <li className="flex items-center gap-3 border-b py-2.5 last:border-b-0">
      {pack.loaded ? <GameIcon src={info.icon} alt="" className="size-11" /> : null}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          {slot ? <span className="text-xs text-muted-foreground tabular-nums">{slot}</span> : null}
          <span className={info.known ? "truncate font-medium" : "font-mono text-[13px]"}>{info.name}</span>
          <Stars count={info.star} />
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
          <Badge>Lv. {equip.Level ?? "–"}</Badge>
          <Badge>Breakthrough {equip.Breakthrough ?? 0}</Badge>
          {resonances > 0 ? <Badge>{resonances} resonance{resonances > 1 ? "s" : ""}</Badge> : null}
          {awakened > 0 ? <Badge>Awakened {awakened}</Badge> : null}
          {overrun > 0 ? <Badge>Overclock {overrun}</Badge> : null}
        </div>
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
  memories.sort((a, b) => (pack.equip(a.TemplateId).site ?? 0) - (pack.equip(b.TemplateId).site ?? 0));
  return { weapons, memories, other };
}

function SetBonuses({ memories, pack }: { memories: Equip[]; pack: Pack }) {
  const counts = new Map<number, number>();
  for (const m of memories) {
    const suitId = pack.equip(m.TemplateId).suitId;
    if (suitId) counts.set(suitId, (counts.get(suitId) ?? 0) + 1);
  }

  const active = [...counts.entries()]
    .map(([id, count]) => ({ suit: pack.suit(id), count }))
    .filter((s) => s.suit && s.suit.bonuses.some((b) => b.pieces <= s.count))
    .sort((a, b) => b.count - a.count);

  if (active.length === 0) return null;

  return (
    <div className="mt-3 space-y-3 rounded-md bg-muted p-3">
      {active.map(({ suit, count }) => (
        <div key={suit!.name} className="text-sm">
          <div className="font-medium">
            {suit!.name} <span className="font-normal text-muted-foreground">×{count}</span>
          </div>
          <ul className="mt-1 space-y-1 text-muted-foreground">
            {suit!.bonuses
              .filter((b) => b.pieces <= count)
              .map((b) => (
                <li key={b.pieces}>
                  <span className="font-medium text-foreground">{b.pieces}-piece:</span> {stripTags(b.text)}
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function stripTags(text: string) {
  return text.replace(/<[^>]+>/g, "");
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
            {view.element.icon ? <img src={view.element.icon} alt="" className="size-3.5" /> : null}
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
  const partnerInfo = pack.partner(partner?.TemplateId);
  const skills = [...(character.SkillList ?? [])].sort((a, b) => a.Id - b.Id);
  const enhance = character.EnhanceSkillList ?? [];
  const { weapons, memories, other } = splitEquips(equips, pack);
  const rank = pack.rank(character.Quality);
  const grade = pack.grade(data.characterId, character.Grade);

  return (
    <Card>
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
          <Stat label="Rank" value={rank.label} />
          <Stat label="Grade" value={grade.label} icon={grade.icon} />
          <Stat label="Ascension" value={character.LiberateLv ?? "–"} />
        </div>

        {weapons.length ? (
          <section>
            <h3 className="mb-1 text-sm font-semibold">Weapon</h3>
            <ul>
              {weapons.map((e, i) => (
                <EquipRow key={e.Id ?? i} equip={e} pack={pack} />
              ))}
            </ul>
          </section>
        ) : null}

        {memories.length ? (
          <section>
            <h3 className="mb-1 text-sm font-semibold">Memories</h3>
            <ul>
              {memories.map((e, i) => (
                <EquipRow key={e.Id ?? i} equip={e} pack={pack} slot={String(pack.equip(e.TemplateId).site ?? "")} />
              ))}
            </ul>
            <SetBonuses memories={memories} pack={pack} />
          </section>
        ) : null}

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

        {partner ? (
          <section>
            <h3 className="mb-2 text-sm font-semibold">CUB</h3>
            {partnerInfo ? (
              <div className="mb-3 flex items-center gap-3">
                <GameIcon src={partnerInfo.icon} alt="" className="size-11" />
                <div>
                  <div className="font-medium">{partnerInfo.name}</div>
                  <div className="text-xs text-muted-foreground">{partnerInfo.description}</div>
                </div>
              </div>
            ) : null}
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
              {Object.entries(partner)
                .filter(([k, v]) => isScalar(v) && !(partnerInfo && k === "TemplateId"))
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
            <ul className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
              {[...skills, ...enhance].map((s) => {
                const info = pack.skill(s.Id);
                return (
                  <li key={s.Id} className="flex items-center gap-2 text-sm">
                    {pack.loaded ? <GameIcon src={info.icon} alt="" className="size-7" /> : null}
                    <span className={info.known ? "min-w-0 flex-1 truncate" : "min-w-0 flex-1 truncate font-mono text-[13px]"}>{info.name}</span>
                    <span className="tabular-nums text-muted-foreground">Lv. {s.Level}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No skills in the reply.</p>
          )}
        </section>

        <RawJson value={data.build} label="Raw build reply" />
      </CardContent>
    </Card>
  );
}
