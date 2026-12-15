import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { SubmitButton } from "@/components/SubmitButton";
import { decideRequest, inviteMember, setActive, setAlias, setNeedsApproval, setRole, unblock } from "./actions";
import { outreachAddress } from "@/lib/outbound";
import { LocalTime } from "@/components/LocalTime";

// Loads per-user data before showing anything (no Loading fallback; see app/(app)/layout.tsx).
export const instant = false;

export default function MembersPage({ searchParams }: { searchParams: Promise<{ alias?: string; a?: string }> }) {
  return (
    <Members searchParams={searchParams} />
  );
}

async function Members({ searchParams }: { searchParams: Promise<{ alias?: string; a?: string }> }) {
  const { alias: aliasError, a: tried } = await searchParams;
  const domain = outreachAddress().split("@")[1];
  const me = await requireAdmin();
  const supabase = await supabaseServer();
  const [{ data: members }, { data: requests }] = await Promise.all([
    supabase.from("members").select("id, email, name, alias, role, active, user_id, needs_approval").order("created_at"),
    supabase.from("access_requests").select("id, email, name, note, status, created_at").in("status", ["pending", "blocked"]).order("created_at"),
  ]);
  const pending = await Promise.all(
    (requests ?? []).filter((r) => r.status === "pending").map(async (r) => {
      const { data } = await supabase.rpc("suggest_alias", { p_name: r.name });
      return { ...r, alias: (data as string | null) ?? "" };
    }),
  );
  const blocked = (requests ?? []).filter((r) => r.status === "blocked");

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <p className="eyebrow">Admin</p>
        <h1 className="page-title">Members</h1>
      </div>

      {pending.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-display text-xl font-bold">Asking to join</h2>
          {pending.map((r) => (
            <div key={r.id} className="card flex flex-col gap-3 p-4 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <span><strong>{r.name}</strong> <span className="text-muted">{r.email}</span></span>
                <span className="text-muted"><LocalTime iso={r.created_at} /></span>
              </div>
              {r.note && <p className="border-l-2 border-line pl-3">{r.note}</p>}
              <form action={decideRequest} className="flex flex-wrap items-center gap-3">
                <input type="hidden" name="id" value={r.id} />
                <label className="flex w-full flex-wrap items-center gap-1 font-semibold">
                  Their email
                  <input
                    name="alias" required defaultValue={r.alias} aria-label={`TechShare address for ${r.email}`}
                    pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{0,30}" className="field ml-1 w-28 px-2 py-1 text-sm font-normal"
                  />
                  <span className="font-normal text-muted">@{domain}</span>
                </label>
                <button name="decision" value="approve" className="btn btn-primary">Approve</button>
                <button name="decision" value="reject" formNoValidate className="btn btn-secondary">Reject</button>
                <button name="decision" value="block" formNoValidate className="text-sm font-semibold text-red-800 underline underline-offset-4">Reject and block</button>
              </form>
            </div>
          ))}
          <p className="text-xs text-muted">
            Approving adds them as a member with that address and emails them a sign-in link. Change the address first if
            you like. Rejecting sends nothing. Blocking also stops that
            address from asking again.
          </p>
        </section>
      )}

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
        People you invite sign in with a link sent to that exact address. If you turn <strong>approval</strong> on for
        someone, their emails wait under Approvals until an admin sends them. Admins never need approval.
        Everyone gets their own <strong>address</strong> from their first name. New conversations go out from it and replies
        come back to the inbox. Leave it empty to use the shared address. Mail to an old address still arrives for conversations that started on it.
      </p>

      {aliasError && (
        <p role="alert" className="border-l-2 border-red-700 pl-3 text-sm text-red-800">
          {aliasError === "taken"
            ? `${tried}@${domain} already belongs to someone else.`
            : `“${tried}” can't be an address. Use letters, numbers, dots, dashes or underscores, and not a reserved name like info or admin.`}
        </p>
      )}

      {/* overflow-x-auto: on a phone the table scrolls inside its card instead of widening the page */}
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm whitespace-nowrap [&_td]:px-4 [&_th]:px-4">
          <thead className="border-b border-ink text-xs tracking-wider text-muted uppercase">
            <tr><th className="py-2">Email</th><th>Name</th><th>Address</th><th>Role</th><th>Approval</th><th>Status</th><th /></tr>
          </thead>
          <tbody>
            {members?.map((m) => (
              <tr key={m.id} className="border-b border-ink/15">
                <td className="py-2">{m.email}</td>
                <td>{m.name}</td>
                <td>
                  <form action={setAlias} className="flex items-center gap-1">
                    <input type="hidden" name="id" value={m.id} />
                    <input
                      name="alias" defaultValue={m.alias ?? ""} aria-label={`Address for ${m.email}`} placeholder="shared"
                      pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{0,30}" className="field w-24 px-2 py-0.5 text-xs"
                    />
                    <span className="text-xs text-muted">@{domain}</span>
                    <SubmitButton pendingText="…" className="btn btn-secondary px-2 py-0.5 text-xs">Save</SubmitButton>
                  </form>
                </td>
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
      {blocked.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold">Blocked addresses ({blocked.length})</summary>
          <ul className="mt-2 flex flex-col divide-y divide-line border border-line">
            {blocked.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span>{r.name} <span className="text-muted">{r.email}</span></span>
                <form action={unblock}>
                  <input type="hidden" name="id" value={r.id} />
                  <SubmitButton pendingText="Unblocking…" className="btn btn-secondary py-1 text-xs">Unblock</SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
