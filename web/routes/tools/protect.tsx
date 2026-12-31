
import { useState, useCallback, useMemo } from "react";
import { Lock, Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/shared/utils";
import { usePdfTool } from "@/hooks/usePdfTool";
import { PDF_TOOLS } from "@/components/pdf-tools/tool-config";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import PdfPagePreview from "@/components/pdf-tools/PdfPagePreview";
import { PanelGroup, ToolActions, ToolWorkspace, field, stage } from "@/components/pdf-tools/ToolWorkspace";
import { nextMeta } from "@/web/compat/meta";

const tool = PDF_TOOLS.find((t) => t.slug === "protect")!;

type PasswordStrength = "none" | "weak" | "medium" | "strong";

function evaluatePasswordStrength(password: string): PasswordStrength {
  if (password.length === 0) return "none";
  if (password.length < 6) return "weak";

  let complexity = 0;
  if (/[a-z]/.test(password)) complexity++;
  if (/[A-Z]/.test(password)) complexity++;
  if (/[0-9]/.test(password)) complexity++;
  if (/[^a-zA-Z0-9]/.test(password)) complexity++;

  if (password.length >= 12 && complexity >= 3) return "strong";
  if (password.length >= 8 && complexity >= 2) return "medium";
  return "weak";
}

const STRENGTH_CONFIG: Record<
  Exclude<PasswordStrength, "none">,
  { label: string; colorClass: string; barClass: string; width: string }
> = {
  weak: {
    label: "Weak",
    colorClass: "text-destructive dark:text-destructive",
    barClass: "bg-destructive",
    width: "w-1/3",
  },
  medium: {
    label: "Medium",
    colorClass: "text-warning dark:text-warning",
    barClass: "bg-warning",
    width: "w-2/3",
  },
  strong: {
    label: "Strong",
    colorClass: "text-success dark:text-success",
    barClass: "bg-success",
    width: "w-full",
  },
};

interface Permissions {
  allowPrinting: boolean;
  allowCopying: boolean;
  allowModifying: boolean;
}

export default function ProtectPdfPage() {
  const {
    files,
    addFiles,
    removeFile,
    result,
    setResult,
    isProcessing,
    setIsProcessing,
    error,
    setError,
    reset,
    download,
    resultFilename,
  } = usePdfTool();

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [permissions, setPermissions] = useState<Permissions>({
    allowPrinting: true,
    allowCopying: false,
    allowModifying: false,
  });

  const file = files[0] ?? null;
  const strength = useMemo(() => evaluatePasswordStrength(password), [password]);
  const passwordsMatch = password === confirmPassword;
  const canProtect =
    file !== null &&
    password.length > 0 &&
    confirmPassword.length > 0 &&
    passwordsMatch &&
    !isProcessing;

  const handleFiles = useCallback(
    (newFiles: File[]) => {
      addFiles(newFiles);
      setPassword("");
      setConfirmPassword("");
      setPermissions({
        allowPrinting: true,
        allowCopying: false,
        allowModifying: false,
      });
    },
    [addFiles]
  );

  const handleRemove = useCallback(() => {
    removeFile(0);
    setPassword("");
    setConfirmPassword("");
  }, [removeFile]);

  const handleReset = useCallback(() => {
    reset();
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setShowConfirmPassword(false);
    setPermissions({
      allowPrinting: true,
      allowCopying: false,
      allowModifying: false,
    });
  }, [reset]);

  const togglePermission = useCallback((key: keyof Permissions) => {
    setPermissions((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleProtect = useCallback(async () => {
    if (!file) return;

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (password.length === 0) {
      setError("Please enter a password.");
      return;
    }

    setIsProcessing(true);
    setError(null);

    try {
      const { protectPdf } = await import("@/lib/pdf/mupdf-tools.client");
      const pdfBytes = protectPdf(await file.arrayBuffer(), password, permissions);
      const blob = new Blob([pdfBytes as BlobPart], { type: "application/pdf" });

      const baseName = file.name.replace(/\.pdf$/i, "");
      setResult(blob, `${baseName}_protected.pdf`);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Failed to process PDF: ${err.message}`
          : "An unexpected error occurred while processing the PDF."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [
    file,
    password,
    confirmPassword,
    permissions,
    setIsProcessing,
    setError,
    setResult,
  ]);

  const dropZone = (
    <FileDropZone
      accept=".pdf"
      multiple={false}
      files={files}
      onFiles={handleFiles}
      onRemove={handleRemove}
      label="Drop your PDF here or click to browse"
    />
  );

  const passwordInput = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    shown: boolean,
    toggle: () => void,
    invalid = false
  ) => (
    <label htmlFor={id} className="block space-y-1 text-[12px] text-[var(--ink-soft)]">
      {label}
      <span className="relative block">
        <input
          id={id}
          type={shown ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cn(field, "pr-10", invalid && "border-destructive/60")}
        />
        <button
          type="button"
          onClick={toggle}
          aria-label={shown ? "Hide password" : "Show password"}
          className="absolute top-1/2 right-2.5 -translate-y-1/2 p-0.5 text-[var(--ink-soft)] hover:text-[var(--ink)]"
        >
          {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </span>
    </label>
  );

  return (
    <ToolPageLayout tool={tool}>
      {!file ? (
        <>
          {error && (
            <p role="alert" className="mb-4 rounded-[6px] border border-destructive/25 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
              {error}
            </p>
          )}
          {dropZone}
        </>
      ) : (
        <ToolWorkspace
          stage={
            <div className={cn(stage, "flex-col gap-3")}>
              <PdfPagePreview file={file} pageNumber={1} width={600} className="max-w-full [&_canvas]:h-auto [&_canvas]:max-w-full" />
              <p className="flex items-center gap-1.5 font-mono text-[12px] text-[var(--ink-soft)]">
                {result && <Lock aria-hidden className="size-3.5" />}
                {file.name}
              </p>
            </div>
          }
          panel={
            <>
              <PanelGroup label="File">{dropZone}</PanelGroup>
              {!result && (
                <>
                  <PanelGroup label="Password">
                    {passwordInput("pdf-password", "Password", password, setPassword, showPassword, () =>
                      setShowPassword((v) => !v)
                    )}
                    {strength !== "none" && (
                      <div className="flex items-center gap-2">
                        <div className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--line)]">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all duration-300",
                              STRENGTH_CONFIG[strength].barClass,
                              STRENGTH_CONFIG[strength].width
                            )}
                          />
                        </div>
                        <span className={cn("text-[12px] font-medium", STRENGTH_CONFIG[strength].colorClass)}>
                          {STRENGTH_CONFIG[strength].label}
                        </span>
                      </div>
                    )}
                    {passwordInput(
                      "pdf-confirm-password",
                      "Confirm password",
                      confirmPassword,
                      setConfirmPassword,
                      showConfirmPassword,
                      () => setShowConfirmPassword((v) => !v),
                      confirmPassword.length > 0 && !passwordsMatch
                    )}
                    {confirmPassword.length > 0 && !passwordsMatch && (
                      <p className="text-[12px] text-destructive">Passwords do not match</p>
                    )}
                  </PanelGroup>
                  <PanelGroup label="Permissions">
                    {(
                      [
                        { key: "allowPrinting", label: "Allow printing" },
                        { key: "allowCopying", label: "Allow copying text" },
                        { key: "allowModifying", label: "Allow modifying" },
                      ] as const
                    ).map(({ key, label }) => (
                      <label key={key} className="flex cursor-pointer items-center gap-2.5 text-[13.5px] text-[var(--ink)]">
                        <input
                          type="checkbox"
                          checked={permissions[key]}
                          onChange={() => togglePermission(key)}
                          className="size-4 accent-[var(--ink)]"
                        />
                        {label}
                      </label>
                    ))}
                  </PanelGroup>
                </>
              )}
              <ToolActions
                label={
                  <>
                    <Lock className="mr-2 size-4" />
                    Protect PDF
                  </>
                }
                busyLabel="Protecting..."
                onRun={handleProtect}
                disabled={!canProtect}
                busy={isProcessing}
                error={error}
                done={!!result}
                onDownload={download}
                result={result}
                resultName={resultFilename}
                onReset={handleReset}
              />
            </>
          }
        />
      )}
    </ToolPageLayout>
  );
}

export const meta = () => nextMeta({
  title: "Protect PDF Online Free | Bucket0",
  description:
    "Add password protection to your PDF to restrict unauthorized access. Fast, free, and secure — no uploads to any server. Protect PDFs entirely in your browser with Bucket0.",
});
