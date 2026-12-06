import {
  ArrowRightLeft,
  Award,
  CalendarDays,
  ChevronRight,
  CircleUser,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FolderTree,
  Gift,
  Hourglass,
  DoorOpen,
  Image,
  LayoutDashboard,
  LayoutGrid,
  LayoutTemplate,
  Layers,
  Link2,
  Map as MapIcon,
  Megaphone,
  Newspaper,
  QrCode,
  Send,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Ticket,
  Trophy,
  Type,
  Mail,
  Users,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { eventTabFromPath, type EventTab } from '@/lib/event-workspace';

const PAGE_ICON: Record<string, LucideIcon> = {
  '/dashboard': LayoutDashboard,
  '/my-work': ClipboardCheck,
  '/events': CalendarDays,
  '/seasons': Layers,
  '/qr': QrCode,
  '/users': Users,
  '/groups': FolderTree,
  '/apps': LayoutGrid,
  '/teams': UsersRound,
  '/my-teams': UsersRound,
  '/management-memberships': Hourglass,
  '/subject-requests': ShieldCheck,
  '/news': Newspaper,
  '/announcements': Megaphone,
  '/urls': Link2,
  '/certificates/templates': LayoutTemplate,
  '/certificates/defaults': SlidersHorizontal,
  '/certificates/fonts': Type,
  '/handoff-targets': ArrowRightLeft,
  '/map-regions': MapIcon,
};

// The current event's pages link to the tabs of its workspace
const EVENT_TAB_ICON: Record<EventTab, LucideIcon> = {
  overview: LayoutDashboard,
  participants: Ticket,
  program: Clock,
  checkin: DoorOpen,
  emails: Mail,
  certificates: Award,
  content: Image,
  competition: Trophy,
  raffles: Gift,
};

const GROUP_ICON: Record<string, LucideIcon> = {
  settings: Settings2,
};

/** The line under the playground's name in the switcher (core's apps bring their own). */
export const CONSOLE_DESCRIPTION: Record<string, string> = {
  playground: 'Bileşen kütüphanesi',
};

/** The icon names of core's launcher apps (GET /v1/users/me/shell, lucide kebab-case). */
const CONSOLE_ICON: Record<string, LucideIcon> = {
  'shield-check': ShieldCheck,
  'clipboard-list': ClipboardList,
  send: Send,
  mail: Mail,
  'circle-user': CircleUser,
};

/** The icon core names for an app; none for a name the panel does not know (skylcn-ui draws its initial). */
export function consoleIcon(name: string | undefined): LucideIcon | undefined {
  return name && Object.hasOwn(CONSOLE_ICON, name) ? CONSOLE_ICON[name] : undefined;
}

export function navIcon(href: string): LucideIcon {
  const [path] = href.split('#');
  const tab = eventTabFromPath(path);
  if (tab) return EVENT_TAB_ICON[tab];
  if (path.startsWith('/qr?')) return QrCode;
  return PAGE_ICON[path] ?? ChevronRight;
}

export function groupIcon(id: string): LucideIcon {
  return GROUP_ICON[id] ?? FolderTree;
}
