import type { SelectHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "h-9 rounded-md border border-input bg-card px-3 pr-8 text-sm disabled:opacity-50",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}
