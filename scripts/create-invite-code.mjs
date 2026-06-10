import { createHash, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

function readArg(name, fallback = "") {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length) || fallback;
}

function makeInviteCode() {
  return `SL-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${randomBytes(4)
    .toString("hex")
    .toUpperCase()}`;
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const code = readArg("code", makeInviteCode()).trim();
const label = readArg("label", "closed-beta");
const maxUses = Number(readArg("max-uses", "1"));
const expiresAt = readArg("expires-at");

if (!supabaseUrl || !serviceRoleKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}
if (!Number.isInteger(maxUses) || maxUses < 1) {
  console.error("--max-uses must be a positive integer.");
  process.exit(1);
}

const codeHash = createHash("sha256").update(code.toLowerCase()).digest("hex");
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const { error } = await supabase.from("invite_codes").insert({
  code_hash: codeHash,
  label,
  max_uses: maxUses,
  expires_at: expiresAt || null,
});

if (error) {
  console.error(error.message);
  process.exit(1);
}

console.log(`Invite code: ${code}`);
console.log(`Max uses: ${maxUses}`);
if (expiresAt) console.log(`Expires at: ${expiresAt}`);
