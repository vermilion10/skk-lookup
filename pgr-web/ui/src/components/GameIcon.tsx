import { useState } from "react";
import { cn } from "@/lib/utils";

export function GameIcon({ src, alt, className }: { src: string | null; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return <span aria-hidden="true" className={cn("inline-block shrink-0 rounded-md bg-muted", className)} />;
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={cn("shrink-0 rounded-md bg-muted object-cover", className)}
    />
  );
}
