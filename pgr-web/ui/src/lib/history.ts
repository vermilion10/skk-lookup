import type { BuildSnapshotState, CharacterState, EquipState, HistorySections, ProfileState, Snapshot, TitleState } from "@/lib/api";
import { AWAKENING } from "@/lib/awakening";
import { formatNumber } from "@/lib/format";
import type { Pack } from "@/lib/pack";

export type Change = {
  key: string;
  kind: "added" | "removed" | "changed";
  name: string;
  detail: string | null;
  icon: string | null;
  lines: string[];
};

export type ChangeGroup = { key: string; title: string; at: string; since: string; changes: Change[] };

type Entry = Pick<Change, "name" | "detail" | "icon">;

function diffSnapshots<T>(key: string, title: string, snapshots: Snapshot<T>[] | undefined, diff: (before: T, after: T) => Change[]): ChangeGroup[] {
  return (snapshots ?? []).slice(1).flatMap((after, i) => {
    const before = snapshots![i];
    const changes = diff(before.state, after.state);
    return changes.length ? [{ key: `${key}-${after.at}`, title, at: after.at, since: before.seen, changes }] : [];
  });
}

function step(label: string, before: string | number, after: string | number) {
  if (before === after) return [];
  const show = (v: string | number) => (typeof v === "number" ? formatNumber(v) : v || "None");
  return [`${label} ${show(before)} → ${show(after)}`];
}

function diffRecords<T>(before: Record<string, T>, after: Record<string, T>, entry: (id: number) => Entry, compare: (id: number, a: T, b: T) => string[]): Change[] {
  const added = Object.keys(after).filter((id) => !(id in before));
  const removed = Object.keys(before).filter((id) => !(id in after));
  return [
    ...added.map((id) => ({ key: id, kind: "added" as const, ...entry(Number(id)), lines: [] })),
    ...removed.map((id) => ({ key: id, kind: "removed" as const, ...entry(Number(id)), lines: [] })),
    ...Object.keys(after).flatMap((id) => {
      if (!(id in before)) return [];
      const lines = compare(Number(id), before[id], after[id]);
      return lines.length ? [{ key: id, kind: "changed" as const, ...entry(Number(id)), lines }] : [];
    }),
  ];
}

function diffIds(prefix: string, before: number[], after: number[], entry: (id: number) => Entry): Change[] {
  const asRecord = (ids: number[]) => Object.fromEntries(ids.map((id) => [id, true]));
  return diffRecords(asRecord(before), asRecord(after), entry, () => []).map((c) => ({ ...c, key: `${prefix}-${c.key}` }));
}

function characterEntry(pack: Pack, id: number): Entry {
  const c = pack.character(id);
  return { name: c.fullName, detail: null, icon: c.headIcon };
}

function diffProfile(before: ProfileState, after: ProfileState): Change[] {
  const lines = [
    ...step("Name", before.Name ?? "", after.Name ?? ""),
    ...step("Level", before.Level, after.Level),
    ...step("Achievements", before.Achievement, after.Achievement),
    ...step("Guild", before.Guild, after.Guild),
  ];
  return lines.length ? [{ key: "profile", kind: "changed", name: "Profile", detail: null, icon: null, lines }] : [];
}

function diffCharacter(pack: Pack, a: CharacterState, b: CharacterState) {
  return [
    ...step("Level", a.Level, b.Level),
    ...step("Rank", pack.rank(a.Quality).label, pack.rank(b.Quality).label),
  ];
}

function diffStats(pack: Pack, id: number, before: BuildSnapshotState, after: BuildSnapshotState): Change[] {
  const a = before.Character;
  const b = after.Character;
  const lines = [
    ...step("Power", a.Ability, b.Ability),
    ...step("Grade", pack.grade(id, a.Grade).label, pack.grade(id, b.Grade).label),
    ...step("Awakening", AWAKENING[a.LiberateLv] ?? a.LiberateLv, AWAKENING[b.LiberateLv] ?? b.LiberateLv),
  ];
  return lines.length ? [{ key: "stats", kind: "changed", ...characterEntry(pack, id), lines }] : [];
}

function diffTitle(pack: Pack, id: number, a: TitleState, b: TitleState) {
  return [
    ...(a.Quality !== b.Quality ? [b.Quality > a.Quality ? "Rarity went up" : "Rarity went down"] : []),
    ...(pack.collectible(id).showScore ? step("Score", a.Score, b.Score) : []),
  ];
}

function equipDetails(pack: Pack, a: EquipState, b: EquipState) {
  const harmony = (e: EquipState) => pack.harmony(e.TemplateId, e.Harmony)?.label ?? "None";
  const resonances = [...new Set([...a.Resonances, ...b.Resonances].map((r) => r.Slot))].sort().flatMap((slot) => {
    const label = (e: EquipState) => {
      const r = e.Resonances.find((x) => x.Slot === slot);
      return r ? pack.resonance(r.Type, r.TemplateId).name : "None";
    };
    return step(`Resonance ${slot}`, label(a), label(b));
  });
  return [
    ...step("Level", a.Level, b.Level),
    ...step("Overclock", a.Breakthrough, b.Breakthrough),
    ...step("Harmony", harmony(a), harmony(b)),
    ...resonances,
    ...step("Hypertuned slots", a.Hypertuned.length, b.Hypertuned.length),
  ];
}

function diffEquips(pack: Pack, before: EquipState[], after: EquipState[]): Change[] {
  const slotOf = (e: EquipState) => pack.equip(e.TemplateId).site ?? `id-${e.TemplateId}`;
  const label = (slot: string | number) => (slot === 0 ? "Weapon" : typeof slot === "number" ? `Memory slot ${slot}` : "Equipment");
  const a = new Map(before.map((e) => [slotOf(e), e]));
  const b = new Map(after.map((e) => [slotOf(e), e]));
  return [...new Set([...a.keys(), ...b.keys()])].flatMap((slot): Change[] => {
    const old = a.get(slot);
    const now = b.get(slot);
    const info = pack.equip((now ?? old)!.TemplateId);
    const base = { key: `equip-${slot}`, name: info.name, detail: label(slot), icon: info.icon };
    if (!old) return [{ ...base, kind: "added", lines: [] }];
    if (!now) return [{ ...base, kind: "removed", lines: [] }];
    if (old.TemplateId !== now.TemplateId) return [{ ...base, kind: "changed", lines: [`Replaced ${pack.equip(old.TemplateId).name}`] }];
    const lines = equipDetails(pack, old, now);
    return lines.length ? [{ ...base, kind: "changed", lines }] : [];
  });
}

function diffBuild(pack: Pack, id: number, before: BuildSnapshotState, after: BuildSnapshotState): Change[] {
  const cub = after.Partner ?? before.Partner;
  const cubInfo = cub ? pack.partner(cub.TemplateId) : null;
  const cubLines =
    before.Partner && after.Partner
      ? before.Partner.TemplateId !== after.Partner.TemplateId
        ? [`Replaced ${pack.partner(before.Partner.TemplateId)?.name ?? before.Partner.TemplateId}`]
        : [
            ...step("Level", before.Partner.Level, after.Partner.Level),
            ...step("Overclock", before.Partner.BreakThrough, after.Partner.BreakThrough),
            ...step("Rank", pack.rank(before.Partner.Quality).label, pack.rank(after.Partner.Quality).label),
          ]
      : [];
  const cubKind = !before.Partner ? "added" : !after.Partner ? "removed" : "changed";
  const cubChange: Change[] =
    cub && (cubKind !== "changed" || cubLines.length)
      ? [{ key: "cub", kind: cubKind, name: cubInfo?.name ?? String(cub.TemplateId), detail: "CUB", icon: cubInfo?.icon ?? null, lines: cubLines }]
      : [];
  const skills = [...new Set([...Object.keys(before.Skills), ...Object.keys(after.Skills)])].flatMap((id) =>
    step(pack.skill(Number(id)).name, before.Skills[id] ?? 0, after.Skills[id] ?? 0),
  );
  const skillChange: Change[] = skills.length ? [{ key: "skills", kind: "changed", name: "Skills", detail: null, icon: null, lines: skills }] : [];
  return [...diffStats(pack, id, before, after), ...diffEquips(pack, before.Equips, after.Equips), ...cubChange, ...skillChange];
}

export function changeGroups(sections: HistorySections, pack: Pack): ChangeGroup[] {
  const builds = Object.entries(sections).filter(([key]) => key.startsWith("build:")) as [string, Snapshot<BuildSnapshotState>[]][];
  const groups = [
    ...diffSnapshots("profile", "Profile", sections.profile, diffProfile),
    ...diffSnapshots("characters", "Characters", sections.characters, (a, b) =>
      diffRecords(a, b, (id) => characterEntry(pack, id), (_, x, y) => diffCharacter(pack, x, y)),
    ),
    ...builds.flatMap(([key, snapshots]) =>
      diffSnapshots(key, `Build of ${pack.character(Number(key.slice(6))).fullName}`, snapshots, (a, b) => diffBuild(pack, Number(key.slice(6)), a, b)),
    ),
    ...diffSnapshots("titles", "Collectibles", sections.titles, (a, b) =>
      diffRecords(
        a,
        b,
        (id) => ({ name: pack.collectible(id).name, detail: null, icon: pack.collectible(id).image }),
        (id, x, y) => diffTitle(pack, id, x, y),
      ),
    ),
    ...diffSnapshots("outfits", "Character outfits", sections.outfits, (a, b) => {
      const visible = (ids: number[]) => ids.filter((id) => !pack.outfit(id).generic);
      return [
        ...diffIds("outfit", visible(a.ids), visible(b.ids), (id) => pack.outfit(id)),
        ...diffIds("color", a.colors, b.colors, (id) => pack.outfitColor(id)),
      ];
    }),
    ...diffSnapshots("coatings", "Weapon coatings", sections.coatings, (a, b) => diffIds("coating", a.ids, b.ids, (id) => pack.coating(id))),
  ];
  return groups.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export function recordedSince(sections: HistorySections) {
  const firsts = Object.values(sections).flatMap((s) => (s?.[0] ? [s[0].at] : []));
  return firsts.sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
}
