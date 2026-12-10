import type { Metadata, Viewport } from 'next';
import { Suspense, type ReactNode } from 'react';
import './globals.css';
import { Root } from './root';

export const metadata: Metadata = { title: 'Alire · Sales Overview & Tracker', robots: { index: false, follow: false } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

// The application lives in the layout so loaded data and the realtime channel survive navigation.
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="id">
      <body>
        <Suspense fallback={null}>
          <Root />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
