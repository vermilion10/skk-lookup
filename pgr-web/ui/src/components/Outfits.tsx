import { useState } from "react";
import { api, type OutfitsResponse, type Visibility } from "@/lib/api";
import { usePack, type OutfitView } from "@/lib/pack";
import { GRID, Private, SectionFrame, Tile, useSection } from "@/components/Section";

export function Outfits({ server, uid, onSettled }: { server: string; uid: string; onSettled: () => void }) {
  const pack = usePack();
  const [showMissing, setShowMissing] = useState(false);
  const section = useSection((refresh, signal) => api.outfits(server, uid, refresh, signal), onSettled);

  return (
    <SectionFrame name="Outfits" section={section}>
      {(data) => {
        const anyVisible = data.outfitsVisibility === "everyone" || data.coatingsVisibility === "everyone";
        return (
          <div className="space-y-8">
            {pack.loaded && anyVisible ? (
              <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-primary" checked={showMissing} onChange={(e) => setShowMissing(e.target.checked)} />
                Show the ones they don't own
              </label>
            ) : null}
            <OutfitGroup
              title="Character outfits"
              what="character outfits"
              visibility={data.outfitsVisibility}
              items={pack.outfits(ownedOutfits(data))}
              showMissing={showMissing}
              countTotal={pack.loaded}
            />
            <OutfitGroup
              title="Weapon coatings"
              what="weapon coatings"
              visibility={data.coatingsVisibility}
              items={pack.coatings(new Set(data.coatings))}
              showMissing={showMissing}
              countTotal={pack.loaded}
            />
          </div>
        );
      }}
    </SectionFrame>
  );
}

export function ownedOutfits(data: OutfitsResponse) {
  return { ids: new Set(data.outfits), colors: new Set(Object.values(data.outfitColors ?? {}).flat()) };
}

function OutfitGroup({
  title,
  what,
  visibility,
  items,
  showMissing,
  countTotal,
}: {
  title: string;
  what: string;
  visibility: Visibility;
  items: OutfitView[];
  showMissing: boolean;
  countTotal: boolean;
}) {
  const owned = items.filter((i) => i.owned);
  const shown = showMissing ? [...owned, ...items.filter((i) => !i.owned)] : owned;
  const rate = items.length ? ((owned.length / items.length) * 100).toFixed(1) : "0";

  return (
    <div>
      <h2 className="mb-3 text-sm font-semibold">
        {title}
        {visibility === "everyone" ? (
          <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">
            {countTotal ? `${owned.length} of ${items.length} (${rate}%)` : owned.length}
          </span>
        ) : null}
      </h2>
      {visibility !== "everyone" ? (
        <Private what={what} visibility={visibility} />
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">None owned.</p>
      ) : (
        <ul className={GRID}>
          {shown.map((i) => (
            <Tile key={i.id} image={i.icon} quality={i.quality} name={i.name} detail={i.detail} missing={!i.owned} note={i.owned ? null : "Not owned"} />
          ))}
        </ul>
      )}
    </div>
  );
}
