import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  manifest: '/lr.webmanifest',
  title: 'LightRent Pro',
  description: 'Verhuur & planning voor lichtgear',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="nl">
      <body>{children}</body>
    </html>
  )
}
