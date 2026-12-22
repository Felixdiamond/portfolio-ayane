import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./buttons.css";

const archivo = localFont({
  src: "./fonts/Archivo-VF.woff2",
  variable: "--font-archivo",
  weight: "100 900",
  declarations: [{ prop: "font-stretch", value: "62% 125%" }],
  display: "swap",
  adjustFontFallback: "Arial",
});

const mono = localFont({
  src: "./fonts/JetBrainsMono-VF.woff2",
  variable: "--font-mono",
  weight: "400 700",
  display: "swap",
  preload: false,
});

const SITE = "https://www.felixdawodu.com";
const title = "Felix Dawodu, full-stack and systems engineer";
const description =
  "Felix Dawodu builds the whole stack, glass to copper: interfaces, AI infrastructure and hardware, from Lagos, Nigeria. Take the console apart and see.";

export const viewport: Viewport = {
  themeColor: "#0b0d10",
  viewportFit: "cover",
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  alternates: { canonical: "/" },
  title,
  description,
  authors: [{ name: "Felix Dawodu" }],
  openGraph: {
    title,
    description,
    url: SITE,
    siteName: "Felix Dawodu",
    images: [{ url: "/images/portfolio-og-image.jpg", width: 1200, height: 630, alt: "A smoked-glass handheld console with glowing copper inside, floating in front of the name Felix Dawodu" }],
    locale: "en_US",
    type: "website",
  },
  twitter: { card: "summary_large_image", title, description, images: ["/images/portfolio-og-image.jpg"] },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-192x192.png", sizes: "192x192", type: "image/png" },
    ],
    shortcut: ["/favicon.ico"],
    apple: [{ url: "/favicon-180x180.png", sizes: "180x180", type: "image/png" }],
  },
  manifest: "/site.webmanifest",
};

const person = {
  "@context": "https://schema.org",
  "@type": "Person",
  name: "Felix Dawodu",
  url: SITE,
  jobTitle: "Full-stack and systems engineer",
  address: { "@type": "PostalAddress", addressLocality: "Lagos", addressCountry: "NG" },
  sameAs: ["https://github.com/Felixdiamond", "https://www.linkedin.com/in/felix-dawodu-ba2b08211", "https://x.com/ayanesenpai_"],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-ink="light" className={`${archivo.variable} ${mono.variable}`} suppressHydrationWarning>
      <body>
        {/* Text only hides itself when there is a script around to bring it back */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.dataset.js=1" }} />
        {children}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(person) }} />
      </body>
    </html>
  );
}
