/** Longueur minimale : contrôlée à part. Ici, les mots de passe devinables. */
const COMMON = /password|motdepasse|azerty|qwerty|12345678|dsolar/i;

export function weakPasswordReason(
  password: string,
  owner: { email: string; fullName: string },
): string | null {
  const lower = password.toLowerCase();
  if (new Set(lower).size < 5) return 'Ce mot de passe répète trop les mêmes caractères.';
  if (COMMON.test(lower)) return 'Ce mot de passe est trop courant : choisissez une phrase plus originale.';
  const personal = [owner.email.split('@')[0], ...owner.fullName.split(/\s+/)]
    .map((part) => part.toLowerCase())
    .filter((part) => part.length >= 4);
  if (personal.some((part) => lower.includes(part)))
    return 'Le mot de passe ne doit pas contenir votre nom ni votre adresse e-mail.';
  return null;
}
