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

export const Mark = ({ size = 32 }: { size?: number }) => (
  <Pair
    dark="/brand/alita-mark-on-dark.svg"
    light="/brand/alita-mark-on-light.svg"
    width={size}
    height={Math.round(size * 0.926)}
  />
);

export const FullLogo = () => (
  <Pair
    dark="/brand/alita-full-original-art-black.png"
    light="/brand/alita-full-on-light.svg"
    width={320}
    height={320}
    className="mx-auto h-auto w-full max-w-72"
  />
);
