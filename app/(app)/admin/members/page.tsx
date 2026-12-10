import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { SubmitButton } from "@/components/SubmitButton";
import { inviteMember, setActive, setNeedsApproval, setRole } from "./actions";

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
    .select("id, email, name, role, active, user_id, needs_approval")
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
        <label className="flex items-center gap-1 pb-1.5 text-sm">
          <input type="checkbox" name="needsApproval" /> Needs approval to send
        </label>
        <SubmitButton pendingText="Inviting…" className="btn btn-primary">Invite</SubmitButton>
      </form>
      <p className="text-xs text-muted">
        Invited people sign in with Google or an email link using this exact address.
        With <strong>approval</strong> on, a member&apos;s emails wait under Approvals until an admin sends them. Admins never need approval.
      </p>

      {/* overflow-x-auto: on a phone the table scrolls inside its card instead of widening the page */}
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm whitespace-nowrap [&_td]:px-4 [&_th]:px-4">
          <thead className="border-b border-ink text-xs tracking-wider text-muted uppercase">
            <tr><th className="py-2">Email</th><th>Name</th><th>Role</th><th>Approval</th><th>Status</th><th /></tr>
          </thead>
          <tbody>
            {members?.map((m) => (
              <tr key={m.id} className="border-b border-ink/15">
                <td className="py-2">{m.email}</td>
                <td>{m.name}</td>
                <td>
                  {/* The button names the action; the current role is plain text next to it. */}
                  <span className="flex items-center gap-2">
                    <span className="capitalize">{m.role}</span>
                    {m.id !== me.id && (
                      <form action={setRole}>
                        <input type="hidden" name="id" value={m.id} />
                        <input type="hidden" name="role" value={m.role === "admin" ? "member" : "admin"} />
                        <SubmitButton pendingText="Saving…" className="btn btn-secondary px-3 py-0.5 text-xs">
                          {m.role === "admin" ? "Make member" : "Make admin"}
                        </SubmitButton>
                      </form>
                    )}
                  </span>
                </td>
                <td>
                  {m.role === "admin" ? <span className="text-muted">—</span> : (
                    <form action={setNeedsApproval}>
                      <input type="hidden" name="id" value={m.id} />
                      <input type="hidden" name="on" value={String(!m.needs_approval)} />
                      <button
                        aria-pressed={m.needs_approval}
                        className={`btn px-3 py-0.5 text-xs ${m.needs_approval ? "btn-primary" : "btn-secondary"}`}
                        title={m.needs_approval ? "Click to let them send without approval" : "Click to require an admin's OK on their emails"}
                      >
                        {m.needs_approval ? "Required" : "Not required"}
                      </button>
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
    </div>
  );
}
