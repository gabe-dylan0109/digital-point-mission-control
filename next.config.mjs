/** @type {import('next').NextConfig} */
const nextConfig = {
  // Next.js 14 defaults Server Action bodies to 1 MB. Armory uploads travel
  // as FormData through createArmoryAsset (25 MiB bucket ceiling), so the
  // default rejected every real document with an opaque body-size error
  // before Storage RLS or MIME checks ever ran. 28 MB covers 25 MiB plus
  // multipart overhead. The bucket file_size_limit remains the enforcement
  // point; this only lets the bytes reach it.
  experimental: {
    serverActions: {
      bodySizeLimit: '28mb',
    },
  },
  images: {
    // next/image refuses any remote host not listed here, failing at runtime
    // with "Invalid src prop … hostname is not configured under images in
    // your next.config.js". Avatars uploaded to the `avatars` Supabase
    // Storage bucket are served from this host, so ProfileModal.tsx's
    // <Image> avatars would throw without this entry.
    //
    // BREAK FOUND AND FIXED — avatar pipeline audit.
    //
    // This allow-list was written when `avatars` was a PUBLIC bucket, and it
    // scoped next/image to `/storage/v1/object/public/**` only. Hardening
    // Wave 1 made the bucket PRIVATE, so avatars are now served from
    // `/storage/v1/object/sign/**` — a path this list did not admit. Every
    // <Image> avatar in ProfileModal.tsx would therefore have thrown
    // "Invalid src prop … hostname is not configured" at runtime: the
    // security change and this config were in direct contradiction.
    //
    // Both paths are listed. `sign/` is what avatars use today; `public/` is
    // retained because armory_assets objects and any legacy public URL still
    // resolve through it, and removing it would break those instead.
    //
    // Still scoped by pathname rather than opened to the whole host, so
    // next/image cannot be pointed at arbitrary project endpoints.
    //
    // NOTE ON CACHING: a signed URL carries a `token` query parameter that
    // changes on every mint, so next/image treats each mint as a distinct
    // source and will not serve a stale image after re-upload. The 1-hour TTL
    // is unaffected — the optimizer fetches the object once while the token
    // is valid and caches the OPTIMIZED result, so a displayed avatar does
    // not vanish when the token expires mid-session.
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'skamkklzatgrqjozgetu.supabase.co',
        pathname: '/storage/v1/object/sign/**',
      },
      {
        protocol: 'https',
        hostname: 'skamkklzatgrqjozgetu.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },
};

export default nextConfig;
