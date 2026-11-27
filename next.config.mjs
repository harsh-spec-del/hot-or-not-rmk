/** @type {import('next').NextConfig} */
const nextConfig = {
  // Static export: the site is hosted as plain files on Firebase Hosting
  // (Spark/free tier has no Node server). Every page is a client component
  // that talks straight to Supabase, so nothing here needs a runtime.
  output: "export",
  reactStrictMode: true,
  images: {
    // Static hosting has no Next image optimizer, so <Image> renders the raw
    // file. Photos are already WebP <= 70 KB that we cropped ourselves.
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
      },
    ],
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 31536000,
  },
  // NOTE: headers() is not honoured by `next build` with output:"export".
  // The security and cache headers live in firebase.json instead, where
  // Firebase Hosting actually applies them.
};

export default nextConfig;
