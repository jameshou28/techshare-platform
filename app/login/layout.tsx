// The sign-in and request-access pages share the brand panel on the left.
export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen bg-paper md:grid-cols-[1.2fr_1fr]">
      <section className="flex flex-col justify-between gap-12 border-b border-ink bg-sage p-8 md:border-r md:border-b-0 md:p-14">
        <div className="flex items-center gap-2 font-display text-lg font-bold">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" width={28} height={28} />
          The TechShare Project
        </div>
        <h1 className="font-display text-5xl leading-[1.05] font-extrabold tracking-tight text-ink/75 md:text-7xl">
          Outreach,{" "}
          <span className="bg-sage-light px-2 text-ink">together.</span>
        </h1>
        <p className="max-w-md text-ink">
          The shared inbox for TechShare&apos;s outreach team. New here? Ask to join, and an admin will let you in.
        </p>
      </section>
      <section className="flex items-center justify-center p-6">{children}</section>
    </main>
  );
}
