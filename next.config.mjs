/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    // next/image refuses any remote host not listed here, failing at runtime
    // with "Invalid src prop … hostname is not configured under images in
    // your next.config.js". Avatars uploaded to the `avatars` Supabase
    // Storage bucket are served from this host, so ProfileModal.tsx's
    // <Image> avatars would throw without this entry.
    //
    // Scoped to the public object path rather than the whole host: signed/
    // private Storage URLs and every other endpoint on the project domain
    // stay outside what next/image will fetch and cache.
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'skamkklzatgrqjozgetu.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },
};

export default nextConfig;
