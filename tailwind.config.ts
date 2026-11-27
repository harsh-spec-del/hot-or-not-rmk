import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Strict Retro Tamil Cinema & Arcade Palette
        cream: {
          DEFAULT: "#F4EFE6",
          dark: "#E8E1D5",
          light: "#FAF7F2",
        },
        ink: {
          DEFAULT: "#14110F",
          light: "#2A2522",
          muted: "#5A544F",
        },
        red: {
          DEFAULT: "#E4262B",
          dark: "#B8191E",
          light: "#FF4D52",
        },
        green: {
          DEFAULT: "#1F6F4A",
          dark: "#144A31",
          light: "#2B9966",
        },
        lime: {
          DEFAULT: "#C8F169",
          dark: "#A8D44A",
          light: "#DCF88E",
        },
      },
      fontFamily: {
        display: ["var(--font-display)", "Bagel Fat One", "cursive", "sans-serif"],
        body: ["var(--font-body)", "Familjen Grotesk", "sans-serif"],
        sticker: ["var(--font-sticker)", "Caveat Brush", "cursive"],
      },
      boxShadow: {
        "hard-xs": "1px 1px 0px #14110F",
        "hard-sm": "2px 2px 0px #14110F",
        hard: "4px 4px 0px #14110F",
        "hard-lg": "6px 6px 0px #14110F",
        "hard-xl": "8px 8px 0px #14110F",
        "hard-red": "4px 4px 0px #E4262B",
        "hard-lime": "4px 4px 0px #C8F169",
        "hard-green": "4px 4px 0px #1F6F4A",
      },
      keyframes: {
        marquee: {
          "0%": { transform: "translateX(0%)" },
          "100%": { transform: "translateX(-50%)" },
        },
        wiggle: {
          "0%, 100%": { transform: "rotate(-2deg)" },
          "50%": { transform: "rotate(2deg)" },
        },
        stamp: {
          "0%": { transform: "scale(2) rotate(-12deg)", opacity: "0" },
          "100%": { transform: "scale(1) rotate(-6deg)", opacity: "1" },
        },
        flame: {
          "0%, 100%": { transform: "scale(1) translateY(0)" },
          "50%": { transform: "scale(1.1) translateY(-2px)" },
        },
        shuffle: {
          "0%, 100%": { transform: "translateX(0)" },
          "20%": { transform: "translateX(-7px) rotate(-1deg)" },
          "40%": { transform: "translateX(6px) rotate(1deg)" },
          "60%": { transform: "translateX(-5px)" },
          "80%": { transform: "translateX(4px)" },
        },
        shrink: {
          "0%": { transform: "scaleX(1)" },
          "100%": { transform: "scaleX(0)" },
        },
      },
      animation: {
        marquee: "marquee 16s linear infinite",
        "marquee-fast": "marquee 8s linear infinite",
        wiggle: "wiggle 0.3s ease-in-out infinite",
        stamp: "stamp 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards",
        flame: "flame 0.8s ease-in-out infinite",
        shuffle: "shuffle 0.45s ease-in-out 1",
        shrink: "shrink 1.6s linear forwards",
      },
    },
  },
  plugins: [],
};

export default config;
