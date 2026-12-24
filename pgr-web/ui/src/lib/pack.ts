import { createContext, useContext } from "react";

type Icon = string | null;

export type PackData = {
  builtAt: string;
  elements: Record<string, { name: string; icon: Icon }>;
  ranks: Record<string, { label: string; icon: Icon }>;
  characters: Record<
    string,
    {
      name: string;
      tradeName: string;
      element: number | null;
      defaultFashionId: number | null;
      code: string;
      grades?: Record<string, { name: string; icon: Icon }>;
    }
  >;
  fashions: Record<
    string,
    {
      characterId: number | null;
      name: string;
      headIcon: Icon;
      portrait: Icon;
      icon?: Icon;
      quality?: number | null;
      from?: string | null;
      colorId?: number;
    }
  >;
  weaponCoatings?: Record<
    string,
    { name: string; description: string; quality: number | null; icon: Icon; from?: string | null; until?: string | null }
  >;
  equips: Record<
    string,
    { name: string; type: number | null; site: number | null; star: number | null; suitId: number | null; icon: Icon }
  >;
  suits: Record<string, { name: string; icon: Icon; bonuses: { pieces: number; text: string }[] }>;
  partners: Record<string, { name: string; description: string; icon: Icon; stars?: Record<string, number[]> }>;
  partnerSkills?: Record<string, { name: string; icon: Icon }>;
  harmony?: Record<string, { level: number; label: string; text: string }[]>;
  resonances?: Record<string, Record<string, { name: string; description: string; icon: Icon }>>;
  portraits: Record<string, { name: string; type: number | null; icon: Icon }>;
  medals: Record<string, { name: string; icon: Icon }>;
  nameplates?: Record<string, { name: string; description: string; text: string | null; outline: string | null; icon: Icon }>;
  titles?: Record<
    string,
    { name: string; icon: Icon; image?: Icon; description?: string; priority?: number | null; showScore?: boolean }
  >;
  skills: Record<string, { name: string; icon: Icon; group?: number; order?: number }>;
  skillGroups?: Record<string, { name: string }>;
};

export type NameplateView = {
  name: string;
  description: string;
  text: string | null;
  outline: string | null;
  icon: string | null;
};

export type OutfitView = {
  id: number;
  name: string;
  detail: string | null;
  quality: number | null;
  icon: string | null;
  owned: boolean;
};

const GENERIC_OUTFIT_QUALITY = 2;

function isAvailable(from: string | null | undefined, until?: string | null) {
  const now = Date.now();
  return (!from || Date.parse(from) <= now) && (!until || Date.parse(until) >= now);
}

function unknownOutfits(ids: Set<number>, known: Record<string, unknown>): OutfitView[] {
  return [...ids]
    .filter((id) => !known[id])
    .map((id) => ({ id, name: String(id), detail: null, quality: null, icon: null, owned: true }));
}

export type CharacterView = {
  name: string;
  fullName: string;
  headIcon: string | null;
  portrait: string | null;
  element: { name: string; icon: string | null } | null;
};

export class Pack {
  private readonly version: string;

  constructor(readonly data: PackData | null) {
    this.version = data?.builtAt ? encodeURIComponent(data.builtAt) : "";
  }

  private url(icon: Icon | undefined) {
    return icon ? `/pack/${icon}?v=${this.version}` : null;
  }

  get loaded() {
    return this.data !== null;
  }

  character(id: number | undefined, fashionId?: number | null): CharacterView {
    const fallback = { name: String(id ?? "–"), fullName: String(id ?? "–"), headIcon: null, portrait: null, element: null };
    const c = id != null ? this.data?.characters[id] : undefined;
    if (!c) return fallback;
    const fashion = this.data?.fashions[fashionId || c.defaultFashionId || ""] ?? this.data?.fashions[c.defaultFashionId ?? ""];
    const element = c.element != null ? this.data?.elements[c.element] : undefined;
    return {
      name: c.name,
      fullName: c.tradeName ? `${c.name}: ${c.tradeName}` : c.name,
      headIcon: this.url(fashion?.headIcon),
      portrait: this.url(fashion?.portrait),
      element: element ? { name: element.name, icon: this.url(element.icon) } : null,
    };
  }

  rank(quality: number | undefined) {
    const r = quality != null ? this.data?.ranks[quality] : undefined;
    return { label: r?.label ?? (quality != null ? String(quality) : "–"), icon: this.url(r?.icon) };
  }

  grade(characterId: number | undefined, grade: number | undefined) {
    const g = characterId != null && grade != null ? this.data?.characters[characterId]?.grades?.[grade] : undefined;
    return { label: g?.name ?? (grade != null ? String(grade) : "–"), icon: this.url(g?.icon) };
  }

  equip(templateId: number) {
    const e = this.data?.equips[templateId];
    return e ? { ...e, icon: this.url(e.icon), known: true } : { name: String(templateId), type: null, site: null, star: null, suitId: null, icon: null, known: false };
  }

  suit(id: number | null | undefined) {
    const s = id ? this.data?.suits[id] : undefined;
    return s ? { ...s, icon: this.url(s.icon) } : null;
  }

  resonance(type: number, templateId: number) {
    const r = this.data?.resonances?.[type]?.[templateId];
    return { name: r?.name || `Resonance ${templateId}`, description: r?.description ?? "", icon: this.url(r?.icon), known: !!r };
  }

  harmony(templateId: number, level: number | undefined) {
    if (!level) return null;
    const reached = (this.data?.harmony?.[templateId] ?? []).filter((h) => h.level <= level);
    return { label: reached.at(-1)?.label ?? String(level), effects: reached.filter((h) => h.level > 1) };
  }

  partner(id: number | undefined) {
    const p = id != null ? this.data?.partners[id] : undefined;
    return p ? { ...p, icon: this.url(p.icon) } : null;
  }

  partnerSkill(id: number) {
    const s = this.data?.partnerSkills?.[id];
    return { name: s?.name ?? String(id), icon: this.url(s?.icon), known: !!s };
  }

  portrait(id: number | undefined) {
    const p = id ? this.data?.portraits[id] : undefined;
    return p ? { name: p.name, icon: this.url(p.icon) } : null;
  }

  nameplate(id: number | undefined): NameplateView | null {
    const n = id ? this.data?.nameplates?.[id] : undefined;
    return n ? { ...n, icon: this.url(n.icon) } : null;
  }

  title(id: number | undefined) {
    const t = id ? this.data?.titles?.[id] : undefined;
    return t ? { name: t.name, icon: this.url(t.icon) } : null;
  }

  collectible(id: number) {
    const t = this.data?.titles?.[id];
    return {
      name: t?.name ?? String(id),
      description: t?.description ?? "",
      image: this.url(t?.image ?? t?.icon),
      priority: t?.priority ?? null,
      showScore: t?.showScore ?? false,
    };
  }

  outfits(owned: { ids: Set<number>; colors: Set<number> }): OutfitView[] {
    const fashions = this.data?.fashions ?? {};
    const known = Object.entries(fashions)
      .map(([key, f]) => ({ id: Number(key), f, owned: f.colorId ? owned.colors.has(f.colorId) : owned.ids.has(Number(key)) }))
      .filter(({ f, owned }) => (f.quality ?? 0) > GENERIC_OUTFIT_QUALITY && (owned || isAvailable(f.from)))
      .sort((a, b) => (b.f.quality ?? 0) - (a.f.quality ?? 0) || (b.f.characterId ?? 0) - (a.f.characterId ?? 0) || b.id - a.id)
      .map(({ id, f, owned }) => ({
        id,
        name: f.name,
        detail: f.characterId ? this.character(f.characterId).fullName : null,
        quality: f.quality ?? null,
        icon: this.url(f.icon),
        owned,
      }));
    return [...known, ...unknownOutfits(owned.ids, fashions)];
  }

  coatings(owned: Set<number>): OutfitView[] {
    const coatings = this.data?.weaponCoatings ?? {};
    const known = Object.entries(coatings)
      .map(([key, c]) => ({ id: Number(key), c, owned: owned.has(Number(key)) }))
      .filter(({ c, owned }) => owned || isAvailable(c.from, c.until))
      .sort((a, b) => (b.c.quality ?? 0) - (a.c.quality ?? 0) || b.id - a.id)
      .map(({ id, c, owned }) => ({ id, name: c.name, detail: c.description || null, quality: c.quality, icon: this.url(c.icon), owned }));
    return [...known, ...unknownOutfits(owned, coatings)];
  }

  outfit(id: number) {
    const f = this.data?.fashions[id];
    return {
      name: f?.name ?? String(id),
      detail: f?.characterId ? this.character(f.characterId).fullName : null,
      icon: this.url(f?.icon),
      generic: f?.quality != null && f.quality <= GENERIC_OUTFIT_QUALITY,
    };
  }

  outfitColor(colorId: number) {
    const id = Object.entries(this.data?.fashions ?? {}).find(([, f]) => f.colorId === colorId)?.[0];
    return this.outfit(Number(id ?? colorId));
  }

  coating(id: number) {
    const c = this.data?.weaponCoatings?.[id];
    return { name: c?.name ?? String(id), detail: c?.description || null, icon: this.url(c?.icon) };
  }

  medal(id: number | undefined) {
    const m = id != null ? this.data?.medals[id] : undefined;
    return m ? { name: m.name, icon: this.url(m.icon) } : null;
  }

  skill(id: number) {
    const s = this.data?.skills[id];
    return { name: s?.name ?? String(id), icon: this.url(s?.icon), known: !!s, group: s?.group ?? null, order: s?.order ?? 0 };
  }

  skillGroup(group: number) {
    return this.data?.skillGroups?.[group]?.name ?? "Other skills";
  }
}

export const PackContext = createContext(new Pack(null));

export function usePack() {
  return useContext(PackContext);
}

export async function loadPack(): Promise<Pack> {
  try {
    const response = await fetch("/pack/data.json", { cache: "no-cache" });
    if (!response.ok) return new Pack(null);
    return new Pack((await response.json()) as PackData);
  } catch {
    return new Pack(null);
  }
}
