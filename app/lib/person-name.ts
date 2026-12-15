/**
 * Person names (customer and staff full names, address recipient names).
 *
 * A name is shown in many places (admin lists, invoices, emails), so it must
 * never carry markup or code. Letters in any language, digits, spaces and the
 * punctuation real names use (. ' - ( ) ،) are allowed; anything that can open
 * a tag, an attribute, a script or a link is refused.
 *
 * The database enforces the same rule (fn_person_name_is_safe), so a request
 * that skips this app is refused too. Keep the two in step.
 */
const UNSAFE_CHARS = /[<>{}[\]\\`"=;/@#$%^&*|~+]/;
const UNSAFE_WORDS = /(:\/\/|javascript:|script|on[a-z]+\s*=)/i;

export function isSafePersonName(value: string): boolean {
  const v = value.normalize("NFKC");
  // control characters (also invisible direction marks used to hide text)
  if (/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/.test(v)) return false;
  return !UNSAFE_CHARS.test(v) && !UNSAFE_WORDS.test(v);
}

export const PERSON_NAME_INVALID = "name:invalid";
