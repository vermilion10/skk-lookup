import { useRef, useState } from "react";
import { cn } from "@/lib/utils";

export type ProfileTab = { id: string; label: string; content: React.ReactNode; keepMounted?: boolean };

export function ProfileTabs({ tabs }: { tabs: ProfileTab[] }) {
  const [active, setActive] = useState(tabs[0].id);
  const buttons = useRef(new Map<string, HTMLButtonElement>());

  const move = (event: React.KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length];
    setActive(next.id);
    buttons.current.get(next.id)?.focus();
  };

  return (
    <>
      <div role="tablist" aria-label="Profile sections" className="mt-4 flex overflow-x-auto sm:gap-1 overflow-y-hidden shadow-[inset_0_-1px_0_var(--color-border)]">
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(node) => {
              if (node) buttons.current.set(tab.id, node);
              else buttons.current.delete(tab.id);
            }}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={tab.id === active}
            aria-controls={`panel-${tab.id}`}
            tabIndex={tab.id === active ? 0 : -1}
            onClick={() => setActive(tab.id)}
            onKeyDown={(event) => move(event, index)}
            className={cn(
              "cursor-pointer border-b-2 border-transparent px-1.5 py-2.5 sm:px-3 text-sm text-muted-foreground hover:text-foreground",
              tab.id === active && "border-primary font-medium text-foreground",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <div key={tab.id} role="tabpanel" id={`panel-${tab.id}`} aria-labelledby={`tab-${tab.id}`} hidden={tab.id !== active}>
          {tab.id === active || tab.keepMounted ? tab.content : null}
        </div>
      ))}
    </>
  );
}
