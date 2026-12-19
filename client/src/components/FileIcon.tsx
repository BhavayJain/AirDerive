import {
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  FileVideo,
  Folder,
  Presentation,
  type LucideIcon
} from 'lucide-react';
import type { FileKind } from '../lib/types';
import { fileTypeLabel } from '../lib/format';

const KIND_STYLE: Record<FileKind, { icon: LucideIcon; tint: string; label: string }> = {
  image: { icon: FileImage, tint: 'text-[#2f6f62] bg-[#eaf3f0] border-[#d3e5e0]', label: 'Image' },
  video: { icon: FileVideo, tint: 'text-[#7a4a8c] bg-[#f4eef7] border-[#e6d8ee]', label: 'Video' },
  audio: { icon: FileAudio, tint: 'text-[#a2593a] bg-[#f9efe9] border-[#f0dccc]', label: 'Audio' },
  pdf: { icon: FileType, tint: 'text-[#b4442e] bg-[#fbedea] border-[#f3d6d0]', label: 'PDF' },
  text: { icon: FileText, tint: 'text-[#4a5a7a] bg-[#edf1f7] border-[#d8e0ed]', label: 'Text' },
  archive: { icon: FileArchive, tint: 'text-[#8a5a12] bg-[#fbf3e4] border-[#f0dfc0]', label: 'Archive' },
  document: { icon: FileText, tint: 'text-[#2b5f9e] bg-[#eaf1fa] border-[#d3e2f3]', label: 'Document' },
  spreadsheet: { icon: FileSpreadsheet, tint: 'text-[#1f7a52] bg-[#e9f5ef] border-[#cfe8dc]', label: 'Spreadsheet' },
  presentation: { icon: Presentation, tint: 'text-[#b06a1e] bg-[#fbf0e2] border-[#f2ddc2]', label: 'Presentation' },
  other: { icon: FileText, tint: 'text-ink-soft bg-subtle border-line', label: 'File' }
};

export function fileKindStyle(kind: FileKind) {
  return KIND_STYLE[kind] ?? KIND_STYLE.other;
}

export function FileIcon({
  kind,
  extension,
  size = 'md'
}: {
  kind: FileKind;
  extension?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const style = fileKindStyle(kind);
  const Icon = style.icon;
  const box =
    size === 'sm'
      ? 'h-8 w-8 rounded-lg'
      : size === 'lg'
        ? 'h-12 w-12 rounded-xl'
        : 'h-10 w-10 rounded-[10px]';
  const iconSize = size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-5.5 w-5.5' : 'h-[18px] w-[18px]';
  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center border ${box} ${style.tint}`}
      aria-hidden
    >
      <Icon className={iconSize} strokeWidth={1.75} />
      {extension && size !== 'sm' ? (
        <span className="absolute -bottom-1.5 -right-1 rounded-[4px] border border-line bg-surface px-1 text-[8px] font-semibold uppercase leading-3.5 tracking-wide text-ink-soft">
          {fileTypeLabel(extension).slice(0, 4)}
        </span>
      ) : null}
    </span>
  );
}

export function FolderGlyph({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'h-8 w-8 rounded-lg' : 'h-10 w-10 rounded-[10px]';
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center border border-line bg-[#efece5] text-[#6b6455] ${box}`}
      aria-hidden
    >
      <Folder className={size === 'sm' ? 'h-4 w-4' : 'h-[18px] w-[18px]'} strokeWidth={1.75} />
    </span>
  );
}
