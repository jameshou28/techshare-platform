import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { inviteMember, setActive, setRole } from "./actions";

export default function MembersPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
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
      <div>
        <p className="eyebrow">Admin</p>
        <h1 className="page-title">Members</h1>
      </div>

      <form action={inviteMember} className="card flex flex-wrap items-end gap-3 p-4">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Email
          <input name="email" type="email" required className="field py-1.5" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Name
          <input name="name" className="field py-1.5" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Role
          <select name="role" className="field py-1.5">
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <button className="btn btn-primary">Invite</button>
      </form>
      <p className="text-xs text-muted">
        Invited people sign in with Google or an email link using this exact address.
      </p>

      <table className="card w-full text-left text-sm [&_td]:px-4 [&_th]:px-4">
        <thead className="border-b border-ink text-xs tracking-wider text-muted uppercase">
          <tr><th className="py-2">Email</th><th>Name</th><th>Role</th><th>Status</th><th /></tr>
        </thead>
        <tbody>
          {members?.map((m) => (
            <tr key={m.id} className="border-b border-ink/15">
              <td className="py-2">{m.email}</td>
              <td>{m.name}</td>
              <td>
                {m.id === me.id ? <span className="capitalize">{m.role}</span> : (
                  <form action={setRole}>
                    <input type="hidden" name="id" value={m.id} />
                    <input type="hidden" name="role" value={m.role === "admin" ? "member" : "admin"} />
                    <button className="btn btn-secondary px-3 py-0.5 text-xs capitalize" title="Click to switch role">{m.role}</button>
                  </form>
                )}
              </td>
              <td>{!m.active ? "Removed" : m.user_id ? "Active" : "Invited"}</td>
              <td className="text-right">
                {m.id !== me.id && (
                  <form action={setActive}>
                    <input type="hidden" name="id" value={m.id} />
                    <input type="hidden" name="active" value={String(!m.active)} />
                    <button className={`font-semibold hover:underline ${m.active ? "text-red-700" : "text-sage-dark"}`}>{m.active ? "Remove" : "Restore"}</button>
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
