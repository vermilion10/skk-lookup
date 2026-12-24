import type { Equip } from "@/lib/api";
import { stripTags } from "@/lib/format";
import type { Pack } from "@/lib/pack";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { GameIcon } from "@/components/GameIcon";
import { RARITY, Stars } from "@/components/Rarity";

export function RarityIcon({ src, star, className }: { src: string | null; star: number | null; className?: string }) {
  const color = star ? RARITY[star] : undefined;
  return (
    <span
      className={cn("inline-block shrink-0 overflow-hidden rounded-md border bg-muted", className)}
      style={color ? { borderColor: color, backgroundColor: `color-mix(in oklab, ${color} 18%, transparent)` } : undefined}
    >
      <GameIcon key={src} src={src} alt="" className="size-full rounded-none bg-transparent" />
    </span>
  );
}

export function EquipTags({ equip, pack }: { equip: Equip; pack: Pack }) {
  const harmony = pack.harmony(equip.TemplateId, equip.WeaponOverrunData?.Level);
  return (
    <>
      <Badge className="tabular-nums">Lv. {equip.Level ?? "–"}</Badge>
      {equip.Breakthrough ? <Badge className="tabular-nums">Overclock {equip.Breakthrough}</Badge> : null}
      {harmony ? <Badge className="tabular-nums">Harmony {harmony.label}</Badge> : null}
    </>
  );
}

export function Resonances({ equip, characterId, pack }: { equip: Equip; characterId: number; pack: Pack }) {
  const resonances = [...(equip.ResonanceInfo ?? [])].sort((a, b) => a.Slot - b.Slot);
  if (resonances.length === 0) return null;

  return (
    <ul className="mt-2.5 space-y-1.5">
      {resonances.map((r) => {
        const info = pack.resonance(r.Type, r.TemplateId);
        const bound = r.CharacterId && r.CharacterId !== characterId ? pack.character(r.CharacterId).fullName : null;
        const hypertuned = equip.AwakeSlotList?.includes(r.Slot);
        return (
          <li key={r.Slot} className="flex items-center gap-2 text-sm">
            <GameIcon key={info.icon} src={info.icon} alt="" className="size-7 bg-glyph" />
            <div className="min-w-0 flex-1 leading-snug">
              <div className={info.known ? "" : "font-mono text-[13px]"}>{info.name}</div>
              {info.description || hypertuned ? (
                <div className="text-xs text-muted-foreground">
                  {stripTags(info.description)}
                  {info.description && hypertuned ? " · " : null}
                  {hypertuned ? <span className="font-medium text-foreground">Hypertuned</span> : null}
                </div>
              ) : null}
              {bound ? <div className="text-xs text-muted-foreground">Bound to {bound}</div> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function countRepeats(values: string[]) {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()];
}

export function Weapon({ weapon, characterId, pack }: { weapon: Equip; characterId: number; pack: Pack }) {
  const info = pack.equip(weapon.TemplateId);
  const harmony = pack.harmony(weapon.TemplateId, weapon.WeaponOverrunData?.Level);
  const suit = harmony ? pack.suit(weapon.WeaponOverrunData?.ChoseSuit) : null;
  return (
    <div className="rounded-md border p-3">
      <div className="flex items-start gap-3">
        <RarityIcon src={info.icon} star={info.star} className="size-16" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 font-medium">{info.name}</span>
            <Stars count={info.star} />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            <EquipTags equip={weapon} pack={pack} />
          </div>
        </div>
      </div>
      <Resonances equip={weapon} characterId={characterId} pack={pack} />
      {harmony ? (
        <div className="mt-3 border-t pt-3 text-sm">
          <div className="flex items-center gap-2">
            {suit?.icon ? <img src={suit.icon} alt="" className="size-6 object-contain" /> : null}
            <span>
              <span className="text-muted-foreground">Harmony set:</span> {suit?.name ?? "none chosen"}
            </span>
          </div>
          {harmony.effects.length ? (
            <ul className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
              {countRepeats(harmony.effects.map((e) => stripTags(e.text))).map(([text, count]) => (
                <li key={text}>
                  {text}
                  {count > 1 ? ` (×${count})` : ""}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
