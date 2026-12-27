import { Image } from "expo-image";
import onDark from "@/assets/images/alita-mark-on-dark.png";
import onLight from "@/assets/images/alita-mark-on-light.png";
import { useScheme } from "@/lib/theme";

export function Mark({ size = 32 }: { size?: number }) {
  return (
    <Image
      source={useScheme() === "dark" ? onDark : onLight}
      style={{ width: size, height: size * 0.926 }}
      contentFit="contain"
      accessibilityLabel="ALITA"
    />
  );
}
