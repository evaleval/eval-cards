/** @type {import('next').NextConfig} */
const nextConfig = {
  // output: 'export',
  serverExternalPackages: ["@duckdb/node-api"],
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  // Help and Feedback were merged into About. /help has no fragment in its target
  // so inbound /help#how-to-cite and /help#how-to-contribute keep their anchor.
  async redirects() {
    return [
      { source: "/help", destination: "/about", permanent: true },
      { source: "/feedback", destination: "/about#feedback", permanent: true },
    ]
  },
  experimental: {
    // SWC server minifier miscompiles the detail pages → prod-only 500. Server-only flag.
    serverMinification: false,
    optimizePackageImports: ["lucide-react", "recharts", "date-fns"],
  },
}

export default nextConfig
