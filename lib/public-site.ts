import type { Metadata } from 'next';

export const siteUrl = 'https://uni-desk.myowin.dev/';
export const siteName = 'Uni Desk';
export const publicPaths = ['/', '/developers', '/legal/privacy', '/legal/disclaimer'] as const;

const shareImage = {
  url: '/uni-desk-social.png',
  width: 1200,
  height: 630,
  alt: 'Uni Desk sample chat cites Discover Uni for a three-year University of Bath course and shows that staff joined.',
};

export function publicPageMetadata(path: typeof publicPaths[number], title: string, description: string): Metadata {
  const url = new URL(path, siteUrl);
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { type: 'website', siteName, title, description, url, images: [shareImage] },
    twitter: { card: 'summary_large_image', title, description, images: [shareImage] },
  };
}
