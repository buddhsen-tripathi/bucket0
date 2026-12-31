import { cn } from "@/lib/shared/utils";
import lilac from "./brush/lilac.webp";
import lilacSm from "./brush/lilac-sm.webp";
import night from "./brush/night.webp";
import nightSm from "./brush/night-sm.webp";
import stone from "./brush/stone.webp";
import stoneSm from "./brush/stone-sm.webp";

// Tone colours are the --brush-<tone>-* variables in web/app.css; the base colour shows until the texture loads.
export type BrushTone = "lilac" | "night" | "stone";

/**
 * Pre-rendered WebP textures: dry brush strokes, a soft wash and grain. They were rendered once from the SVG
 * turbulence filters this panel used to draw live (see 73ef534), which froze scrolling on phones. Phones get an
 * 800px version; the panels are at most a third of their pixels wide there.
 */
const TEXTURES: Record<BrushTone, { lg: string; sm: string }> = {
  lilac: { lg: lilac, sm: lilacSm },
  night: { lg: night, sm: nightSm },
  stone: { lg: stone, sm: stoneSm },
};

/** A panel painted with dry brush strokes. */
export function BrushPanel({
  tone = "lilac",
  className,
  children,
}: {
  tone?: BrushTone;
  className?: string;
  children?: React.ReactNode;
}) {
  const texture = TEXTURES[tone];
  return (
    <div className={cn("relative isolate overflow-hidden", className)} style={{ backgroundColor: `var(--brush-${tone}-base)` }}>
      <picture>
        <source media="(max-width: 767px)" srcSet={texture.sm} />
        <img
          src={texture.lg}
          alt=""
          aria-hidden
          loading="lazy"
          decoding="async"
          className="absolute inset-0 -z-10 size-full object-cover"
        />
      </picture>
      {children}
    </div>
  );
}
