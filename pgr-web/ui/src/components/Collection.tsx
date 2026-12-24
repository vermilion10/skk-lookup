import { api } from "@/lib/api";
import { formatNumber, stripTags } from "@/lib/format";
import { usePack } from "@/lib/pack";
import { GRID, Private, SectionFrame, Tile, useSection } from "@/components/Section";

export function Collection({ server, uid, onSettled }: { server: string; uid: string; onSettled: () => void }) {
  const pack = usePack();
  const section = useSection((refresh, signal) => api.collection(server, uid, refresh, signal), onSettled);

  return (
    <SectionFrame name="Collection" section={section}>
      {(data) => {
        if (data.visibility !== "everyone") return <Private what="collection" visibility={data.visibility} />;
        if (data.titles.length === 0) return <p className="text-sm text-muted-foreground">This player has no collectibles.</p>;

        const items = data.titles
          .map((item) => ({ item, info: pack.collectible(item.Id) }))
          .sort((a, b) => (a.info.priority ?? Infinity) - (b.info.priority ?? Infinity) || a.item.Id - b.item.Id);

        return (
          <>
            <h2 className="mb-3 text-sm font-semibold">
              Collectibles <span className="font-normal text-muted-foreground">{items.length}</span>
            </h2>
            <ul className={GRID}>
              {items.map(({ item, info }) => (
                <Tile
                  key={item.Id}
                  image={info.image}
                  quality={item.Quality ?? null}
                  name={info.name}
                  detail={info.showScore ? `Score ${formatNumber(item.Score)}` : null}
                  note={item.Time ? new Date(item.Time * 1000).toLocaleDateString(undefined, { dateStyle: "medium" }) : null}
                  title={stripTags(info.description) || undefined}
                />
              ))}
            </ul>
          </>
        );
      }}
    </SectionFrame>
  );
}
