import { type Profile, type ProfilePatch, keys, messageOf } from "@alita/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/toast";
import { calls } from "@/lib/data";

export type Save = (patch: ProfilePatch) => void;
export interface Part {
  me: Profile;
  save: Save;
}

/** Every control saves itself. The screen shows the new value at once and goes back if it fails. */
export function useSave() {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (patch: ProfilePatch) => calls.updateMe(patch),
    onMutate: async (patch) => {
      await client.cancelQueries({ queryKey: keys.me });
      const before = client.getQueryData<Profile>(keys.me);
      if (before) client.setQueryData(keys.me, { ...before, ...patch });
      return { before };
    },
    onSuccess: (me) => {
      client.setQueryData(keys.me, me);
      void client.invalidateQueries({ queryKey: keys.today });
      void client.invalidateQueries({ queryKey: keys.planner });
    },
    onError: (error, _patch, context) => {
      if (context?.before) client.setQueryData(keys.me, context.before);
      toast({ text: messageOf(error), bad: true });
    },
  });
}
