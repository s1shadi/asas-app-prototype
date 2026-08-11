import { notFound } from "next/navigation";
import { requireChatGPTUser } from "../chatgpt-auth";
import { getServerEnv } from "../../server-env";
import SecurityTestClient from "./security-test-client";
import {
  isSecurityHarnessEnabled,
  SECURITY_HARNESS_PATH,
} from "./harness-policy";

export const dynamic = "force-dynamic";

async function stableIdentityLabel(providerSubject: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(providerSubject),
  );
  const prefix = Array.from(new Uint8Array(digest).slice(0, 5), (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
  return `session-${prefix}`;
}

export default async function SecurityTestPage() {
  if (!isSecurityHarnessEnabled(getServerEnv())) notFound();

  const user = await requireChatGPTUser(SECURITY_HARNESS_PATH);
  const identityLabel = await stableIdentityLabel(user.id);

  return <SecurityTestClient identityLabel={identityLabel} />;
}
