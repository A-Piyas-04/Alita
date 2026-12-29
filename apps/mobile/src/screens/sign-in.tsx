import { SIGN_IN_WORDS } from "@alita/api-client";
import { Image } from "expo-image";
import { useState } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import onDark from "@/assets/images/alita-full-original-art-transparent.png";
import onLight from "@/assets/images/alita-full-on-light.png";
import { Eye, EyeOff } from "@/components/icons";
import { Table } from "@/components/surface";
import { T } from "@/components/text";
import { Alert, Button, Field, Fold, IconButton, Input, Plate, Stack } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { useScheme } from "@/lib/theme";

const SHORTEST = 8;
const UNREACHABLE = "I couldn't reach the sign-in server. Check your connection and try again.";
const WORDS = {
  in: { title: "Welcome back", go: "Sign in" },
  new: { title: "Create your account", go: "Create account" },
  forgot: { title: "Forgot your password?", go: "Send me a link" },
};
type Mode = keyof typeof WORDS;

export function SignInScreen() {
  const dark = useScheme() === "dark";
  const [mode, setMode] = useState<Mode>("in");
  const isNew = mode === "new";
  const forgot = mode === "forgot";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);
  const ready =
    /\S+@\S+\.\S+/.test(email.trim()) &&
    (forgot || password.length >= (isNew ? SHORTEST : 1)) &&
    (!isNew || Boolean(name.trim()));

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    if (forgot) {
      // The link opens the web app: that is where a new password is chosen.
      const { error: failed } = await supabase.auth.resetPasswordForEmail(email.trim());
      setBusy(false);
      if (failed) setError(SIGN_IN_WORDS[failed.code ?? ""] ?? UNREACHABLE);
      else setNotice("If there's an account for that address, a link is on its way to it.");
      return;
    }
    const who = { email: email.trim(), password };
    const { data, error: failed } = isNew
      ? await supabase.auth.signUp({ ...who, options: { data: { display_name: name.trim() } } })
      : await supabase.auth.signInWithPassword(who);
    setBusy(false);
    if (failed) setError(SIGN_IN_WORDS[failed.code ?? ""] ?? UNREACHABLE);
    else if (!data.session) {
      setNotice("Check your email for a link to confirm your account, then sign in here.");
      setMode("in");
    }
  };
  const turn = (to: Mode) => {
    setMode(to);
    setError(null);
    setNotice(null);
  };
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Table />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 24, gap: 24 }}
        >
          <Image
            source={dark ? onDark : onLight}
            accessibilityLabel="ALITA, Autonomous Layer of Intelligent Thinking Agents"
            contentFit="contain"
            style={{ width: "100%", height: 200 }}
          />
          <T display size="title" accessibilityRole="header">
            {WORDS[mode].title}
          </T>
          <Plate>
            <Stack>
              <Fold open={isNew}>
                <Field label="What should I call you?">
                  <Input
                    accessibilityLabel="What should I call you?"
                    autoComplete="name-given"
                    maxLength={80}
                    value={name}
                    onChangeText={setName}
                  />
                </Field>
              </Fold>
              <Field label="Email">
                <Input
                  accessibilityLabel="Email"
                  autoComplete="email"
                  autoCapitalize="none"
                  keyboardType="email-address"
                  value={email}
                  onChangeText={setEmail}
                />
              </Field>
              {!forgot && (
                <Field
                  label="Password"
                  hint={isNew ? `At least ${SHORTEST} characters.` : undefined}
                >
                  <View style={{ justifyContent: "center" }}>
                    <Input
                      accessibilityLabel="Password"
                      autoComplete={isNew ? "new-password" : "current-password"}
                      autoCapitalize="none"
                      autoCorrect={false}
                      secureTextEntry={!shown}
                      value={password}
                      onChangeText={setPassword}
                      onSubmitEditing={() => void submit()}
                      style={{ paddingRight: 52 }}
                    />
                    <View style={{ position: "absolute", right: 2 }}>
                      <IconButton
                        icon={shown ? EyeOff : Eye}
                        label={shown ? "Hide password" : "Show password"}
                        onPress={() => setShown(!shown)}
                      />
                    </View>
                  </View>
                </Field>
              )}
              {error && <Alert>{error}</Alert>}
              {notice && <Alert tone="muted">{notice}</Alert>}
              <Button look="primary" disabled={!ready} busy={busy} onPress={() => void submit()}>
                {WORDS[mode].go}
              </Button>
            </Stack>
          </Plate>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 20 }}>
            {mode !== "in" && <Turn onPress={() => turn("in")}>Sign in</Turn>}
            {mode !== "new" && <Turn onPress={() => turn("new")}>Create an account</Turn>}
            {mode === "in" && <Turn onPress={() => turn("forgot")}>Forgot your password?</Turn>}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const Turn = ({ children, onPress }: { children: string; onPress: () => void }) => (
  <Pressable
    accessibilityRole="button"
    onPress={onPress}
    style={{ minHeight: 48, justifyContent: "center" }}
  >
    <T size="label" weight="500" style={{ textDecorationLine: "underline" }}>
      {children}
    </T>
  </Pressable>
);
