import {
  Activity,
  Brain,
  CalendarDays,
  CircleUser,
  Compass,
  MessageCircle,
  Settings,
  Sun,
  Users,
} from "lucide-react";

export const SIDEBAR = [
  { href: "/today", label: "Today", icon: Sun },
  { href: "/chat", label: "Chat", icon: MessageCircle },
  { href: "/planner", label: "Planner", icon: CalendarDays },
  { href: "/agents", label: "Agents", icon: Users },
  { href: "/life", label: "Life Hub", icon: Compass },
  { href: "/memory", label: "Memory", icon: Brain },
  { href: "/activity", label: "Activity", icon: Activity },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export const TABS = [
  ...SIDEBAR.slice(0, 4),
  { href: "/profile", label: "Profile", icon: CircleUser },
] as const;

/** Sections that live behind the Profile tab on small screens. */
export const NESTED = SIDEBAR.slice(4);

export const isActive = (path: string, href: string) =>
  path === href || path.startsWith(`${href}/`);
