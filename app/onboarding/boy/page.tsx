"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Header } from "@/components/Header";
import { Marquee } from "@/components/Marquee";
import { Sticker } from "@/components/Sticker";
import { RetroButton } from "@/components/RetroButton";
import { generateBoyStageName, filterProfanity, DEPARTMENTS, YEARS, SECTIONS } from "@/lib/auth-service";
import { moderateCandidatePhoto, cropAndCompressPhoto } from "@/lib/photo-moderation";
import api from "@/lib/api";
import { sounds } from "@/lib/sound";
import { Sparkles, Dices, UploadCloud, CheckCircle2, AlertCircle, Camera, ShieldCheck } from "lucide-react";

export default function BoyOnboardingPage() {
  const router = useRouter();

  // 1. Consent checkbox
  const [consent, setConsent] = useState(false);

  // 2. Stage name
  const [stageName, setStageName] = useState(generateBoyStageName());

  // 3. Controlled dropdowns
  const [year, setYear] = useState<number>(2);
  const [dept, setDept] = useState<string>("CSE");
  const [section, setSection] = useState<string>("A");

  // 4. Photo upload pipeline
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  /** The bytes that actually get uploaded - the preview is only a local URL. */
  const [compressedBlob, setCompressedBlob] = useState<Blob | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [checkPassed, setCheckPassed] = useState(false);
  const [fileSizeKb, setFileSizeKb] = useState<number | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleRollDice = () => {
    sounds.playTap();
    setStageName(generateBoyStageName());
    setError(null);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setCheckPassed(false);
    sounds.playTap();

    if (!e.target.files || e.target.files.length === 0) return;
    const selected = e.target.files[0];
    setFile(selected);
    setCompressedBlob(null);

    setAnalyzing(true);
    try {
      // 1. Run in-browser face moderation & blur detection
      const result = await moderateCandidatePhoto(selected);
      if (!result.passed) {
        sounds.vibrate(80);
        setError(result.error || "Photo verification failed.");
        setAnalyzing(false);
        return;
      }

      // 2. Crop to 4:5 portrait & compress to WebP <= 70 KB
      const compressed = await cropAndCompressPhoto(selected, result.faceBounds);
      setPreviewUrl(compressed.webpDataUrl);
      setCompressedBlob(compressed.webpBlob);
      setFileSizeKb(Math.round(compressed.sizeBytes / 1024));
      setCheckPassed(true);
      sounds.playTap();
    } catch (err: any) {
      setError(err.message || "Failed to process photo");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    sounds.playTap();
    setError(null);

    if (!consent) {
      sounds.vibrate(50);
      setError("You must check the brave consent box to participate.");
      return;
    }

    if (stageName.trim().length < 3 || stageName.trim().length > 30) {
      setError("Stage name must be between 3 and 30 characters.");
      return;
    }

    const check = filterProfanity(stageName);
    if (!check.clean) {
      sounds.vibrate(60);
      setError(check.error || "Inappropriate stage name.");
      return;
    }

    if (!checkPassed || !previewUrl || !compressedBlob) {
      sounds.vibrate(50);
      setError("Please upload a valid, clear frontal photo that passes auto-checks.");
      return;
    }

    setIsSubmitting(true);

    try {
      // A real, signed-in account is mandatory: the storage policy only lets
      // you write inside your own folder, and the RPC only lets a boy onboard.
      const session = await api.getSession();
      if (!session) {
        sounds.vibrate(60);
        setError("Sign in with your RMKEC account first - the photo is stored against your identity.");
        setIsSubmitting(false);
        router.push("/auth?role=boy");
        return;
      }
      if (session.role !== "boy") {
        sounds.vibrate(60);
        setError("Permanent role violation: this account is registered as a girl.");
        setIsSubmitting(false);
        return;
      }

      // 1. Push the compressed portrait to private storage.
      const photo = await api.uploadCandidatePhoto(compressedBlob!);
      if (photo.error) {
        sounds.vibrate(80);
        setError(photo.error);
        setIsSubmitting(false);
        return;
      }

      // 2. Register the candidate against that path.
      const res = await api.onboardBoy(stageName.trim(), year, dept, section, photo.path);

      if (!res.success) {
        sounds.vibrate(80);
        setError(res.error || "Onboarding failed");
        setIsSubmitting(false);
        return;
      }

      sounds.playGoldenDuel();
      router.push("/dashboard");
    } catch (err: any) {
      setError(err.message || "Failed to submit candidate profile");
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between">
      <Header role="boy" />
      <Marquee text="★ BRAVE SOULS ONLY ★ ONE PHOTO PUTS YOU ON STAGE ★ KINDNESS RULE: NO BOTTOM LIST ★" />

      <main className="flex-1 flex flex-col items-center justify-center px-4 py-8 max-w-xl mx-auto w-full">
        <div className="w-full bg-cream border-4 border-ink p-6 sm:p-8 retro-shadow-lg relative">
          <div className="absolute -top-3.5 right-6">
            <Sticker variant="red" size="sm" rotate="left">
              BRAVE CANDIDATE
            </Sticker>
          </div>

          <div className="text-center mb-6">
            <h1 className="font-display text-2xl sm:text-3xl text-ink uppercase tracking-wide">
              Step Into The Arena
            </h1>
            <p className="font-body text-xs sm:text-sm text-ink-muted mt-1 max-w-sm mx-auto">
              Ready to climb the campus leaderboard? Set your stage name and upload your best portrait.
            </p>
          </div>

          {error && (
            <div className="mb-4 p-3 bg-red/10 border-2 border-red text-red text-xs sm:text-sm font-bold flex items-start gap-2 retro-shadow-sm">
              <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6">
            {/* 1. Goofy Brave Consent Checkbox */}
            <div className="p-3.5 bg-cream-dark border-2 border-ink retro-shadow-sm">
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => {
                    setConsent(e.target.checked);
                    setError(null);
                    sounds.playTap();
                  }}
                  className="mt-1 h-5 w-5 rounded-none border-2 border-ink accent-red cursor-pointer"
                  required
                />
                <span className="font-body text-xs sm:text-sm font-bold text-ink leading-snug">
                  I agree strangers from my college will rate my face. I am brave. 🔥
                </span>
              </label>
            </div>

            {/* 2. Stage Name & Generator */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-mono font-bold uppercase text-ink">
                  2. Stage Name (Alias)
                </label>
                <button
                  type="button"
                  onClick={handleRollDice}
                  className="flex items-center gap-1 text-xs font-display text-red hover:underline"
                >
                  <Dices className="h-3.5 w-3.5" />
                  <span>SUGGEST GOOFY NAME 🎲</span>
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={stageName}
                  onChange={(e) => {
                    setStageName(e.target.value);
                    setError(null);
                  }}
                  className="flex-1 px-3 py-2.5 bg-cream-light border-2 border-ink font-display text-base text-ink focus:bg-cream retro-shadow-sm"
                  maxLength={30}
                  required
                />
                <RetroButton
                  type="button"
                  onClick={handleRollDice}
                  variant="red"
                  size="sm"
                  title="Generate new stage name"
                >
                  SUGGEST
                </RetroButton>
              </div>
              <p className="mt-1 text-[11px] font-mono text-ink-muted">
                3-20 characters. Profanity filtered.
              </p>
            </div>

            {/* 3. Controlled Dropdowns (No free text) */}
            <div className="p-4 bg-cream border-2 border-ink space-y-3">
              <span className="block text-xs font-mono font-bold uppercase text-ink">
                3. Your Campus Department & Class
              </span>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-mono text-ink-muted uppercase">Year</label>
                  <select
                    value={year}
                    onChange={(e) => setYear(parseInt(e.target.value, 10))}
                    className="w-full px-2 py-2 bg-cream-light border-2 border-ink font-mono text-xs font-bold text-ink"
                  >
                    {YEARS.map((y) => (
                      <option key={y} value={y}>Year {y}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-mono text-ink-muted uppercase">Department</label>
                  <select
                    value={dept}
                    onChange={(e) => setDept(e.target.value)}
                    className="w-full px-2 py-2 bg-cream-light border-2 border-ink font-mono text-xs font-bold text-ink"
                  >
                    {DEPARTMENTS.map((d) => (
                      <option key={d.code} value={d.code}>{d.code}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-mono text-ink-muted uppercase">Section</label>
                  <select
                    value={section}
                    onChange={(e) => setSection(e.target.value)}
                    className="w-full px-2 py-2 bg-cream-light border-2 border-ink font-mono text-xs font-bold text-ink"
                  >
                    {SECTIONS.map((s) => (
                      <option key={s} value={s}>Sec {s}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* 4. Upload ONE photo with auto-checks */}
            <div className="p-4 bg-cream-dark border-2 border-ink space-y-3">
              <div className="flex items-center justify-between">
                <span className="block text-xs font-mono font-bold uppercase text-ink">
                  4. Upload One Candidate Photo
                </span>
                <span className="text-[10px] font-mono text-ink-muted">4:5 Portrait WebP</span>
              </div>

              {previewUrl ? (
                <div className="flex flex-col items-center">
                  <div className="relative w-40 h-50 border-3 border-ink retro-shadow mb-3 overflow-hidden bg-cream">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={previewUrl}
                      alt="Candidate Preview"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute top-1 right-1 bg-lime text-ink text-[10px] font-mono font-bold px-1 border border-ink">
                      {fileSizeKb} KB
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 text-green-dark text-xs font-bold font-mono mb-2">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Auto-checks passed! Sharp face &lt;= 70 KB</span>
                  </div>

                  <label className="text-xs font-mono font-bold text-red underline cursor-pointer hover:text-ink">
                    Replace Photo
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-ink bg-cream hover:bg-cream-light cursor-pointer select-none transition-colors">
                  <Camera className="h-8 w-8 text-ink-muted mb-2" />
                  <span className="font-display text-sm text-ink">
                    {analyzing ? "ANALYZING FACE & BLUR..." : "CHOOSE A CLEAR FRONTAL PHOTO"}
                  </span>
                  <span className="text-[11px] font-mono text-ink-muted mt-1 text-center">
                    Single face • Min 480px • No sunglasses/masks • Auto-cropped 4:5
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    disabled={analyzing}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            <RetroButton
              type="submit"
              variant="red"
              size="lg"
              className="w-full"
              disabled={isSubmitting || !checkPassed || !consent}
            >
              {isSubmitting ? "LAUNCHING CANDIDATE..." : "PUBLISH PROFILE & ENTER DUELS →"}
            </RetroButton>
          </form>
        </div>
      </main>
    </div>
  );
}
