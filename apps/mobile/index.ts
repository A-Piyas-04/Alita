import "./src/lib/polyfills";
// Background jobs must be known before Android starts one of them without a screen.
import "./src/lib/notifications";
import "expo-router/entry";
