import type { Metadata } from 'next';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import { Providers } from '@/components/providers';
import './globals.css';

export const metadata: Metadata = {
  title: 'SocialGuard — Zero-Trust Multi-Tenant Social Media Operations',
  description:
    'Multi-tenant social media management platform engineered with defense-in-depth RBAC, OAuth 2.0/OIDC, hardened REST & GraphQL APIs, and least-privilege MCP AI agents.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans min-h-screen bg-[#F7F6F3] text-[#141413]">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
