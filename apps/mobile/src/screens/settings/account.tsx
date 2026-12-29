import { PRIVACY, messageOf } from "@alita/api-client";
import { useMutation } from "@tanstack/react-query";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useState } from "react";
import { T } from "@/components/text";
import { useToast } from "@/components/toast";
import { Button, Field, Input, Stack, Wrap } from "@/components/ui";
import { calls } from "@/lib/data";
import { signOut, unsent } from "@/lib/session";
import type { Part } from "@/lib/save";

const WORDS = "delete everything";

/** Android has no download folder for apps, so the file goes wherever the user sends it. */
async function shareExport() {
  const data = await calls.exportData();
  const file = new File(Paths.cache, "alita-export.json");
  file.create({ overwrite: true });
  file.write(JSON.stringify(data, null, 2));
  try {
    await Sharing.shareAsync(file.uri, {
      mimeType: "application/json",
      dialogTitle: "Save everything ALITA knows",
    });
  } finally {
    file.delete();
  }
}

export function AccountPart({ me }: Part) {
  const toast = useToast();
  const [typed, setTyped] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [losing, setLosing] = useState(0);
  const fail = (error: unknown) => toast({ text: messageOf(error), bad: true });
  const save = useMutation({ mutationFn: shareExport, onError: fail });
  const leave = useMutation({ mutationFn: calls.leave, onSuccess: signOut, onError: fail });
  return (
    <Stack gap={20}>
      <T tone="muted">{PRIVACY}</T>
      <T size="label" tone="muted">
        With a paid Gemini key, Google says it doesn’t use your content to improve its products.
        ALITA works the same either way.
      </T>
      <Wrap>
        <Button busy={save.isPending} onPress={() => save.mutate()}>
          Download everything
        </Button>
        <Button onPress={() => (unsent() ? setLosing(unsent()) : void signOut())}>Sign out</Button>
      </Wrap>
      {losing > 0 && (
        <Stack gap={12}>
          <T accessibilityLiveRegion="polite">
            {losing === 1 ? "One thing you wrote hasn’t" : `${losing} things you wrote haven’t`}{" "}
            reached me yet. Signing out deletes {losing === 1 ? "it" : "them"} from this phone.
          </T>
          <Wrap>
            <Button small onPress={() => setLosing(0)}>
              Stay signed in
            </Button>
            <Button small look="danger" onPress={() => void signOut()}>
              Sign out anyway
            </Button>
          </Wrap>
        </Stack>
      )}
      <T size="label" tone="faint">
        Signed in as {me.email}
      </T>
      {leaving ? (
        <Stack>
          <T>
            This deletes your account and everything in it, for good. Download your data first if
            you want to keep it.
          </T>
          <Field label={`Type “${WORDS}” to go on`}>
            <Input
              accessibilityLabel={`Type “${WORDS}” to go on`}
              autoCapitalize="none"
              autoCorrect={false}
              value={typed}
              onChangeText={setTyped}
            />
          </Field>
          <Wrap>
            <Button
              look="danger"
              disabled={typed.trim().toLowerCase() !== WORDS}
              busy={leave.isPending}
              onPress={() => leave.mutate()}
            >
              Delete my account
            </Button>
            <Button onPress={() => setLeaving(false)}>Keep my account</Button>
          </Wrap>
        </Stack>
      ) : (
        <Button look="danger" style={{ alignSelf: "flex-start" }} onPress={() => setLeaving(true)}>
          Delete my account
        </Button>
      )}
    </Stack>
  );
}
