import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Uni Desk',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('theme')==='dark')document.documentElement.classList.add('dark')}catch(e){}" }} />
      </head>
      <body>
        <div className="app-viewport">
          {children}
        </div>
      </body>
    </html>
  );
}
