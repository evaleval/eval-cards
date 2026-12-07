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
      {
        source: "/help/cross-post-to-hugging-face",
        destination: "https://huggingface.co/blog/eee-community-evals",
        permanent: false,
      },
      {
        source: "/help/evaluation-researchers",
        destination: "/help/technical-researchers",
        permanent: false,
      },
      {
        source: "/help/model-developers",
        destination: "/help/technical-researchers",
        permanent: false,
      },
      { source: "/help/policymakers", destination: "/help/policy-analysts", permanent: false },
      { source: "/help/general-public", destination: "/about#guides", permanent: false },
      { source: "/help/journalists", destination: "/about#guides", permanent: false },
    ]
  },
  experimental: {
    // SWC server minifier miscompiles the detail pages → prod-only 500. Server-only flag.
    serverMinification: false,
    optimizePackageImports: ["lucide-react", "recharts", "date-fns"],
  },
}

export default nextConfig
