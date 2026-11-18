import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Nexus Sovereign OS — Control Plane & 60fps Telemetry Mesh',
  description:
    'Sovereign AI Control Plane, Multi-Agent DAG Orchestrator, FinOps Semantic Gateway & 60fps Ecosystem Telemetry Mesh.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-slate-950 text-slate-100 font-sans antialiased bg-tactical-grid selection:bg-cyan-400/25 selection:text-cyan-100">
        {children}
      </body>
    </html>
  );
}
