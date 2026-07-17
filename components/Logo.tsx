"use client";

interface LogoProps {
  dark?: boolean;
  size?: string;
}

export default function Logo({ dark = false, size = 'h-40' }: LogoProps) {
  const imgSrc = dark ? '/logos/logo.png' : '/logos/logo2-01.png';

  return (
    <img src={imgSrc} alt="Digital Point" className={`${size} w-auto flex-shrink-0`} />
  );
}
