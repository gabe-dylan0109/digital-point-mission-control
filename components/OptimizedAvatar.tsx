'use client';

import Image from 'next/image';
import { useState, type ReactNode } from 'react';

interface OptimizedAvatarProps {
  src: string;
  alt: string;
  size: number;
  className?: string;
  /** Rendered when the image fails or src is empty. */
  fallback?: ReactNode;
  /** Use fill layout inside a relative, sized parent. */
  fill?: boolean;
  sizes?: string;
  priority?: boolean;
}

/**
 * next/image wrapper with an error fallback. Matches ProfileModal's Avatar
 * pattern — onError cannot mutate src on next/image, so we swap to fallback.
 */
export default function OptimizedAvatar({
  src,
  alt,
  size,
  className = '',
  fallback = null,
  fill = false,
  sizes,
  priority = false,
}: OptimizedAvatarProps) {
  const [errored, setErrored] = useState(false);

  if (!src || errored) {
    return fallback ? <>{fallback}</> : null;
  }

  if (fill) {
    return (
      <Image
        src={src}
        alt={alt}
        fill
        sizes={sizes ?? `${size}px`}
        priority={priority}
        onError={() => setErrored(true)}
        className={`aspect-square object-cover ${className}`}
      />
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      width={size}
      height={size}
      priority={priority}
      onError={() => setErrored(true)}
      className={`aspect-square object-cover ${className}`}
    />
  );
}
