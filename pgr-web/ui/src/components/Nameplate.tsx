import type { NameplateView } from "@/lib/pack";

export function Nameplate({ plate }: { plate: NameplateView }) {
  if (!plate.icon) {
    return <span className="text-sm font-medium">{plate.name}</span>;
  }

  return (
    <span className="relative inline-flex h-8 items-center" title={plate.description ? `${plate.name}: ${plate.description}` : plate.name}>
      <img src={plate.icon} alt={plate.text ? "" : plate.name} className="h-full w-auto" />
      {plate.text ? (
        <span
          className="absolute inset-y-0 right-1 left-[21%] flex items-center justify-center text-center text-xs leading-none font-semibold whitespace-nowrap text-white"
          style={{ WebkitTextStroke: `3px ${plate.outline ?? "#303030"}`, paintOrder: "stroke fill" }}
        >
          {plate.text}
        </span>
      ) : null}
    </span>
  );
}
