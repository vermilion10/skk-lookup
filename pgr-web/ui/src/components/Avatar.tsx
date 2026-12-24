import { GameIcon } from "@/components/GameIcon";

type Picture = { name: string; icon: string | null } | null;

const FRAME_SCALE = 1.42;

export function Avatar({ portrait, frame }: { portrait: Picture; frame: Picture }) {
  const label = [portrait && `Portrait: ${portrait.name}`, frame?.name].filter(Boolean).join(", ");
  return (
    <div className="relative m-1.5 size-20 shrink-0" title={label || undefined}>
      <GameIcon key={portrait?.icon} src={portrait?.icon ?? null} alt={label} className="size-full rounded-full" />
      {frame?.icon ? (
        <img
          src={frame.icon}
          alt=""
          className="pointer-events-none absolute top-1/2 left-1/2 max-w-none -translate-x-1/2 -translate-y-1/2"
          style={{ width: `${FRAME_SCALE * 100}%`, height: `${FRAME_SCALE * 100}%` }}
        />
      ) : null}
    </div>
  );
}
