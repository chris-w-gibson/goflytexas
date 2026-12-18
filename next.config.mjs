/** @type {import('next').NextConfig} */
const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig = {
  output: 'standalone',
  experimental: {
    // Reading a PDF dropped into Bot Knowledge (lib/pdfText.ts). pdf.js starts its worker by
    // importing `pdf.worker.mjs` from beside itself, by a path it builds at run time. Bundled
    // into the server's chunks it looked for that file among the chunks and every PDF was
    // refused ("Setting up fake worker failed"), so both packages are left out of the bundle
    // and loaded from node_modules. The worker is named here because nothing imports it by a
    // path the build can see: without this line the standalone output leaves it behind.
    serverComponentsExternalPackages: ['pdf-parse', 'pdfjs-dist'],
    outputFileTracingIncludes: {
      '/admin/bot-knowledge': ['./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'],
    },
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
