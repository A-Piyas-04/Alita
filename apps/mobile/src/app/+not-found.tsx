import { router } from "expo-router";
import { Page, Title } from "@/components/page";
import { Button, Empty } from "@/components/ui";

export default function NotFound() {
  return (
    <Page nested>
      <Title nested>Nothing here</Title>
      <Empty action={<Button onPress={() => router.replace("/today")}>Go to Today</Button>}>
        This link doesn’t lead anywhere in ALITA.
      </Empty>
    </Page>
  );
}
