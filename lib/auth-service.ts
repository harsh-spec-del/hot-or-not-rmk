/**
 * RMKEC Authentication & Identity Service
 * Enforces:
 * - Domain lock strictly to @rmkec.ac.in
 * - Rejection of "+" alias extensions
 * - Single canonical account across both roles
 * - Role immutability
 * - Profanity filter and goofy name generators
 */

export interface CanonicalEmailValidation {
  valid: boolean;
  cleanEmail: string;
  error?: string;
}

const BANNED_WORDS = [
  "abuse", "idiot", "loser", "hate", "kill", "nude", "porn", "sex", "bitch",
  "asshole", "fuck", "bastard", "shit", "slut", "cunt", "dick"
];

/**
 * Identities that may NEVER be registered through the student auth flow.
 * The admin vault owns admin@rmkec.ac.in exclusively, so a stranger cannot
 * sign up at /auth with the admin address and inherit dashboard access.
 */
export const RESERVED_EMAILS = ["admin@rmkec.ac.in"];

/**
 * Cohort lock for this launch: one batch, one department, one contiguous block
 * of roll numbers. Changing the block later means editing these constants and
 * shipping a new migration - not loosening the check.
 */
export const STUDENT_EMAIL_MIN = 0;
export const STUDENT_EMAIL_MAX = 314;
export const STUDENT_EMAIL_RANGE_ERROR =
  "Don't fuck around: only 25CS000-25CS314 @rmkec.ac.in accounts are allowed.";

/** True when the local part is `25cs###` and the number is inside the block. */
export function isStudentEmailInRange(cleanEmail: string): boolean {
  const at = cleanEmail.lastIndexOf("@");
  if (at <= 0) return false;
  const local = cleanEmail.slice(0, at);
  if (!/^25cs\d{3}$/.test(local)) return false;
  const serial = Number(local.slice(-3));
  return serial >= STUDENT_EMAIL_MIN && serial <= STUDENT_EMAIL_MAX;
}

/**
 * The one wording used whenever the chosen role contradicts the roster, so the
 * form, the client guard and the database trigger never disagree.
 */
export function genderMismatchMessage(gender: "boy" | "girl"): string {
  return `Don't fuck around you are a ${gender}`;
}

export function isReservedEmail(rawEmail: string): boolean {
  if (!rawEmail || typeof rawEmail !== "string") return false;
  return RESERVED_EMAILS.includes(rawEmail.trim().toLowerCase());
}

export function validateRmkecEmail(
  rawEmail: string,
  opts: { allowReserved?: boolean } = {}
): CanonicalEmailValidation {
  if (!rawEmail || typeof rawEmail !== "string") {
    return { valid: false, cleanEmail: "", error: "Email address is required." };
  }

  const clean = rawEmail.trim().toLowerCase();

  // Exact single-@ check: reject a@b@rmkec.ac.in and similar
  const atCount = (clean.match(/@/g) || []).length;
  if (atCount !== 1 || !clean.endsWith("@rmkec.ac.in")) {
    return {
      valid: false,
      cleanEmail: clean,
      error: "Access Denied: Only official @rmkec.ac.in email addresses are permitted.",
    };
  }

  const atIdx = clean.lastIndexOf("@");
  const localPart = clean.slice(0, atIdx);
  const domainPart = clean.slice(atIdx + 1);

  if (domainPart !== "rmkec.ac.in") {
    return {
      valid: false,
      cleanEmail: clean,
      error: "Access Denied: Domain must be exactly rmkec.ac.in.",
    };
  }

  if (localPart.includes("+")) {
    return {
      valid: false,
      cleanEmail: clean,
      error: "Access Denied: Email alias (+) is strictly disallowed to prevent multi-accounting.",
    };
  }

  if (localPart.length < 2) {
    return {
      valid: false,
      cleanEmail: clean,
      error: "Invalid email username.",
    };
  }

  // Reserved console identity: only the hardened admin vault may use it.
  if (!opts.allowReserved && RESERVED_EMAILS.includes(clean)) {
    return {
      valid: false,
      cleanEmail: clean,
      error: "This address is reserved for the campus admin console. Use the admin login page.",
    };
  }

  // Cohort lock: this launch accepts 25CS000-25CS314 only. The vault identity
  // is exempt so the admin can still sign in while the student range is closed.
  if (!(opts.allowReserved && RESERVED_EMAILS.includes(clean)) && !isStudentEmailInRange(clean)) {
    return { valid: false, cleanEmail: clean, error: STUDENT_EMAIL_RANGE_ERROR };
  }

  return { valid: true, cleanEmail: clean };
}

export function filterProfanity(name: string): { clean: boolean; error?: string } {
  // Word-boundary match on alphanumeric tokens to avoid false positives (class/pass).
  const tokens = name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  for (const word of BANNED_WORDS) {
    if (tokens.includes(word)) {
      return { clean: false, error: "Keep it fun and respectful! Inappropriate words detected." };
    }
  }
  return { clean: true };
}

// Goofy Boy Stage Name Generator
const BOY_ADJECTIVES = [
  "Chilli", "Vada", "Kadai", "Campus", "RMK", "Thalaiva", "Porotta",
  "Dosa", "Biriyani", "Filter", "Super", "Macho", "Mighty", "Crazy", "Velociraptor"
];
const BOY_NOUNS = [
  "Chettiar", "Master", "King", "Casanova", "Rocker", "Jr", "Prince",
  "Don", "Boy", "Hero", "Samurai", "Captain", "Sultan", "Bhai", "Tiger"
];

export function generateBoyStageName(): string {
  const adj = BOY_ADJECTIVES[Math.floor(Math.random() * BOY_ADJECTIVES.length)];
  const noun = BOY_NOUNS[Math.floor(Math.random() * BOY_NOUNS.length)];
  const num = Math.floor(Math.random() * 90) + 10;
  return `${adj} ${noun} #${num}`;
}

// Goofy Girl Anonymous Alias Generator ("Roll the Dice")
const GIRL_ADJECTIVES = [
  "Sassy", "Judge", "Curry", "Filter", "Chutney", "Raspberry", "Spicy",
  "Kulfi", "Masala", "Velvet", "Ghee", "Tindivanam", "Golden", "Royal", "Midnight"
];
const GIRL_NOUNS = [
  "Sambar", "Biriyani", "Queen", "Coffee", "Chief", "Rasam", "Paniyaram",
  "Chaat", "Vada", "Lassi", "Idli", "Payasam", "Falooda", "Sherlock", "Aunty"
];

export function generateGirlAlias(): string {
  const adj = GIRL_ADJECTIVES[Math.floor(Math.random() * GIRL_ADJECTIVES.length)];
  const noun = GIRL_NOUNS[Math.floor(Math.random() * GIRL_NOUNS.length)];
  const num = Math.floor(Math.random() * 900) + 100;
  return `${adj} ${noun} #${num}`;
}

export const DEPARTMENTS = [
  { code: "CSE", label: "Computer Science and Engineering" },
  { code: "IT", label: "Information Technology" },
  { code: "AIDS", label: "Artificial Intelligence & Data Science" },
  { code: "ECE", label: "Electronics & Communication Engineering" },
  { code: "EEE", label: "Electrical & Electronics Engineering" },
  { code: "MECH", label: "Mechanical Engineering" },
  { code: "CIVIL", label: "Civil Engineering" },
];

export const YEARS = [1, 2, 3, 4];
export const SECTIONS = ["A", "B", "C", "D", "E", "F"];
