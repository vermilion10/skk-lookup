import { useEffect, useRef } from "react";

const DOCK_OFFSET = 32;

export const PANE_SCROLL = "lg:min-h-0 lg:overflow-y-hidden lg:group-data-docked:overflow-y-auto lg:[scrollbar-gutter:stable] lg:[scrollbar-color:var(--color-muted-foreground)_transparent] lg:[scrollbar-width:thin]";

export function SplitPanes({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const update = () => node.toggleAttribute("data-docked", node.getBoundingClientRect().top <= DOCK_OFFSET);
    update();
    const resize = new ResizeObserver(update);
    resize.observe(document.body);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      resize.disconnect();
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <div
      ref={ref}
      className="group mt-6 grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:min-h-[calc(100dvh-6rem)] lg:items-start lg:[&>section]:flex lg:[&>section]:max-h-[calc(100dvh-6rem)] lg:[&>section]:flex-col"
    >
      {children}
    </div>
  );
}
