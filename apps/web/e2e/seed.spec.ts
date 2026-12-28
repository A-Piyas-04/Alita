import { fill, newUser, runJobs, test } from "./fixtures";

// Makes somebody with a week in progress for the phone tests in apps/mobile/.maestro.
// SEED=1 pnpm --filter web exec playwright test seed
test.skip(!process.env.SEED, "Only when asked for");

test("somebody for the phone", async () => {
  const user = await newUser();
  await fill(user);
  await runJobs(user, "brief.morning");
  await runJobs(user, "signals.scan");
  console.log(`EMAIL=${user.email}`);
});
