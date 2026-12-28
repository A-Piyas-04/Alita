import Image from "next/image";

/** The logo comes in two drawings. CSS picks one, so there's no flash and no guessing. */
function Pair({
  dark,
  light,
  width,
  height,
  alt = "ALITA",
  className = "",
}: {
  dark: string;
  light: string;
  width: number;
  height: number;
  alt?: string;
  className?: string;
}) {
  const size = { width, height, unoptimized: true, priority: true } as const;
  return (
    <>
      <Image {...size} alt={alt} src={dark} className={`on-dark ${className}`} />
      <Image {...size} alt={alt} src={light} className={`on-light ${className}`} />
    </>
  );
}

export const HorizontalLogo = () => (
  <Pair
    dark="/brand/alita-horizontal-on-dark.svg"
    light="/brand/alita-horizontal-on-light.svg"
    width={160}
    height={32}
  />
);
