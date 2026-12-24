export type ServerInfo = { name: string; loginServer: string };

export type ServersResponse = {
  servers: ServerInfo[];
  defaultServer: string | null;
  accountConfigured: boolean;
  configPath: string;
  packAvailable: boolean;
  packPath: string;
};

export type SessionStatus = {
  loginServer: string;
  name: string | null;
  connected: boolean;
  connectedAt: string | null;
  lastUsed: string | null;
};

export type HeadInfo = { HeadFashionId?: number; HeadFashionType?: number };

export type PlayerDetail = {
  Id: number;
  Level: number;
  Name: string;
  Sign?: string;
  Birthday?: { Mon?: number; Day?: number } | null;
  CurrHeadPortraitId?: number;
  CurrHeadFrameId?: number;
  Likes?: number;
  AchievementDetail?: { Achievement?: number; TotalAchievement?: number } | null;
  AssistCharacterDetail?: { Id?: number; Level?: number; Quality?: number; CharacterHeadInfo?: HeadInfo } | null;
  GatherIds?: number[];
  LastLoginTime?: number;
  MedalInfos?: { Id?: number; Time?: number }[];
  GuildDetail?: { GuildId?: number; GuildRankLevel?: number; GuildName?: string } | null;
  CurrentWearNameplate?: number;
  BabelTowerTitleInfo?: { Id?: number; Score?: number } | null;
  [key: string]: unknown;
};

export type CharacterShow = {
  Id: number;
  Level?: number;
  Quality?: number;
  Grade?: number;
  Ability?: number;
  LiberateLv?: number;
  FashionId?: number;
  [key: string]: unknown;
};

export type PlayerResponse = {
  server: string;
  uid: number;
  fetchedAt: string;
  cached: boolean;
  player: PlayerDetail;
  characters: CharacterShow[];
  charactersCode: number;
  charactersMessage: string | null;
};

export type Skill = { Id: number; Level: number };

export type Resonance = { Slot: number; Type: number; TemplateId: number; CharacterId?: number };

export type PartnerSkill = { Id: number; Level?: number; IsWear?: boolean; Type?: number };

export type Partner = {
  TemplateId?: number;
  Level?: number;
  BreakThrough?: number;
  Quality?: number;
  StarSchedule?: number;
  SkillList?: PartnerSkill[] | null;
  [key: string]: unknown;
};

export type Equip = {
  Id?: number;
  TemplateId: number;
  Level?: number;
  Breakthrough?: number;
  ResonanceInfo?: Resonance[] | null;
  AwakeSlotList?: number[] | null;
  WeaponOverrunData?: { Level?: number; ActiveSuits?: unknown[]; ChoseSuit?: number } | null;
  [key: string]: unknown;
};

export type CharacterBuild = {
  CharacterData?: {
    Id?: number;
    Level?: number;
    Quality?: number;
    Star?: number;
    Grade?: number;
    Ability?: number;
    LiberateLv?: number;
    FashionId?: number;
    TrustLv?: number;
    SkillList?: Skill[];
    EnhanceSkillList?: Skill[];
    [key: string]: unknown;
  } | null;
  EquipData?: Equip[] | null;
  PartnerData?: Partner | null;
  [key: string]: unknown;
};

export type BuildResponse = {
  server: string;
  uid: number;
  characterId: number;
  fetchedAt: string;
  cached: boolean;
  build: CharacterBuild;
};

export type Visibility = "everyone" | "friends" | "hidden";

type SectionResponse = { server: string; uid: number; fetchedAt: string; cached: boolean };

export type CollectionResponse = SectionResponse & {
  visibility: Visibility;
  titles: { Id: number; Quality?: number; Score?: number; Time?: number }[];
};

export type OutfitsResponse = SectionResponse & {
  outfitsVisibility: Visibility;
  outfits: number[];
  outfitColors: Record<string, number[]> | null;
  coatingsVisibility: Visibility;
  coatings: number[];
};

export type Snapshot<T> = { at: string; seen: string; state: T };

export type ProfileState = { Name: string | null; Level: number; Achievement: number; Guild: string };
export type CharacterState = { Level: number; Quality: number };
export type TitleState = { Quality: number; Score: number };
export type EquipState = {
  TemplateId: number;
  Level: number;
  Breakthrough: number;
  Harmony: number;
  Resonances: { Slot: number; Type: number; TemplateId: number }[];
  Hypertuned: number[];
};
export type BuildSnapshotState = {
  Character: { Grade: number; LiberateLv: number; Ability: number };
  Equips: EquipState[];
  Partner: { TemplateId: number; Level: number; BreakThrough: number; Quality: number } | null;
  Skills: Record<string, number>;
};

export type HistorySections = {
  profile?: Snapshot<ProfileState>[];
  characters?: Snapshot<Record<string, CharacterState>>[];
  titles?: Snapshot<Record<string, TitleState>>[];
  outfits?: Snapshot<{ ids: number[]; colors: number[] }>[];
  coatings?: Snapshot<{ ids: number[] }>[];
  [build: `build:${number}`]: Snapshot<BuildSnapshotState>[] | undefined;
};

export type HistoryResponse = { server: string; uid: number; name: string | null; favourite: boolean; sections: HistorySections };

export type Favourite = { server: string; uid: number; name: string | null; lastChecked: string | null };

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: number) {
    super(message);
  }
}

async function get<T>(url: string, signal?: AbortSignal, method = "GET"): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { signal, method });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError("pgr-web is not reachable. Is it still running?", 0);
  }

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(body?.error ?? `request failed with status ${response.status}`, response.status, body?.code);
  }

  return body as T;
}

export const api = {
  servers: () => get<ServersResponse>("/api/servers"),
  status: () => get<SessionStatus[]>("/api/status"),
  player: (server: string, uid: string, refresh: boolean, signal?: AbortSignal) =>
    get<PlayerResponse>(`/api/${encodeURIComponent(server)}/players/${uid}${refresh ? "?refresh=true" : ""}`, signal),
  collection: (server: string, uid: string, refresh: boolean, signal?: AbortSignal) =>
    get<CollectionResponse>(`/api/${encodeURIComponent(server)}/players/${uid}/collection${refresh ? "?refresh=true" : ""}`, signal),
  outfits: (server: string, uid: string, refresh: boolean, signal?: AbortSignal) =>
    get<OutfitsResponse>(`/api/${encodeURIComponent(server)}/players/${uid}/outfits${refresh ? "?refresh=true" : ""}`, signal),
  favourites: () => get<Favourite[]>("/api/favourites"),
  setFavourite: (server: string, uid: string, favourite: boolean) =>
    get<{ favourite: boolean }>(`/api/${encodeURIComponent(server)}/players/${uid}/favourite`, undefined, favourite ? "PUT" : "DELETE"),
  history: (server: string, uid: string, signal?: AbortSignal) =>
    get<HistoryResponse>(`/api/${encodeURIComponent(server)}/players/${uid}/history`, signal),
  clearHistory: (server: string, uid: string) =>
    get<HistoryResponse>(`/api/${encodeURIComponent(server)}/players/${uid}/history`, undefined, "DELETE"),
  build: (server: string, uid: string, characterId: number, refresh: boolean, signal?: AbortSignal) =>
    get<BuildResponse>(
      `/api/${encodeURIComponent(server)}/players/${uid}/characters/${characterId}${refresh ? "?refresh=true" : ""}`,
      signal,
    ),
};
