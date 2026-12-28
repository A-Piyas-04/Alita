import { Image, StyleSheet, View } from "react-native";
import Svg, { Ellipse, G } from "react-native-svg";
import brushed from "@/assets/images/brushed.webp";
import { useColors } from "@/lib/theme";

/** The table everything lies on: brushed metal under one soft lamp, upper left. */
export function Table() {
  const c = useColors();
  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor: c.bg,
          backgroundImage: `linear-gradient(158deg, ${c.sheen}, ${c.bg}00 38%)`,
        },
      ]}
    >
      <Image source={brushed} resizeMode="repeat" style={styles.metal} />
    </View>
  );
}

const ORBITS = [0.34, 0.56, 0.8, 1.06];
/** Orbits engraved in the table, for the chat. A dark line with a light one under it. */
export function Engraved() {
  const c = useColors();
  return (
    <Svg
      pointerEvents="none"
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid meet"
      style={StyleSheet.absoluteFill}
    >
      <G rotation={-24} origin="50, 50">
        {ORBITS.map((r) => (
          <G key={r} fill="none" strokeWidth={0.28}>
            <Ellipse cx={50} cy={50.3} rx={62 * r} ry={34 * r} stroke={c.edge} />
            <Ellipse cx={50} cy={50} rx={62 * r} ry={34 * r} stroke={c.border} />
          </G>
        ))}
      </G>
    </Svg>
  );
}

const styles = StyleSheet.create({
  metal: { position: "absolute", width: "100%", height: "100%" },
});
