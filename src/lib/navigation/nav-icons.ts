import {
  ArrowRightLeft,
  CalendarDays,
  ChevronRight,
  CircleUser,
  ClipboardCheck,
  ClipboardList,
  FolderTree,
  Gauge,
  Hourglass,
  IdCard,
  LayoutDashboard,
  LayoutGrid,
  LayoutTemplate,
  Layers,
  Link2,
  Map as MapIcon,
  Megaphone,
  MessageSquareWarning,
  Newspaper,
  QrCode,
  Send,
  Settings2,
  ListChecks,
  ShieldCheck,
  SlidersHorizontal,
  Trophy,
  Type,
  UserCheck,
  Mail,
  Users,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';

const PAGE_ICON: Record<string, LucideIcon> = {
  '/dashboard': LayoutDashboard,
  '/my-work': ClipboardCheck,
  '/events': CalendarDays,
  '/seasons': Layers,
  '/series': Trophy,
  '/qr': QrCode,
  '/users': Users,
  '/memberships': IdCard,
  '/groups': FolderTree,
  '/apps': LayoutGrid,
  '/teams': UsersRound,
  '/teams/overview': Gauge,
  '/my-teams': UsersRound,
  '/my-teams/requests': UserCheck,
  '/management-memberships': Hourglass,
  '/access-reviews': ListChecks,
  '/subject-requests': ShieldCheck,
  '/problem-reports': MessageSquareWarning,
  '/news': Newspaper,
  '/announcements': Megaphone,
  '/urls': Link2,
  '/certificates/templates': LayoutTemplate,
  '/certificates/defaults': SlidersHorizontal,
  '/certificates/fonts': Type,
  '/handoff-targets': ArrowRightLeft,
  '/map-regions': MapIcon,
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
  if (path.startsWith('/qr?')) return QrCode;
  return PAGE_ICON[path] ?? ChevronRight;
}

export function groupIcon(id: string): LucideIcon {
  return GROUP_ICON[id] ?? FolderTree;
}
