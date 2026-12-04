import { SendForm } from "@/components/SendForm";
import { composeAction } from "../send-actions";

const field = "rounded border px-3 py-2";

export default function ComposePage() {
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <h1 className="text-xl font-semibold">New email</h1>
      <SendForm action={composeAction}>
        <label className="flex flex-col gap-1 text-sm">
          To
          <input name="to" type="email" required className={field} placeholder="name@org.org" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Organization (optional)
          <input name="orgName" className={field} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Subject
          <input name="subject" required className={field} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Message
          <textarea name="body" required rows={10} className={field} />
        </label>
        <p className="text-xs text-zinc-500">
          Sent from the outreach address. Our mailing address and a &ldquo;reply STOP&rdquo; line are added automatically.
        </p>
      </SendForm>
    </div>
  );
}
