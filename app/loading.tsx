import { Marquee } from "@/components/Marquee";
import { Sticker } from "@/components/Sticker";

export default function Loading() {
  return (
    <div className="min-h-screen flex flex-col justify-between">
      <div className="border-b-4 border-ink bg-cream">
        <div className="mx-auto max-w-6xl px-3 py-2.5 sm:px-6 font-display text-lg sm:text-2xl text-red tracking-wide">
          HOT OR NOT
        </div>
      </div>
      <Marquee text="★ WARMING UP THE ARCADE CABINET ★ SHAKING THE STICKERS INTO PLACE ★" />
      <main className="flex-1 flex flex-col items-center justify-center px-4 py-16 gap-4">
        <Sticker variant="lime" rotate="slight">
          LOADING…
        </Sticker>
        <div
          className="w-56 max-w-full h-5 border-2 border-ink bg-cream-light overflow-hidden retro-shadow-sm"
          role="progressbar"
          aria-label="Page is loading"
        >
          <div className="h-full w-1/3 bg-red animate-marquee-fast" />
        </div>
        <p className="font-mono text-xs text-ink-muted">
          First visit takes a few seconds while the dev server compiles. Hang tight!
        </p>
      </main>
    </div>
  );
}
