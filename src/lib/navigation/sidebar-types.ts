export type SidebarNavLink = Readonly<{ href: string; label: string }>;

/** A sidebar link, with the pages opened from it that keep it current (such as its tabs). */
export type SidebarNavItem = SidebarNavLink &
  Readonly<{
    also?: readonly string[];
    /** How many wait there for the person, drawn after the label. */
    waiting?: number;
  }>;

/**
 * One block of the sidebar, as Forms draws its own: the day's work with no title, Kulüp
 * yönetimi under its title, and the technical Ayarlar as one group that starts closed.
 */
export type SidebarNavSection = Readonly<{
  id: 'daily' | 'club' | 'settings';
  label?: string;
  /** Drawn as one closed group under the label, opened on one of its pages. */
  collapsible?: boolean;
  links: readonly SidebarNavItem[];
}>;
