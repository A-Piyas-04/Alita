"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useMe } from "@/lib/data";
import { useMedia } from "@/lib/browser";
import { useSave } from "@/lib/save";
import { type Theme, applyTheme } from "@/lib/theme";
import { Tabs, cx } from "./ui";

function useLook() {
  const theme = useMe().data?.theme ?? "dark";
  const { mutate } = useSave();
  const daylight = useMedia("(prefers-color-scheme: light)");
  const set = (to: Theme) => {
    applyTheme(to);
    mutate({ theme: to });
  };
  return { theme, light: theme === "light" || (theme === "system" && daylight), set };
}

/** One press from anywhere: a lamp that is on or off. */
export function Lamp({ className }: { className?: string }) {
  const { light, set } = useLook();
  const label = light ? "Switch to dark" : "Switch to light";
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => set(light ? "dark" : "light")}
      className={cx(
        "well relative h-9 w-16 shrink-0 rounded-full text-faint pointer-coarse:h-12 pointer-coarse:w-20",
        className,
      )}
    >
      <Moon size={14} aria-hidden className="absolute top-1/2 left-2.5 -translate-y-1/2" />
      <Sun size={14} aria-hidden className="absolute top-1/2 right-2.5 -translate-y-1/2" />
      <span
        aria-hidden
        className={cx(
          "key absolute top-1 bottom-1 left-1 flex aspect-square items-center justify-center rounded-full text-ink [--deep:1px] !transition-[left,transform] !duration-(--motion-base)",
          light &&
            "left-[calc(100%-var(--spacing)*8)] pointer-coarse:left-[calc(100%-var(--spacing)*11)]",
        )}
      >
        {light ? <Sun size={15} /> : <Moon size={15} />}
      </span>
    </button>
  );
}

const LOOKS = [
  { value: "light", label: "Light", icon: <Sun size={16} aria-hidden /> },
  { value: "dark", label: "Dark", icon: <Moon size={16} aria-hidden /> },
  { value: "system", label: "Auto", icon: <Monitor size={16} aria-hidden /> },
] as const;

export function LookPicker() {
  const { theme, set } = useLook();
  return <Tabs<Theme> label="Look" value={theme} onChange={set} options={LOOKS} />;
}
