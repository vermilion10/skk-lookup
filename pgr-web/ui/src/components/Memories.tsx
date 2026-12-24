import type { Equip } from "@/lib/api";
import type { Pack } from "@/lib/pack";
import { EquipTags, RarityIcon, Resonances } from "@/components/Equipment";
import { Stars } from "@/components/Rarity";
import { stripTags } from "@/lib/format";

const SLOTS = [1, 2, 3, 4, 5, 6];
const HARMONY_PIECES = 2;

export function Memories({ memories, harmonySuit, characterId, pack }: { memories: Equip[]; harmonySuit: number; characterId: number; pack: Pack }) {
  const bySlot = new Map(memories.map((m) => [pack.equip(m.TemplateId).site, m]));

  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">Memories</h3>
      <ul className="grid gap-2 lg:grid-cols-2">
        {SLOTS.map((slot) => {
          const memory = bySlot.get(slot);
          return memory ? (
            <MemoryCard key={slot} slot={slot} memory={memory} characterId={characterId} pack={pack} />
          ) : (
            <li key={slot} className="flex items-center rounded-md border border-dashed p-3 text-sm text-muted-foreground">
              Slot {slot} is empty
            </li>
          );
        })}
      </ul>
      <SetBonuses memories={memories} harmonySuit={harmonySuit} pack={pack} />
    </section>
  );
}

function MemoryCard({ slot, memory, characterId, pack }: { slot: number; memory: Equip; characterId: number; pack: Pack }) {
  const info = pack.equip(memory.TemplateId);
  return (
    <li className="min-w-0 rounded-md border p-3">
      <div className="flex items-start gap-3">
        <RarityIcon src={info.icon} star={info.star} className="size-12" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate font-medium" title={info.name}>
              {info.name}
            </span>
            <Stars count={info.star} />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground tabular-nums">Slot {slot}</span>
            <EquipTags equip={memory} pack={pack} />
          </div>
        </div>
      </div>
      <Resonances equip={memory} characterId={characterId} pack={pack} />
    </li>
  );
}

function SetBonuses({ memories, harmonySuit, pack }: { memories: Equip[]; harmonySuit: number; pack: Pack }) {
  const worn = new Map<number, number>();
  for (const m of memories) {
    const suitId = pack.equip(m.TemplateId).suitId;
    if (suitId) worn.set(suitId, (worn.get(suitId) ?? 0) + 1);
  }
  if (harmonySuit && !worn.has(harmonySuit)) worn.set(harmonySuit, 0);

  const active = [...worn.entries()]
    .map(([id, count]) => {
      const boosted = id === harmonySuit;
      return { id, suit: pack.suit(id), count, boosted, pieces: count + (boosted ? HARMONY_PIECES : 0) };
    })
    .filter((s) => s.suit?.bonuses.some((b) => b.pieces <= s.pieces))
    .sort((a, b) => b.pieces - a.pieces);

  if (active.length === 0) return null;

  return (
    <div className="mt-3 space-y-3 rounded-md bg-muted p-3">
      {active.map(({ id, suit, count, boosted, pieces }) => (
        <div key={id} className="text-sm">
          <div className="flex items-center gap-2 font-medium">
            {suit!.icon ? <img src={suit!.icon} alt="" className="size-6 object-contain" /> : null}
            <span>
              {suit!.name}{" "}
              <span className="font-normal text-muted-foreground">
                {count} worn{boosted ? `, +${HARMONY_PIECES} from Harmony` : ""}
              </span>
            </span>
          </div>
          <ul className="mt-1 space-y-1 text-muted-foreground">
            {suit!.bonuses
              .filter((b) => b.pieces <= pieces)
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
