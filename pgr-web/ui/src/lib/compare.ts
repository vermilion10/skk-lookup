import type { CharacterBuild, Equip } from "@/lib/api";
import { AWAKENING } from "@/lib/awakening";
import { formatNumber } from "@/lib/format";
import type { Pack } from "@/lib/pack";

export type CompareRow = { key: string; label: string; left: string[]; right: string[]; ahead: "left" | "right" | null };

const MEMORY_SLOTS = [1, 2, 3, 4, 5, 6];

function aheadOf(a: number | undefined, b: number | undefined): CompareRow["ahead"] {
  if (a == null || b == null || a === b) return null;
  return a > b ? "left" : "right";
}

function equipLines(equip: Equip | undefined, pack: Pack) {
  if (!equip) return [];
  const harmony = pack.harmony(equip.TemplateId, equip.WeaponOverrunData?.Level);
  const suit = harmony ? pack.suit(equip.WeaponOverrunData?.ChoseSuit) : null;
  const stats = [
    `Lv. ${equip.Level ?? "–"}`,
    equip.Breakthrough ? `Overclock ${equip.Breakthrough}` : null,
    harmony ? `Harmony ${harmony.label}${suit ? ` (${suit.name})` : ""}` : null,
  ];
  const resonances = [...(equip.ResonanceInfo ?? [])]
    .sort((a, b) => a.Slot - b.Slot)
    .map((r) => pack.resonance(r.Type, r.TemplateId).name + (equip.AwakeSlotList?.includes(r.Slot) ? " (Hypertuned)" : ""));
  return [pack.equip(equip.TemplateId).name, stats.filter(Boolean).join(", "), ...resonances];
}

function setLines(equips: Equip[], pack: Pack) {
  const counts = new Map<string, number>();
  for (const e of equips) {
    const info = pack.equip(e.TemplateId);
    const suit = info.site ? pack.suit(info.suitId) : null;
    if (suit) counts.set(suit.name, (counts.get(suit.name) ?? 0) + 1);
  }
  const text = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, count]) => `${count} × ${name}`);
  return text.length ? [text.join(", ")] : [];
}

function partnerLines(build: CharacterBuild, pack: Pack) {
  const p = build.PartnerData;
  if (!p?.TemplateId) return [];
  const overclock = p.BreakThrough ? `, Overclock ${p.BreakThrough}` : "";
  return [pack.partner(p.TemplateId)?.name ?? String(p.TemplateId), `Rank ${pack.rank(p.Quality).label}, Lv. ${p.Level ?? "–"}${overclock}`];
}

function skillLevels(build: CharacterBuild) {
  const c = build.CharacterData;
  return new Map([...(c?.SkillList ?? []), ...(c?.EnhanceSkillList ?? [])].map((s) => [s.Id, s.Level]));
}

export function buildRows(characterId: number, a: CharacterBuild, b: CharacterBuild, pack: Pack): CompareRow[] {
  const ca = a.CharacterData ?? {};
  const cb = b.CharacterData ?? {};
  const ea = a.EquipData ?? [];
  const eb = b.EquipData ?? [];
  const at = (equips: Equip[], site: number) => equips.find((e) => pack.equip(e.TemplateId).site === site);
  const awakening = (level: number | undefined) => [AWAKENING[level ?? 0] || String(level ?? "–")];

  const rows: CompareRow[] = [
    { key: "power", label: "Power", left: [formatNumber(ca.Ability)], right: [formatNumber(cb.Ability)], ahead: aheadOf(ca.Ability, cb.Ability) },
    {
      key: "grade",
      label: "Grade",
      left: [pack.grade(characterId, ca.Grade).label],
      right: [pack.grade(characterId, cb.Grade).label],
      ahead: aheadOf(ca.Grade, cb.Grade),
    },
    {
      key: "awakening",
      label: "Awakening",
      left: awakening(ca.LiberateLv),
      right: awakening(cb.LiberateLv),
      ahead: aheadOf(ca.LiberateLv, cb.LiberateLv),
    },
  ];

  if (pack.loaded) {
    rows.push(
      { key: "weapon", label: "Weapon", left: equipLines(at(ea, 0), pack), right: equipLines(at(eb, 0), pack), ahead: null },
      { key: "sets", label: "Memory sets", left: setLines(ea, pack), right: setLines(eb, pack), ahead: null },
      ...MEMORY_SLOTS.map((slot) => ({
        key: `memory-${slot}`,
        label: `Memory ${slot}`,
        left: equipLines(at(ea, slot), pack),
        right: equipLines(at(eb, slot), pack),
        ahead: null,
      })),
    );
  }

  rows.push({ key: "cub", label: "CUB", left: partnerLines(a, pack), right: partnerLines(b, pack), ahead: null });

  const sa = skillLevels(a);
  const sb = skillLevels(b);
  const differing = [...new Set([...sa.keys(), ...sb.keys()])]
    .filter((id) => sa.get(id) !== sb.get(id))
    .map((id) => ({ id, info: pack.skill(id) }))
    .sort((x, y) => (x.info.group ?? 99) - (y.info.group ?? 99) || x.info.order - y.info.order || x.id - y.id);
  const level = (value: number | undefined) => (value == null ? [] : [`Lv. ${value}`]);

  if (differing.length === 0) rows.push({ key: "skills", label: "Skills", left: ["Same levels"], right: ["Same levels"], ahead: null });
  for (const { id, info } of differing) {
    rows.push({ key: `skill-${id}`, label: info.name, left: level(sa.get(id)), right: level(sb.get(id)), ahead: aheadOf(sa.get(id) ?? 0, sb.get(id) ?? 0) });
  }
  return rows;
}
