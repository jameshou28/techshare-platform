import type { Metadata } from "next";
import { Bricolage_Grotesque, Public_Sans } from "next/font/google";
import "./globals.css";

const display = Bricolage_Grotesque({ variable: "--font-bricolage", subsets: ["latin"] });
const body = Public_Sans({ variable: "--font-public-sans", subsets: ["latin"] });

// Link previews (iMessage, Slack, etc.) read the Open Graph tags; app/opengraph-image.png is the picture.
// metadataBase turns it into an absolute URL on the deployed domain.
export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_URL || "http://localhost:3000"),
  title: "TechShare Outreach",
  description: "The shared inbox for TechShare's outreach team.",
  icons: { icon: "/icon.svg" },
  openGraph: { title: "TechShare Outreach", description: "The shared inbox for TechShare's outreach team.", siteName: "The TechShare Project", type: "website" },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
