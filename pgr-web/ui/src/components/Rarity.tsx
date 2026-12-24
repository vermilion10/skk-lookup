export const RARITY = ["", "var(--rarity-1)", "var(--rarity-2)", "var(--rarity-3)", "var(--rarity-4)", "var(--rarity-5)", "var(--rarity-6)"];

export function Stars({ count }: { count: number | null }) {
  if (!count) return null;
  return (
    <span className="shrink-0 text-xs font-semibold tabular-nums" style={{ color: RARITY[count] }} aria-label={`${count} star`}>
      {count}★
    </span>
  );
}
