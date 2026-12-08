import React from 'react';
import { SyncProvider } from '@/lib/syncContext';
import { AuthProvider } from '@/lib/authContext';
import { ThemeProvider } from '@/design-system/themes/theme-provider';
import { RoleBasedThemeProvider } from '@/components/RoleBasedTheme';
import { Header } from '@/components/Header';
import { DemoNavigation } from '@/components/navigation/DemoNavigation';
import { AccessibilityProvider } from '@/components/accessibility/AccessibilityProvider';
import UpdateBanner from '@/components/UpdateBanner';
import { Inter, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});
const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${jakarta.variable}`}
    >
      <head>
        <title>GuruKool – tutor visits and hours, verified</title>
        <meta
          name="description"
          content="Home tutors check in with the child’s face or a QR code. Parents see who came, when, and for how long."
        />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, maximum-scale=5"
        />
        <meta name="theme-color" content="#FAF9F6" />
        <link rel="manifest" href="/manifest.json" />
        <link rel="apple-touch-icon" href="/icon-192x192.png" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta
          name="apple-mobile-web-app-status-bar-style"
          content="black-translucent"
        />
        <meta name="apple-mobile-web-app-title" content="GuruKool" />
      </head>
      <body className="antialiased">
        <UpdateBanner />
        <ThemeProvider defaultTheme="netflix">
          <AuthProvider>
            <RoleBasedThemeProvider>
              <SyncProvider>
                <AccessibilityProvider>{children}</AccessibilityProvider>
              </SyncProvider>
            </RoleBasedThemeProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
