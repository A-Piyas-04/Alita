declare module "*.png" {
  import type { ImageSourcePropType } from "react-native";
  const source: ImageSourcePropType & number;
  export default source;
}
declare module "*.webp" {
  import type { ImageSourcePropType } from "react-native";
  const source: ImageSourcePropType & number;
  export default source;
}
