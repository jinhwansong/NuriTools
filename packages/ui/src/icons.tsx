import React from 'react';
import {
  Globe, Settings2, Search, X, ShieldCheck, ShieldAlert, ChevronRight, ChevronDown, ArrowRight, ArrowUpRight,
  BookOpen, Monitor, LockKeyhole, HardDrive, Download, Upload, Image, FileText, Files, Palette, Check, CircleAlert,
  ArrowLeftRight, RefreshCw, Trash2, FileCheck2, CircleHelp, LayoutGrid, Copy, CheckCircle2, Play, Laptop,
  Sun, Moon, QrCode, Link2, Volume2, Pause, Square, EyeOff, Archive, Layers, FolderOpen, Undo2, SlidersHorizontal, Sparkles,
} from 'lucide-react';

const icons = {
  globe: Globe, settings: Settings2, search: Search, close: X, shield: ShieldCheck, shieldAlert: ShieldAlert,
  next: ChevronRight, down: ChevronDown, arrow: ArrowRight, open: ArrowUpRight, book: BookOpen, monitor: Monitor,
  lock: LockKeyhole, disk: HardDrive, download: Download, upload: Upload, photo: Image, document: FileText,
  pdf: Files, color: Palette, check: Check, alert: CircleAlert, switch: ArrowLeftRight, refresh: RefreshCw,
  trash: Trash2, saved: FileCheck2, help: CircleHelp, grid: LayoutGrid, copy: Copy, success: CheckCircle2,
  play: Play, laptop: Laptop, sun: Sun, moon: Moon, qr: QrCode, link: Link2, read: Volume2, volume: Volume2,
  pause: Pause, stop: Square, blur: EyeOff, archive: Archive, space: Layers, folder: FolderOpen,
  undo: Undo2, sliders: SlidersHorizontal, sparkles: Sparkles,
};

export type IconName = keyof typeof icons;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const Glyph = icons[name];
  return <Glyph aria-hidden="true" size={size} strokeWidth={1.75} focusable="false" />;
}

export type ToolKind = 'photo' | 'document' | 'pdf' | 'color' | 'qr' | 'read' | 'blur' | 'archive' | 'space';

const TOOL_ART_ICON: Record<ToolKind, IconName> = {
  photo: 'photo',
  document: 'document',
  pdf: 'pdf',
  color: 'color',
  qr: 'qr',
  read: 'read',
  blur: 'blur',
  archive: 'archive',
  space: 'space',
};

export function ToolArt({ kind }: { kind: ToolKind }) {
  return (
    <span className="tool-art" data-kind={kind} aria-hidden="true">
      <Icon name={TOOL_ART_ICON[kind]} size={22} />
    </span>
  );
}
