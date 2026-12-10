"use client";

import { useFormStatus } from "react-dom";

// A form's submit button that disables itself while the Server Function runs.
export function SubmitButton({ children, pendingText, className }: { children: React.ReactNode; pendingText: string; className: string }) {
  const { pending } = useFormStatus();
  return (
    <button disabled={pending} className={className}>
      {pending ? pendingText : children}
    </button>
  );
}
