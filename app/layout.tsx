import type { Metadata } from 'next';
import { Inter, Newsreader } from 'next/font/google';
import './globals.css';
import './admin/admin.css';
import './workspace/workspace.css';
import { themeInitScript } from '@/lib/theme-preference';
import { ThemeSync } from '@/lib/use-theme';
import { ToastProvider } from '@/app/components/ToastProvider';

const sans = Inter({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });
const serif = Newsreader({ subsets: ['latin'], variable: '--font-serif', display: 'swap', adjustFontFallback: false });

export const metadata: Metadata = {
  title: 'Uni Desk',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <ThemeSync />
        <ToastProvider>
          <div className="app-viewport">
            {children}
          </div>
        </ToastProvider>
      </body>
    </html>
  );
}
