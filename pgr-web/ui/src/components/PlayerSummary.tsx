import type { PlayerResponse } from "@/lib/api";
import { formatAgo, formatNumber, formatUnix } from "@/lib/format";
import { usePack } from "@/lib/pack";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/Avatar";
import { GameIcon } from "@/components/GameIcon";
import { Nameplate } from "@/components/Nameplate";
import { RawJson } from "@/components/RawJson";

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium break-words tabular-nums">{children}</dd>
    </div>
  );
}

export function PlayerSummary({
  data,
  onRefresh,
  refreshing,
  favourite,
  onFavourite,
}: {
  data: PlayerResponse;
  onRefresh: () => void;
  refreshing: boolean;
  favourite: boolean;
  onFavourite: () => void;
}) {
  const pack = usePack();
  const p = data.player;
  const portrait = pack.portrait(p.CurrHeadPortraitId);
  const frame = pack.portrait(p.CurrHeadFrameId);
  const nameplate = pack.nameplate(p.CurrentWearNameplate);
  const towerTitle = pack.title(p.BabelTowerTitleInfo?.Id);
  const medals = (p.MedalInfos ?? []).map((m) => pack.medal(m.Id)).filter((m) => m !== null);
  const achievements = p.AchievementDetail;
  const assist = p.AssistCharacterDetail;
  const guild = p.GuildDetail?.GuildId ? p.GuildDetail.GuildName || `Guild ${p.GuildDetail.GuildId}` : "None";

  return (
    <section aria-labelledby="player-name" className="border-b pb-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-4">
          {pack.loaded ? <Avatar portrait={portrait} frame={frame} /> : null}
          <div className="min-w-0">
            <h1 id="player-name" className="text-2xl font-semibold tracking-tight">
              {p.Name}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground tabular-nums">
              Lv. {p.Level} · UID {p.Id} · {data.server.toUpperCase()}
            </p>
            {nameplate || towerTitle ? (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                {nameplate ? <Nameplate plate={nameplate} /> : null}
                {towerTitle ? (
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium tabular-nums" title={towerTitle.name}>
                    {towerTitle.icon ? <img src={towerTitle.icon} alt={towerTitle.name} className="size-8 object-contain" /> : towerTitle.name}
                    {formatNumber(p.BabelTowerTitleInfo?.Score ?? 0)}
                  </span>
                ) : null}
              </div>
            ) : null}
            {p.Sign ? <p className="mt-3 max-w-prose text-sm">{p.Sign}</p> : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span>
            {data.cached ? "Cached" : "Fetched"} {formatAgo(data.fetchedAt)}
          </span>
          <Button variant="outline" size="sm" onClick={onRefresh} disabled={refreshing}>
            {refreshing ? "Refreshing…" : "Refresh"}
          </Button>
          <Button variant="outline" size="sm" className="text-foreground" onClick={onFavourite}>
            {favourite ? "Remove from favourites" : "Add to favourites"}
          </Button>
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
        <Fact label="Achievements">
          {achievements ? `${formatNumber(achievements.Achievement)} / ${formatNumber(achievements.TotalAchievement)}` : "–"}
        </Fact>
        <Fact label="Likes">{formatNumber(p.Likes)}</Fact>
        <Fact label="Guild">{guild}</Fact>
        <Fact label="Medals">
          {medals.length ? (
            <span className="flex flex-wrap gap-1">
              {medals.map((m) => (
                <img key={m!.name} src={m!.icon ?? undefined} alt={m!.name} title={m!.name} className="size-6 object-contain" />
              ))}
            </span>
          ) : (
            formatNumber(p.MedalInfos?.length ?? 0)
          )}
        </Fact>
        <Fact label="Support character">
          {assist?.Id ? (
            <span className="flex items-center gap-2">
              {pack.loaded ? (
                <GameIcon src={pack.character(assist.Id, assist.CharacterHeadInfo?.HeadFashionId).headIcon} alt="" className="size-7 rounded-full" />
              ) : null}
              {pack.character(assist.Id).fullName} · Lv. {assist.Level ?? "–"}
            </span>
          ) : (
            "None"
          )}
        </Fact>
        <Fact label="Last login">{formatUnix(p.LastLoginTime)}</Fact>
      </dl>

      <div className="mt-4">
        <RawJson value={p} label="Raw profile reply" />
      </div>
    </section>
  );
}
