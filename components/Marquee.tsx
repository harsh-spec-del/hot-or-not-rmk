import React from "react";

interface MarqueeProps {
  text?: string;
  speed?: "normal" | "fast";
  variant?: "red" | "lime" | "ink";
}

export function Marquee({
  text = "🔥 HOT OR NOT · RMKEC ★ JUDGE RESPONSIBLY (OR DON'T) ★ 100% ANONYMOUS GIRLS ★ ZERO HERD BIAS ★ ELO ENGINE RANKED ★ THE HOTTESTS UPDATED LIVE ★",
  speed = "normal",
  variant = "lime",
}: MarqueeProps) {
  const bgStyles = {
    lime: "bg-lime text-ink border-ink",
    red: "bg-red text-cream border-ink",
    ink: "bg-ink text-cream border-ink",
  }[variant];

  const animStyle = speed === "fast" ? "animate-marquee-fast" : "animate-marquee";

  return (
    <div
      className={`w-full overflow-hidden border-y-2 py-1.5 font-display text-sm tracking-wider uppercase select-none ${bgStyles}`}
      aria-label="Campus announcements ticker"
    >
      <div className={`flex w-max whitespace-nowrap ${animStyle}`}>
        <span className="flex items-center">
          <span>{text}</span>
          <span className="mx-4" aria-hidden="true" />
          <span>{text}</span>
          <span className="mx-4" aria-hidden="true" />
        </span>
        <span className="flex items-center" aria-hidden="true">
          <span>{text}</span>
          <span className="mx-4" />
          <span>{text}</span>
          <span className="mx-4" />
        </span>
      </div>
    </div>
  );
}
