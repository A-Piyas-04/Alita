import { View } from "react-native";
import { Mark } from "@/components/logo";

export default function Opening() {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
      <Mark size={72} />
    </View>
  );
}
