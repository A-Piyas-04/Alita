import { render, screen } from "@testing-library/react-native";
import { Mark } from "./logo";

test("the mark has a name", async () => {
  await render(<Mark />);
  expect(screen.getByLabelText("ALITA")).toBeTruthy();
});
