"use client";

import Image from 'next/image';
// ES6 static imports so Webpack resolves both files at compile time — a
// renamed/missing/mis-cased asset fails the build loudly instead of a
// silent runtime 404 (the real risk on a case-sensitive Linux/Vercel
// deploy from what's currently a case-insensitive Windows dev machine).
// Naming reflects which mode each file actually renders correctly for
// (verified against the image contents, not assumed — logo.png renders
// "DIGITAL" in white, so it reads on a DARK background; logo2-01.png
// renders it in solid black, so it reads on a LIGHT background). This is
// the reverse of a naming scheme a prior directive for this exact fix
// specified — swapping it would put the white-on-dark logo on the light
// background and vice versa.
import logoForDarkMode from '../public/logos/logo.png';
import logoForLightMode from '../public/logos/logo2-01.png';

interface LogoProps {
  dark?: boolean;
  size?: string;
}

export default function Logo({ dark = false, size = 'h-40' }: LogoProps) {
  return (
    <Image
      src={dark ? logoForDarkMode : logoForLightMode}
      alt="Digital Point"
      priority
      // transition-transform (not `transition-all`) so ONLY the scale is
      // animated — `all` would also animate any future colour/opacity change
      // on this element and make a theme switch visibly lag.
      // will-change-transform promotes it to its own compositor layer, which
      // keeps the scale off the main thread; without it a 1.05 scale on a
      // large PNG can jank the whole sidebar on a low-end display.
      className={`${size} w-auto flex-shrink-0 cursor-pointer transition-transform duration-300 will-change-transform hover:scale-105`}
    />
  );
}
