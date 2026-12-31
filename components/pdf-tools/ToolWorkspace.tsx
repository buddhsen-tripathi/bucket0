import { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@clerk/react-router";
import { Check, ChevronLeft, ChevronRight, CloudUpload, Download, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import Link from "@/web/compat/link";
import { useRouter } from "@/web/compat/navigation";
import { cloudClient } from "@/lib/cloud/cloud-client";
import { cn } from "@/lib/shared/utils";

/**
 * A tool once its file is loaded: the document or preview on the left, settings and the action in a column on the
 * right. Below lg the column follows the preview.
 */
export function ToolWorkspace({ stage, panel }: { stage: ReactNode; panel: ReactNode }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-8">
      <div className="min-w-0 space-y-4">{stage}</div>
      <aside className="space-y-6 lg:sticky lg:top-24 lg:self-start">{panel}</aside>
    </div>
  );
}

/** The surface a preview sits on. */
export const stage = "flex min-h-[320px] items-center justify-center overflow-auto rounded-[10px] border border-[var(--line)] bg-[var(--paper)] p-4 sm:p-6";

/** Previous and next page buttons under a page preview, with "Page 2 of 5" between them. */
export function PagePager({ page, count, onChange }: { page: number; count: number; onChange: (page: number) => void }) {
  if (count < 2) return null;
  const arrow =
    "grid size-8 place-items-center border border-[var(--line)] text-[var(--ink)] hover:border-[var(--ink)] disabled:pointer-events-none disabled:opacity-30";
  return (
    <div className="flex items-center justify-center gap-3">
      <button type="button" onClick={() => onChange(page - 1)} disabled={page <= 1} aria-label="Previous page" className={arrow}>
        <ChevronLeft className="size-4" />
      </button>
      <span className="font-mono text-[12px] text-[var(--ink-soft)]" aria-live="polite">
        Page {page} of {count}
      </span>
      <button type="button" onClick={() => onChange(page + 1)} disabled={page >= count} aria-label="Next page" className={arrow}>
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

/** A labelled group of settings in the side column. */
export function PanelGroup({ label, aside, children }: { label: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-2.5">
      <div className="flex min-h-5 items-center justify-between gap-3">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--ink-soft)]">{label}</p>
        {aside}
      </div>
      {children}
    </div>
  );
}

interface ToolActionsProps {
  /** Button text, such as "Merge PDFs". */
  label: ReactNode;
  busyLabel: string;
  onRun: () => void;
  disabled?: boolean;
  busy: boolean;
  error?: string | null;
  done: boolean;
  onDownload: () => void;
  onReset: () => void;
  /** Shown on the download button; defaults to "Download". */
  filename?: string;
  /** The finished file and its name, offered as "Save to Drive". */
  result?: Blob | null;
  resultName?: string;
  className?: string;
}

/** "name.pdf", then "name (1).pdf" and so on, until the name isn't taken in the Drive root. */
async function freeName(name: string, size: number) {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? name : `${base} (${i})${ext}`;
    const check = await cloudClient.validateUpload(candidate, size);
    if (!check.allowed) throw new Error(check.error?.message ?? "Your Drive can't take this file.");
    if (!check.isOverwrite) return candidate;
  }
  return `${base} (${Date.now()})${ext}`;
}

/** Saves the result to the signed-in user's Drive; signed-out users go to sign-up and come back here. */
function SaveToDrive({ result, name }: { result: Blob; name: string }) {
  const { isSignedIn } = useAuth();
  const router = useRouter();
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);

  // A new result can be saved again.
  useEffect(() => {
    setState("idle");
    setError(null);
  }, [result]);

  const save = async () => {
    if (!isSignedIn) {
      router.push(`/sign-up?redirect_url=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    setState("saving");
    setError(null);
    try {
      const filename = await freeName(name, result.size);
      const upload = await cloudClient.uploadFileWithValidation(new File([result], filename, { type: result.type }));
      if (!upload.success) throw new Error(upload.error?.message ?? "Couldn't save to Drive.");
      setState("saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save to Drive.");
      setState("idle");
    }
  };

  if (state === "saved") {
    return (
      <p className="flex h-10 items-center justify-center gap-2 text-[13px] text-[var(--ink-soft)]">
        <Check className="size-4 text-[var(--ink)]" />
        Saved to Drive.
        <Link href="/dashboard" className="font-medium text-[var(--ink)] underline underline-offset-4">
          Open
        </Link>
      </p>
    );
  }

  return (
    <>
      {error && (
        <p role="alert" className="rounded-[6px] border border-destructive/25 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
          {error}
        </p>
      )}
      <Button onClick={save} disabled={state === "saving"} variant="outline" size="lg" className="w-full">
        {state === "saving" ? <Loader2 className="mr-2 size-4 animate-spin" /> : <CloudUpload className="mr-2 size-4" />}
        {state === "saving" ? "Saving..." : "Save to Drive"}
      </Button>
    </>
  );
}

/** The run button, then Download, Save to Drive and Start over once there is a result. Errors show above. */
export function ToolActions({
  label,
  busyLabel,
  onRun,
  disabled,
  busy,
  error,
  done,
  onDownload,
  onReset,
  filename,
  result,
  resultName,
  className,
}: ToolActionsProps) {
  return (
    <div className={cn("space-y-2.5 border-t border-[var(--line)] pt-5", className)}>
      {error && (
        <p role="alert" className="rounded-[6px] border border-destructive/25 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
          {error}
        </p>
      )}
      {done ? (
        <>
          <Button onClick={onDownload} size="lg" className="w-full">
            <Download className="mr-2 size-4" />
            <span className="truncate">{filename ? `Download ${filename}` : "Download"}</span>
          </Button>
          {result && resultName && <SaveToDrive result={result} name={resultName} />}
          <Button onClick={onReset} variant="ghost" size="lg" className="w-full">
            <RotateCcw className="mr-2 size-4" />
            Start over
          </Button>
        </>
      ) : (
        <Button onClick={onRun} disabled={disabled || busy} size="lg" className="w-full">
          {busy ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" />
              {busyLabel}
            </>
          ) : (
            label
          )}
        </Button>
      )}
    </div>
  );
}

/** Text and number inputs in the side column. */
export const field =
  "h-10 w-full rounded-[6px] border border-[var(--line)] bg-[var(--paper)] px-3 text-sm text-[var(--ink)] outline-none transition-colors focus:border-[var(--ink)]";

/** A row of mutually exclusive choices; the selected one is filled with ink. */
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { value: T; label: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid auto-cols-fr grid-flow-col gap-0.5 rounded-[6px] border border-[var(--line)] bg-[var(--paper)] p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex items-center justify-center gap-1.5 px-2 py-1.5 text-[13px] font-medium transition-colors",
            value === o.value ? "bg-[var(--ink)] text-[var(--paper)]" : "text-[var(--ink-soft)] hover:text-[var(--ink)]"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
