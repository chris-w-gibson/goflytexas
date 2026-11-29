import type { ReactNode } from 'react';
import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import { LEGAL } from '@/lib/legal';

/** The shared frame of the privacy policy and the terms: plain text, readable on a phone. */
export default function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="min-h-screen">
      <Navigation />
      <section className="bg-navy-900 pt-24 pb-10">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <h1 className="text-3xl md:text-4xl font-bold text-white">{title}</h1>
          <p className="text-navy-200 mt-2 text-sm">Effective {LEGAL.effective}</p>
        </div>
      </section>
      <section className="py-12 bg-white">
        <div
          className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 text-slate-700 leading-relaxed
            [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-navy-900 [&_h2]:mt-10 [&_h2]:mb-3
            [&_p]:mb-4 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-4 [&_li]:mb-1.5
            [&_a]:text-sky-700 [&_a]:underline"
        >
          {children}
        </div>
      </section>
      <Footer />
    </main>
  );
}
