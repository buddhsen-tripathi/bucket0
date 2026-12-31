import type { CSSProperties } from "react";
import { PlusIcon } from "lucide-react";
import { FILE_TOOLS, IMAGE_TOOLS, PDF_TOOLS, type ToolCategory } from "@/components/pdf-tools/tool-config";
import ToolCard from "@/components/pdf-tools/ToolCard";
import { LocalRunPanel } from "@/components/tools/LocalRunPanel";
import { BrushPanel } from "@/components/site/BrushPanel";
import { container, eyebrow, sectionTitle } from "@/components/site/styles";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/shared/utils";
import { nextMeta } from "@/web/compat/meta";
import { constructMetadata } from "@/lib/shared/seo";

const FAQ_ITEMS = [
  {
    q: "Are my files really private?",
    a: "Yes. Every tool runs in your browser. Your files are read and written in the tab's memory and are never uploaded to our servers or anyone else's. OCR downloads its language data the first time you use it; your document stays on your device.",
  },
  {
    q: "Is there a file size limit?",
    a: "Each file can be up to 100 MB. Since processing happens in your browser, speed depends on your device. Most PDFs finish in a few seconds.",
  },
  {
    q: "Do I need to create an account?",
    a: "No. The tools are free and need no sign-up. Create a free Bucket0 account if you want to keep the results in encrypted storage, share them by link or work on them with a team.",
  },
  {
    q: "What is Bucket0?",
    a: "Bucket0 is encrypted cloud storage with AgentBucket, a file API your AI agents can save to and search. These tools are a free utility alongside it.",
  },
  {
    q: "Can I use these tools on my phone?",
    a: "Yes. Every tool works on phones and tablets, and the drop zones open your file picker when you tap them.",
  },
];

/** PDF tools keep related ones together: organize, edit, convert, then security. */
const PDF_ORDER: ToolCategory[] = ["organize", "edit", "convert", "security"];

const GROUPS = [
  { title: "PDF", tools: PDF_ORDER.flatMap((c) => PDF_TOOLS.filter((t) => t.category === c)) },
  { title: "Image", tools: IMAGE_TOOLS },
  { title: "Files", tools: FILE_TOOLS },
];

const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

export default function ToolsPage() {
  const { resolvedTheme } = useTheme();

  return (
    <main className="min-h-screen">
      <section className={cn(container, "pt-14 pb-20 md:pt-24 md:pb-24")}>
        <div className="grid gap-10 lg:grid-cols-[3fr_2fr] lg:gap-16">
          <div>
            <h1 className="display rise text-balance text-[clamp(44px,5.4vw,80px)] leading-[0.97]" style={delay(60)}>
              Free tools that never upload your files
            </h1>
          </div>
          <div className="rise flex flex-col justify-end lg:pb-2" style={delay(300)}>
            <p className="max-w-[540px] text-[19px] leading-[1.45] text-[var(--ink)]/85 md:text-[20px]">
              Merge, sign or redact a PDF. Resize or compress an image. Unzip a file or strip a photo&apos;s location. No
              account needed.
            </p>
          </div>
        </div>
        <div className="rise mt-14 md:mt-20" style={delay(420)}>
          <BrushPanel
            tone={resolvedTheme === "dark" ? "night" : "stone"}
            className="rounded-[14px] max-md:!bg-transparent max-md:[&>picture]:hidden md:p-5 lg:px-24 lg:py-12"
          >
            <LocalRunPanel />
          </BrushPanel>
        </div>
      </section>

      <section aria-labelledby="all-tools" className={cn(container, "pb-20 md:pb-28")}>
        <h2 id="all-tools" className={sectionTitle}>
          All tools
        </h2>
        <div className="mt-10 space-y-14 md:mt-14 md:space-y-20">
          {GROUPS.filter((g) => g.tools.length > 0).map((group) => (
            <div key={group.title}>
              <h3 className="flex items-baseline gap-3 border-b border-[var(--line)] pb-4 text-[22px] font-medium tracking-[-0.01em]">
                {group.title}
                <span className="font-mono text-[12px] font-normal text-[var(--ink-soft)]">{group.tools.length}</span>
              </h3>
              <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {group.tools.map((tool) => (
                  <ToolCard key={tool.slug} tool={tool} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="tools-faq" className={cn(container, "grid gap-10 pb-20 md:pb-28 lg:grid-cols-[5fr_7fr] lg:gap-20")}>
        <div>
          <p className={eyebrow}>Questions</p>
          <h2 id="tools-faq" className={cn(sectionTitle, "mt-4")}>
            Common questions
          </h2>
        </div>
        <div className="border-t border-[var(--line)]">
          {FAQ_ITEMS.map((item) => (
            <details key={item.q} className="group border-b border-[var(--line)]">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 rounded-[2px] py-5 text-[16px] font-medium outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ink)] [&::-webkit-details-marker]:hidden">
                <h3>{item.q}</h3>
                <PlusIcon aria-hidden strokeWidth={1.6} className="size-4 shrink-0 transition-transform group-open:rotate-45 motion-reduce:transition-none" />
              </summary>
              <p className="max-w-2xl pr-8 pb-6 text-[15px] leading-relaxed text-[var(--ink-soft)]">{item.a}</p>
            </details>
          ))}
        </div>
      </section>

    </main>
  );
}

export const meta = () => nextMeta(constructMetadata({
  title: "Free PDF & Image Tools",
  description:
    "Free browser-based PDF and image tools. Merge, split, sign PDFs. Convert, resize, crop, rotate, compress, filter, and watermark images. Compress any file losslessly, unzip archives, and remove metadata from photos, PDFs and Office files. Your files never leave your browser.",
  keywords: [
    "PDF tools",
    "image tools",
    "merge PDF",
    "split PDF",
    "redact PDF",
    "sign PDF",
    "flatten PDF",
    "annotate PDF",
    "OCR PDF",
    "JPG to PDF",
    "convert image",
    "resize image",
    "crop image",
    "compress image",
    "compress files",
    "lossless compression",
    "unzip files online",
    "open zip file",
    "remove metadata",
    "remove photo metadata",
    "remove PDF metadata",
    "remove document metadata",
    "remove EXIF data",
    "remove GPS from photo",
    "reduce image noise",
    "rotate image",
    "image filters",
    "watermark image",
    "browser PDF editor",
    "browser image editor",
    "free PDF tools",
    "free image tools",
  ],
}));
