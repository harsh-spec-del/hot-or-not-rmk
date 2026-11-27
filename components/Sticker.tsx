import React from "react";
import { clsx } from "clsx";

interface StickerProps {
  children: React.ReactNode;
  variant?: "lime" | "red" | "green" | "cream" | "ink";
  rotate?: "left" | "right" | "none" | "slight";
  size?: "sm" | "md" | "lg";
  className?: string;
}

export function Sticker({
  children,
  variant = "lime",
  rotate = "left",
  size = "md",
  className,
}: StickerProps) {
  const variantStyles = {
    lime: "bg-lime text-ink border-ink",
    red: "bg-red text-cream border-ink",
    green: "bg-green text-cream border-ink",
    cream: "bg-cream text-ink border-ink",
    ink: "bg-ink text-cream border-ink",
  }[variant];

  const rotateStyles = {
    left: "-rotate-2",
    right: "rotate-2",
    slight: "rotate-1",
    none: "rotate-0",
  }[rotate];

  const sizeStyles = {
    sm: "text-xs px-2 py-0.5",
    md: "text-sm px-3 py-1",
    lg: "text-base px-4 py-1.5",
  }[size];

  return (
    <span
      className={clsx(
        "inline-flex items-center font-sticker font-bold border-2 retro-shadow-sm select-none uppercase tracking-wide",
        variantStyles,
        rotateStyles,
        sizeStyles,
        className
      )}
    >
      {children}
    </span>
  );
}
