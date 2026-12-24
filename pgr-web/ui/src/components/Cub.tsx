import type { Partner, PartnerSkill } from "@/lib/api";
import type { Pack } from "@/lib/pack";
import { Badge } from "@/components/ui/badge";
import { GameIcon } from "@/components/GameIcon";

const MAIN_SKILL = 1;

export function Cub({ partner, pack }: { partner: Partner; pack: Pack }) {
  const info = pack.partner(partner.TemplateId);
  const rank = pack.rank(partner.Quality);
  const costs = info?.stars?.[partner.Quality ?? ""] ?? [];
  const nodes = costs.filter((cost) => (partner.StarSchedule ?? 0) >= cost).length;
  const equipped = (partner.SkillList ?? []).filter((s) => s.IsWear);
  const active = equipped.filter((s) => s.Type === MAIN_SKILL);
  const passive = equipped.filter((s) => s.Type !== MAIN_SKILL).sort((a, b) => a.Id - b.Id);

  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">CUB</h3>
      <div className="rounded-md border p-3">
        <div className="flex items-start gap-3">
          {pack.loaded ? <GameIcon key={info?.icon} src={info?.icon ?? null} alt="" className="size-14" /> : null}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className={info ? "font-medium" : "font-mono text-[13px]"}>{info?.name ?? partner.TemplateId ?? "–"}</span>
              {rank.icon ? <img src={rank.icon} alt="" className="size-6 object-contain" /> : null}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
              <Badge>Lv. {partner.Level ?? "–"}</Badge>
              <Badge>Rank {rank.label}</Badge>
              {partner.BreakThrough ? <Badge>Overclock {partner.BreakThrough}</Badge> : null}
              {costs.length ? (
                <Badge>
                  Evolution {nodes}/{costs.length}
                </Badge>
              ) : null}
            </div>
          </div>
        </div>
        <CubSkills title="Active skill" skills={active} pack={pack} />
        <CubSkills title="Passive skills" skills={passive} pack={pack} />
        {equipped.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No CUB skills equipped.</p> : null}
      </div>
    </section>
  );
}

function CubSkills({ title, skills, pack }: { title: string; skills: PartnerSkill[]; pack: Pack }) {
  if (skills.length === 0) return null;
  return (
    <div className="mt-3">
      <h4 className="mb-1.5 text-xs text-muted-foreground">{title}</h4>
      <ul className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
        {skills.map((s) => {
          const info = pack.partnerSkill(s.Id);
          return <SkillLine key={s.Id} icon={info.icon} name={info.name} known={info.known} level={s.Level} pack={pack} />;
        })}
      </ul>
    </div>
  );
}

export function SkillLine({ icon, name, known, level, pack }: { icon: string | null; name: string; known: boolean; level?: number; pack: Pack }) {
  return (
    <li className="flex items-center gap-2 text-sm">
      {pack.loaded ? <GameIcon key={icon} src={icon} alt="" className="size-7 bg-glyph" /> : null}
      <span className={known ? "min-w-0 flex-1 truncate" : "min-w-0 flex-1 truncate font-mono text-[13px]"} title={name}>
        {name}
      </span>
      <span className="shrink-0 text-muted-foreground tabular-nums">Lv. {level ?? "–"}</span>
    </li>
  );
}
