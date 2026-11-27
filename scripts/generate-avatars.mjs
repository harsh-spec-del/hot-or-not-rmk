import fs from "fs";
import path from "path";

const avatarsDir = path.resolve("./public/avatars");
if (!fs.existsSync(avatarsDir)) {
  fs.mkdirSync(avatarsDir, { recursive: true });
}

const colors = [
  { bg: "#F4EFE6", shirt: "#E4262B", accent: "#C8F169" },
  { bg: "#C8F169", shirt: "#14110F", accent: "#E4262B" },
  { bg: "#1F6F4A", shirt: "#F4EFE6", accent: "#C8F169" },
  { bg: "#E4262B", shirt: "#14110F", accent: "#F4EFE6" },
  { bg: "#F4EFE6", shirt: "#1F6F4A", accent: "#E4262B" },
  { bg: "#C8F169", shirt: "#E4262B", accent: "#14110F" },
  { bg: "#14110F", shirt: "#C8F169", accent: "#E4262B" },
  { bg: "#F4EFE6", shirt: "#14110F", accent: "#1F6F4A" },
  { bg: "#1F6F4A", shirt: "#E4262B", accent: "#F4EFE6" },
  { bg: "#E4262B", shirt: "#C8F169", accent: "#14110F" },
  { bg: "#F4EFE6", shirt: "#E4262B", accent: "#1F6F4A" },
  { bg: "#C8F169", shirt: "#1F6F4A", accent: "#E4262B" },
];

const hairStyles = [
  "M 140 180 Q 200 80 260 180 Q 200 130 140 180 Z",
  "M 130 190 Q 200 90 270 190 L 260 150 Q 200 110 140 150 Z",
  "M 135 175 Q 170 70 265 175 Q 210 120 135 175 Z",
  "M 140 185 Q 200 95 260 185 L 270 140 Q 200 90 130 140 Z",
];

for (let i = 1; i <= 12; i++) {
  const scheme = colors[(i - 1) % colors.length];
  const hair = hairStyles[(i - 1) % hairStyles.length];

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500" width="400" height="500">
  <defs>
    <pattern id="dot-${i}" width="16" height="16" patternUnits="userSpaceOnUse">
      <circle cx="8" cy="8" r="1.5" fill="#14110F" opacity="0.12"/>
    </pattern>
  </defs>

  <!-- Background -->
  <rect width="400" height="500" fill="${scheme.bg}"/>
  <rect width="400" height="500" fill="url(#dot-${i})"/>

  <!-- Thick Border -->
  <rect x="6" y="6" width="388" height="488" fill="none" stroke="#14110F" stroke-width="8"/>

  <!-- Corner Stickers -->
  <rect x="18" y="18" width="60" height="24" fill="${scheme.accent}" stroke="#14110F" stroke-width="3"/>
  <text x="48" y="35" font-family="sans-serif" font-weight="900" font-size="12" fill="#14110F" text-anchor="middle">#${i}</text>

  <!-- Body / Shoulders -->
  <path d="M 80 500 Q 200 340 320 500 Z" fill="${scheme.shirt}" stroke="#14110F" stroke-width="6"/>

  <!-- Neck -->
  <rect x="175" y="270" width="50" height="60" fill="#E8B896" stroke="#14110F" stroke-width="5"/>

  <!-- Head / Face -->
  <ellipse cx="200" cy="210" rx="65" ry="75" fill="#F2C8AA" stroke="#14110F" stroke-width="6"/>

  <!-- Hair -->
  <path d="${hair}" fill="#14110F" stroke="#14110F" stroke-width="4"/>

  <!-- Eyes -->
  <ellipse cx="175" cy="205" rx="7" ry="6" fill="#14110F"/>
  <ellipse cx="225" cy="205" rx="7" ry="6" fill="#14110F"/>

  <!-- Eyeballs shine -->
  <circle cx="177" cy="203" r="2" fill="#F4EFE6"/>
  <circle cx="227" cy="203" r="2" fill="#F4EFE6"/>

  <!-- Eyebrows -->
  <path d="M 160 192 Q 175 186 190 190" stroke="#14110F" stroke-width="4" fill="none"/>
  <path d="M 210 190 Q 225 186 240 192" stroke="#14110F" stroke-width="4" fill="none"/>

  <!-- Smile / Expression -->
  <path d="M 180 245 Q 200 262 220 245" stroke="#14110F" stroke-width="5" fill="none"/>

  <!-- Mustache / Beard for some -->
  ${i % 2 === 0 ? '<path d="M 185 235 Q 200 240 215 235" stroke="#14110F" stroke-width="4" fill="none"/>' : ''}

  <!-- RMK Badge -->
  <g transform="translate(290, 430)">
    <rect x="0" y="0" width="80" height="30" fill="${scheme.accent}" stroke="#14110F" stroke-width="3" transform="rotate(-6)"/>
    <text x="40" y="20" font-family="sans-serif" font-weight="900" font-size="12" fill="#14110F" text-anchor="middle" transform="rotate(-6)">RMKEC</text>
  </g>
</svg>`;

  fs.writeFileSync(path.join(avatarsDir, `avatar${i}.svg`), svg);
}

console.log("Successfully generated 12 retro candidate avatar SVGs!");
