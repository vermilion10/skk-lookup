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
  fashions: Record<string, { characterId: number | null; name: string; headIcon: Icon; portrait: Icon }>;
  equips: Record<
    string,
    { name: string; type: number | null; site: number | null; star: number | null; suitId: number | null; icon: Icon }
  >;
  suits: Record<string, { name: string; icon: Icon; bonuses: { pieces: number; text: string }[] }>;
  partners: Record<string, { name: string; description: string; icon: Icon }>;
  portraits: Record<string, { name: string; type: number | null; icon: Icon }>;
  medals: Record<string, { name: string; icon: Icon }>;
  nameplates?: Record<string, { name: string; description: string; text: string | null; outline: string | null; icon: Icon }>;
  titles?: Record<string, { name: string; icon: Icon }>;
  skills: Record<string, { name: string; icon: Icon }>;
};

export type NameplateView = {
  name: string;
  description: string;
  text: string | null;
  outline: string | null;
  icon: string | null;
};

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

  partner(id: unknown) {
    const p = typeof id === "number" ? this.data?.partners[id] : undefined;
    return p ? { ...p, icon: this.url(p.icon) } : null;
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

  medal(id: number | undefined) {
    const m = id != null ? this.data?.medals[id] : undefined;
    return m ? { name: m.name, icon: this.url(m.icon) } : null;
  }

  skill(id: number) {
    const s = this.data?.skills[id];
    return { name: s?.name ?? String(id), icon: this.url(s?.icon), known: !!s };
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
