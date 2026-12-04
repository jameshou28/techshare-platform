import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { inviteMember, setActive, setRole } from "./actions";

export default function MembersPage() {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
      <Members />
    </Suspense>
  );
}

async function Members() {
  const me = await requireAdmin();
  const supabase = await supabaseServer();
  const { data: members } = await supabase
    .from("members")
    .select("id, email, name, role, active, user_id")
    .order("created_at");

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-xl font-semibold">Members</h1>

      <form action={inviteMember} className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col text-sm">
          Email
          <input name="email" type="email" required className="rounded border px-2 py-1" />
        </label>
        <label className="flex flex-col text-sm">
          Name
          <input name="name" className="rounded border px-2 py-1" />
        </label>
        <label className="flex flex-col text-sm">
          Role
          <select name="role" className="rounded border px-2 py-1">
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <button className="rounded bg-black px-3 py-1.5 text-sm text-white">Invite</button>
      </form>
      <p className="text-xs text-zinc-500">
        Invited people sign in with Google or an email link using this exact address.
      </p>

      <table className="w-full text-left text-sm">
        <thead className="border-b text-zinc-500">
          <tr><th className="py-2">Email</th><th>Name</th><th>Role</th><th>Status</th><th /></tr>
        </thead>
        <tbody>
          {members?.map((m) => (
            <tr key={m.id} className="border-b">
              <td className="py-2">{m.email}</td>
              <td>{m.name}</td>
              <td>
                {m.id === me.id ? m.role : (
                  <form action={setRole}>
                    <input type="hidden" name="id" value={m.id} />
                    <input type="hidden" name="role" value={m.role === "admin" ? "member" : "admin"} />
                    <button className="underline">{m.role}</button>
                  </form>
                )}
              </td>
              <td>{!m.active ? "Removed" : m.user_id ? "Active" : "Invited"}</td>
              <td className="text-right">
                {m.id !== me.id && (
                  <form action={setActive}>
                    <input type="hidden" name="id" value={m.id} />
                    <input type="hidden" name="active" value={String(!m.active)} />
                    <button className="underline">{m.active ? "Remove" : "Restore"}</button>
                  </form>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
