import {
  Merge,
  Split,
  ArrowDownUp,
  FileOutput,
  FileImage,
  FileArchive,
  PackageOpen,
  Eraser,
  Hash,
  Droplets,
  Lock,
  Unlock,
  EyeOff,
  PenLine,
  Layers,
  Highlighter,
  ScanText,
  RefreshCw,
  Scaling,
  Crop,
  RotateCw,
  Minimize2,
  SlidersHorizontal,
  Sparkles,
  Stamp,
  type LucideIcon,
} from "lucide-react";

export type ToolCategory = "all" | "organize" | "convert" | "edit" | "security" | "image" | "files";

export type ToolType = "pdf" | "image" | "file";

export interface Tool {
  name: string;
  slug: string;
  description: string;
  icon: LucideIcon;
  category: ToolCategory;
  colorClass: string;
  iconBgClass: string;
  type?: ToolType;
}

/** @deprecated Use `Tool` instead */
export type PdfTool = Tool;

export const PDF_TOOLS: PdfTool[] = [
  {
    name: "Merge PDF",
    slug: "merge",
    description: "Combine PDFs into one, in any order.",
    icon: Merge,
    category: "organize",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
  },
  {
    name: "Split PDF",
    slug: "split",
    description: "Break a PDF into pages or ranges.",
    icon: Split,
    category: "organize",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
  },
  {
    name: "Extract Pages",
    slug: "extract",
    description: "Pull chosen pages into a new PDF.",
    icon: FileOutput,
    category: "organize",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
  },
  {
    name: "Organize PDF",
    slug: "organize",
    description: "Reorder and delete pages.",
    icon: ArrowDownUp,
    category: "organize",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
  },
  {
    name: "JPG to PDF",
    slug: "jpg-to-pdf",
    description: "Turn images into one PDF.",
    icon: FileImage,
    category: "convert",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
  },
  {
    name: "Number Pages",
    slug: "page-numbers",
    description: "Add page numbers to a PDF.",
    icon: Hash,
    category: "edit",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
  },
  {
    name: "Watermark PDF",
    slug: "watermark",
    description: "Stamp text across every page.",
    icon: Droplets,
    category: "edit",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
  },
  {
    name: "Protect PDF",
    slug: "protect",
    description:
      "Add password protection to your PDF to restrict unauthorized access.",
    icon: Lock,
    category: "security",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
  },
  {
    name: "Unlock PDF",
    slug: "unlock",
    description: "Remove a PDF's password.",
    icon: Unlock,
    category: "security",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
  },
  {
    name: "Redact PDF",
    slug: "redact",
    description: "Black out text and areas for good.",
    icon: EyeOff,
    category: "security",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
  },
  {
    name: "Flatten PDF",
    slug: "flatten",
    description: "Bake forms and notes into the page.",
    icon: Layers,
    category: "edit",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
  },
  {
    name: "Annotate PDF",
    slug: "annotate",
    description: "Highlight and add text notes.",
    icon: Highlighter,
    category: "edit",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
  },
  {
    name: "OCR PDF",
    slug: "ocr",
    description: "Make scanned PDFs searchable.",
    icon: ScanText,
    category: "convert",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
  },
  {
    name: "Sign PDF",
    slug: "sign",
    description: "Draw, type or upload a signature.",
    icon: PenLine,
    category: "edit",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
  },
];

export const IMAGE_TOOLS: PdfTool[] = [
  {
    name: "Convert Image",
    slug: "convert-image",
    description: "Change PNG, JPG, WebP, AVIF or BMP.",
    icon: RefreshCw,
    category: "image",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
    type: "image",
  },
  {
    name: "Resize Image",
    slug: "resize-image",
    description: "Change size by pixels or percent.",
    icon: Scaling,
    category: "image",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
    type: "image",
  },
  {
    name: "Crop Image",
    slug: "crop-image",
    description: "Cut to a ratio or a free selection.",
    icon: Crop,
    category: "image",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
    type: "image",
  },
  {
    name: "Rotate Image",
    slug: "rotate-image",
    description: "Turn or mirror an image.",
    icon: RotateCw,
    category: "image",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
    type: "image",
  },
  {
    name: "Compress Image",
    slug: "compress-image",
    description: "Shrink images with a quality slider.",
    icon: Minimize2,
    category: "image",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
    type: "image",
  },
  {
    name: "Filter Image",
    slug: "filter-image",
    description: "Adjust brightness, contrast and color.",
    icon: SlidersHorizontal,
    category: "image",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
    type: "image",
  },
  {
    name: "Reduce Image Noise",
    slug: "reduce-image-noise",
    description: "Clean up grainy photos.",
    icon: Sparkles,
    category: "image",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
    type: "image",
  },
  {
    name: "Watermark Image",
    slug: "watermark-image",
    description: "Stamp text on an image.",
    icon: Stamp,
    category: "image",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
    type: "image",
  },
];

export const FILE_TOOLS: Tool[] = [
  {
    name: "Compress Files",
    slug: "compress-files",
    description:
      "Shrink any files into a ZIP with lossless compression. Unzip to get the exact originals back.",
    icon: FileArchive,
    category: "files",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
    type: "file",
  },
  {
    name: "Unzip Files",
    slug: "unzip",
    description: "Open a ZIP and save the files inside.",
    icon: PackageOpen,
    category: "files",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
    type: "file",
  },
  {
    name: "Remove Metadata",
    slug: "remove-metadata",
    description: "Strip hidden author, location and dates from files.",
    icon: Eraser,
    category: "files",
    colorClass: "text-primary",
    iconBgClass: "bg-primary/10",
    type: "file",
  },
];

export const ALL_TOOLS: PdfTool[] = [...PDF_TOOLS, ...IMAGE_TOOLS, ...FILE_TOOLS];

export const TOOL_CATEGORIES: { id: ToolCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "organize", label: "Organize PDF" },
  { id: "convert", label: "Convert PDF" },
  { id: "edit", label: "Edit PDF" },
  { id: "security", label: "PDF Security" },
  { id: "image", label: "Image Tools" },
  { id: "files", label: "File Tools" },
];
