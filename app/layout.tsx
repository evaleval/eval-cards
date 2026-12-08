import type React from "react"
import type { Metadata } from "next"
import localFont from "next/font/local"
import "./globals.css"

// Self-hosted so the build needs no network. Files are the Google Fonts
// releases (Inter 4.001, Geist Mono 1.701), wght axis only, same weight ranges as
// before; licences beside them.
const inter = localFont({
  src: "./fonts/InterVariable.woff2",
  weight: "300 700",
  variable: "--font-sans-face",
  display: "swap",
})

const geistMono = localFont({
  src: "./fonts/GeistMonoVariable.woff2",
  weight: "400 600",
  variable: "--font-mono-face",
  display: "swap",
})
import { AudienceModeProvider } from "@/components/audience-mode-provider"
import { BackendRefreshListener } from "@/components/backend-refresh-listener"
import { OrgMetadataProvider } from "@/components/org-metadata-provider"
import { QuickStartProvider } from "@/components/quick-start"
import { SiteFooter } from "@/components/site-footer"
import { ThemeProvider } from "@/components/theme-provider"
import { getOrganizationsData } from "@/lib/data-backend"
import { fetchBackendManifest } from "@/lib/hf-data"

const SITE_URL = "https://eval.cards"
const SITE_NAME = "Evaluation Cards"
const SITE_TITLE = "Evaluation Cards — every reported AI benchmark result, in one place"
const SITE_DESCRIPTION =
  "A public reporting layer for AI model and benchmark evaluations, with five trust signals: reproducibility, saturation, provenance, completeness, and comparability."

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_TITLE,
    template: "%s · Evaluation Cards",
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    "AI evaluation",
    "benchmark",
    "model card",
    "reproducibility",
    "EvalEval",
    "Hugging Face",
    "LLM benchmarks",
    "evaluation cards",
  ],
  authors: [{ name: "EvalEval Coalition", url: "https://evalevalai.com" }],
  creator: "EvalEval Coalition",
  publisher: "EvalEval Coalition",
  icons: {
    icon: [
      { url: "/branding/evaleval-mark.svg", type: "image/svg+xml" },
      { url: "/logo-square.png", type: "image/png" },
    ],
    shortcut: "/logo-square.png",
    apple: "/logo-square.png",
  },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    creator: "@huggingface",
  },
  robots: {
    index: true,
    follow: true,
  },
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  // Per-org registry metadata (homepage url, logo, stable canonical id) for the
  // whole app. Small + cached; degrades to {} when the snapshot lacks the
  // organizations sidecar. Drives rename-stable evaluator URLs (slug = id).
  const [orgMetadata, manifest] = await Promise.all([
    getOrganizationsData().catch(() => ({})),
    fetchBackendManifest().catch(() => null),
  ])
  const dataRefreshedAt = manifest?.generated_at ?? null
  return (
    <html
      lang="en"
      className={`${inter.variable} ${geistMono.variable} antialiased`}
      suppressHydrationWarning
    >
      <body className="font-sans">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <AudienceModeProvider>
            <OrgMetadataProvider value={orgMetadata}>
              <QuickStartProvider>
                <BackendRefreshListener />
                {children}
                <SiteFooter dataRefreshedAt={dataRefreshedAt} />
              </QuickStartProvider>
            </OrgMetadataProvider>
          </AudienceModeProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
