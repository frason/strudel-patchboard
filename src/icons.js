// The app's icons, from Lucide (https://lucide.dev, ISC licence, Copyright (c) Lucide Icons and Contributors). D113.
// 24x24 outline drawings in the current text colour. Wave shapes, effect tiles and the sound families are our own and live elsewhere.
import {
  AlignStartHorizontal, AlignStartVertical, ArrowLeft, ArrowRight, BookOpen, Cable, Check, ChevronDown, ChevronRight, ChevronUp, Circle, Code, Copy, Download, Ellipsis,
  FilePlus, Folder, Group, Hand, Headphones, LayoutGrid, List, Maximize, Menu, Minimize, Music4, PanelLeftClose, PanelLeftOpen, Pencil, Play, Plus, Power, Redo2, SlidersHorizontal,
  Sparkles, Square, SquareDashed, SquareDashedMousePointer, Star, Trash, Undo2, Upload, Volume2, VolumeX, X, Eye, HandGrab, Flame, Map, CopyPlus, Camera, ExternalLink, Info, Library, Link, FileJson, FileCode, MessageSquare, FolderOpen, Save, Repeat, RefreshCw, ClipboardPaste, PackagePlus, AudioLines } from 'lucide';

const NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  play: Play, stop: Square, plus: Plus, undo: Undo2, redo: Redo2, newfile: FilePlus, folder: Folder, download: Download, upload: Upload, book: BookOpen, code: Code,
  sliders: SlidersHorizontal, sparkle: Sparkles, menu: Menu, more: Ellipsis, hand: Hand, select: SquareDashedMousePointer, duplicate: CopyPlus, copy: Copy, eye: Eye, grab: HandGrab, bake: Flame, map: Map, camera: Camera, external: ExternalLink, info: Info, library: Library, link: Link, filejson: FileJson, filecode: FileCode, chat: MessageSquare, open: FolderOpen, save: Save, loop: Repeat, rebuild: RefreshCw, paste: ClipboardPaste, module: PackagePlus, wave: AudioLines, collapse: Minimize,
  expand: Maximize, mute: VolumeX, unmute: Volume2, alignleft: AlignStartVertical, aligntop: AlignStartHorizontal, trash: Trash, close: X, group: Group,
  solo: Headphones, power: Power, star: Star, starred: Star, cards: LayoutGrid, list: List, hidepanel: PanelLeftClose, showpanel: PanelLeftOpen, down: ChevronDown, right: ChevronRight, up: ChevronUp,
  from: ArrowLeft, to: ArrowRight, check: Check, music: Music4, record: Circle, stoprec: Square, draw: Pencil, marquee: SquareDashed, cable: Cable,
};
const SOLID = new Set(['play', 'stop', 'record', 'stoprec', 'starred']);   // drawn filled: these read as solid shapes
export function icon(name, size = 18, place = '') {   // place: 'lead' or 'tail' when a word sits beside it
  const el = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: SOLID.has(name) ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': SOLID.has(name) ? 1.5 : size < 14 ? 2.4 : 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) el.setAttribute(k, v);
  el.setAttribute('class', 'ic ic-' + name + (place ? ' ' + place : ''));
  for (const [tag, attrs] of ICONS[name]) {
    const part = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) part.setAttribute(k, v);
    el.append(part);
  }
  return el;
}
