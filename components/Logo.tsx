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
  /**
   * The wordmark is baked into the square PNG (not a separate DOM node).
   * When true, clip to the left graphical mark and hide "DIGITAL POINT".
   */
  markOnly?: boolean;
}

export default function Logo({ dark = false, size = 'h-40', markOnly = false }: LogoProps) {
  const src = dark ? logoForDarkMode : logoForLightMode;

  if (markOnly) {
    // Clip window is 40×40 so it fits the 64px collapsed rail (w-16, px-2).
    // object-[30%_50%] + origin-[30%_50%] + scale-[2.8] pin the viewport on
    // the D-mark (left of the lockup). overflow-hidden crops the wordmark
    // that sits to the right. Scale here is a crop, not decoration — do not
    // strip it with motion-reduce:transform-none or the text would return.
    return (
      <div className="relative h-10 w-10 shrink-0 overflow-hidden">
        <Image
          src={src}
          alt="Digital Point"
          priority
          className="h-10 w-auto max-w-none origin-[30%_50%] scale-[2.8] object-cover object-[30%_50%]"
        />
      </div>
    );
  }

  return (
    <Image
      src={src}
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
