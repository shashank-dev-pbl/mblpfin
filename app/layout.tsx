import type { Metadata } from "next";
import Script from "next/script";
import { headers } from "next/headers";
import { Playfair_Display, Inter, Bricolage_Grotesque, Kalam } from "next/font/google";
import "./globals.css";
import { BRAND } from "@/lib/constants";
import {
  organizationSchema,
  personSchema,
  schemaToJson,
} from "@/lib/seo/schema";
import { createClient } from "@/lib/supabase/server";
import { AuthProvider } from "@/components/auth/AuthProvider";
import Navbar from "@/components/sections/Navbar";
import SiteFooter from "@/components/SiteFooter";
import GaTracker from "@/components/analytics/GaTracker";
import { GOOGLE_ADS_ID, resolveGaTarget } from "@/lib/analytics/config";

// GA4 property is chosen per request from the hostname (see lib/analytics/config.ts):
// production host → production property; any other host → staging property;
// localhost → GA disabled.

const playfair = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-playfair",
  display: "swap",
  weight: ["400", "500", "600", "700", "800", "900"],
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

// New app UI (tracker): Bricolage Grotesque for interface text, Kalam (handwriting)
// for ledger amounts, entry titles and notes only.
const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-bricolage",
  display: "swap",
});

const kalam = Kalam({
  subsets: ["latin"],
  variable: "--font-kalam",
  display: "swap",
  weight: ["400", "700"],
});

export const metadata: Metadata = {
  title: "MBL PFin — Track Every Rupee. By Voice.",
  description:
    "MBL PFin is a voice AI expense tracker for high-agency, financially prudent individuals. Say it out loud — AI logs it instantly. Free plan available. Android app.",
  metadataBase: new URL(BRAND.url),
  alternates: {
    canonical: BRAND.url,
    types: {
      "application/rss+xml": `${BRAND.url}/feed.xml`,
    },
  },
  icons: {
    icon: { url: "/favicon.svg", type: "image/svg+xml" },
  },
  openGraph: {
    title: "MBL PFin — Track Every Rupee. By Voice.",
    description:
      "Voice AI expense tracker. Say it out loud, AI logs it. Free plan · Android app · Built for high-agency individuals.",
    url: BRAND.url,
    siteName: BRAND.name,
    type: "website",
    images: [
      {
        url: `${BRAND.url}/images/og-image.jpg`,
        width: 1200,
        height: 630,
        alt: "MBL PFin — Track Every Rupee. By Voice.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "MBL PFin — Track Every Rupee. By Voice.",
    description:
      "Voice AI expense tracker. Say it out loud, AI logs it. Free plan · Android app · Built for high-agency individuals.",
    images: [`${BRAND.url}/images/og-image.jpg`],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const reqHeaders = await headers();
  const { id: GA_ID, isProduction } = resolveGaTarget(
    reqHeaders.get("x-forwarded-host") ?? reqHeaders.get("host")
  );
  // Read the Supabase session server-side from cookies. We pass the resulting
  // user (or null) into AuthProvider as initialUser, so the Navbar and any
  // other client component can call useUser() and get the correct identity
  // on the very first paint — no client-side flicker between "anonymous" and
  // "signed in". The provider then subscribes to onAuthStateChange to stay
  // in sync with future sign-ins / sign-outs / token refreshes.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <html lang="en" className={`${playfair.variable} ${inter.variable} ${bricolage.variable} ${kalam.variable}`}>
      <head>
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        {/* Note: per-page canonicals are injected automatically by Next.js
            via metadata.alternates.canonical on each page. Do NOT add a
            site-wide <link rel="canonical"> here — it would override every
            page's canonical with the homepage URL. */}

        {/* Site-wide structured data: Organization + Person (Vimal).
            Article / WebApplication / FAQ schemas are injected per-page. */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: schemaToJson(organizationSchema()),
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: schemaToJson(personSchema()),
          }}
        />

      </head>
      <body>
        {/* Google Analytics 4 — gtag.js.
            Property is selected by hostname (production vs staging); disabled on localhost.
            next/script with strategy="afterInteractive" ensures it doesn't
            block initial render. Same GA4 property powers the Flutter app
            via Firebase Analytics — one dashboard, web + Android. */}
        {GA_ID && (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`}
              strategy="afterInteractive"
            />
            <Script id="ga4-init" strategy="afterInteractive">
              {`
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());
                gtag('config', '${GA_ID}', { anonymize_ip: true });
                ${isProduction ? `gtag('config', '${GOOGLE_ADS_ID}');` : ""}
              `}
            </Script>
          </>
        )}

        {/* Global app shell:
            - AuthProvider exposes useUser() to every client component below.
            - Navbar is sticky and present on every route (marketing + tracker).
            - SiteFooter renders the marketing Footer on content pages and
              hides itself inside /tracker/* (logged-in product chrome).
            Individual pages should no longer render their own Navbar/Footer. */}
        <GaTracker />
        <AuthProvider initialUser={user}>
          <Navbar />
          {children}
          <SiteFooter />
        </AuthProvider>
      </body>
    </html>
  );
}
