import type { CSSProperties } from "react";
import Link from "@/web/compat/link";
import { ArrowRightIcon } from "@/components/icons";
import lilac from "@/components/site/brush/lilac-sm.webp";
import type { Tool } from "./tool-config";

/** The brush texture is applied only on hover, so it is fetched the first time someone hovers a card. */
const texture = { "--texture": `url(${lilac})` } as CSSProperties;

/** One tool in a directory grid: icon, name and one line on what it does. */
export default function ToolCard({ tool }: { tool: Tool }) {
  const Icon = tool.icon;

  return (
    <Link
      href={`/tools/${tool.slug}`}
      style={texture}
      className="group flex h-full flex-col rounded-[10px] border border-[var(--line)] bg-[var(--paper-card)] p-5 outline-none transition-[border-color,box-shadow,translate] duration-200 hover:border-[var(--ink)] hover:shadow-[0_18px_36px_-24px_rgb(0_0_0/0.5)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] motion-safe:hover:-translate-y-0.5"
    >
      <div className="flex items-start justify-between gap-4">
        <span className="grid size-9 place-items-center rounded-[7px] border border-[var(--line)] bg-[var(--paper)] bg-cover bg-center text-[var(--ink)] transition-colors duration-200 group-hover:border-[#141317] group-hover:text-[#141317] group-hover:[background-image:var(--texture)]">
          <Icon aria-hidden strokeWidth={1.6} className="size-[18px]" />
        </span>
        <ArrowRightIcon
          aria-hidden
          className="size-4 -translate-x-1 text-[var(--ink)] opacity-0 transition-[opacity,transform] duration-200 group-hover:translate-x-0 group-hover:opacity-100"
        />
      </div>
      <h3 className="mt-5 text-[15px] font-medium tracking-[-0.01em] text-[var(--ink)]">{tool.name}</h3>
      <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--ink-soft)]">{tool.description}</p>
    </Link>
  );
}
