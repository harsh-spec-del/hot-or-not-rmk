import React from "react";
import { clsx } from "clsx";

interface RetroButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "red" | "lime" | "green" | "cream" | "ink";
  size?: "sm" | "md" | "lg" | "xl";
  shadow?: "sm" | "md" | "lg";
}

export function RetroButton({
  children,
  variant = "red",
  size = "md",
  shadow = "md",
  className,
  disabled,
  ...props
}: RetroButtonProps) {
  const variantStyles = {
    red: "bg-red text-cream hover:bg-red-light border-ink",
    lime: "bg-lime text-ink hover:bg-lime-dark border-ink",
    green: "bg-green text-cream hover:bg-green-light border-ink",
    cream: "bg-cream text-ink hover:bg-cream-dark border-ink",
    ink: "bg-ink text-cream hover:bg-ink-light border-ink",
  }[variant];

  const sizeStyles = {
    sm: "px-3 py-1.5 text-xs font-bold",
    md: "px-5 py-2.5 text-sm font-bold",
    lg: "px-6 py-3.5 text-base font-display tracking-wide",
    xl: "px-8 py-5 text-xl font-display tracking-wide",
  }[size];

  const shadowStyles = {
    sm: "retro-shadow-sm active:translate-x-[1px] active:translate-y-[1px] active:shadow-none",
    md: "retro-shadow active:translate-x-[2px] active:translate-y-[2px] active:shadow-sm",
    lg: "retro-shadow-lg active:translate-x-[4px] active:translate-y-[4px] active:shadow-sm",
  }[shadow];

  return (
    <button
      className={clsx(
        "inline-flex items-center justify-center border-2 font-body transition-transform duration-75 select-none focus:outline-none",
        variantStyles,
        sizeStyles,
        !disabled && shadowStyles,
        disabled && "opacity-50 cursor-not-allowed",
        className
      )}
      disabled={disabled}
      {...props}
    >
      {children}
    </button>
  );
}
