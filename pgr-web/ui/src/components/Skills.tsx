import type { Skill } from "@/lib/api";
import type { Pack } from "@/lib/pack";
import { SkillLine } from "@/components/Cub";

const UNGROUPED = 99;

export function Skills({ skills, pack }: { skills: Skill[]; pack: Pack }) {
  const groups = new Map<number, { skill: Skill; info: ReturnType<Pack["skill"]> }[]>();
  for (const skill of skills) {
    const info = pack.skill(skill.Id);
    const group = info.group ?? UNGROUPED;
    groups.set(group, [...(groups.get(group) ?? []), { skill, info }]);
  }
  const ordered = [...groups.entries()].sort(([a], [b]) => a - b);

  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">Skills</h3>
      {ordered.length === 0 ? <p className="text-sm text-muted-foreground">No skills in the reply.</p> : null}
      <div className="space-y-4">
        {ordered.map(([group, entries]) => (
          <div key={group}>
            {ordered.length > 1 || group !== UNGROUPED ? (
              <h4 className="mb-1.5 text-xs text-muted-foreground">{pack.skillGroup(group)}</h4>
            ) : null}
            <ul className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
              {entries
                .sort((a, b) => a.info.order - b.info.order || a.skill.Id - b.skill.Id)
                .map(({ skill, info }) => (
                  <SkillLine key={skill.Id} icon={info.icon} name={info.name} known={info.known} level={skill.Level} pack={pack} />
                ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
