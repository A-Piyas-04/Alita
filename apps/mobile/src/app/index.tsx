import { Redirect } from "expo-router";
import { useMe } from "@/lib/data";
import { useSession } from "@/lib/session";

export default function Index() {
  const inside = useSession().status === "in";
  const me = useMe(inside);
  if (!inside) return <Redirect href="/sign-in" />;
  return <Redirect href={me.data?.onboarded_at ? "/today" : "/welcome"} />;
}
