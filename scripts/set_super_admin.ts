import "dotenv/config";
import { createClient } from "@supabase/supabase-js";

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) {
    console.error("Usage: npx tsx scripts/set_super_admin.ts <email>");
    process.exit(1);
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.");
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: profile, error: fetchError } = await supabase
    .from("profiles")
    .select("id, email, role")
    .eq("email", email)
    .maybeSingle();

  if (fetchError) {
    console.error("Database lookup failed:", fetchError.message);
    process.exit(1);
  }

  if (!profile) {
    console.error(`No profile found for ${email}.`);
    process.exit(1);
  }

  const { error: updateError } = await supabase
    .from("profiles")
    .update({ role: "ADMIN" })
    .eq("id", profile.id);

  if (updateError) {
    console.error("Failed to update role:", updateError.message);
    process.exit(1);
  }

  console.log(`Updated ${profile.email} (${profile.id}) to Super Admin (role = ADMIN).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
