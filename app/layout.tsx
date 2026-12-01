import type { Metadata } from 'next';
import './globals.css';
import './admin/admin.css';
import './workspace/workspace.css';
import { themeInitScript } from '@/lib/theme-preference';
import { ThemeSync } from '@/lib/use-theme';

export const metadata: Metadata = {
  title: 'Uni Desk',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <ThemeSync />
        <div className="app-viewport">
          {children}
        </div>
      </body>
    </html>
  );
}
