import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CustomerInput } from '../application/customers.port';

type Identity = Pick<CustomerInput, 'name' | 'phone' | 'email'>;

/** « Société  Élevage » et « societe elevage » désignent le même client. */
const nameKey = (value: Prisma.Sql) =>
  Prisma.sql`regexp_replace(translate(lower(${value}), 'àâäáãéèêëíìîïóòôöõúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]', '', 'g')`;
/** Numéro sans espaces ni indicatif du Sénégal : « +221 77 123 45 67 » vaut « 771234567 ». */
const phoneKey = (value: Prisma.Sql) =>
  Prisma.sql`regexp_replace(regexp_replace(${value}, '\\D', '', 'g'), '^(00)?221(\\d{9})$', '\\2')`;

/**
 * Refuse un client déjà enregistré, y compris dans le portefeuille d’un collègue : même téléphone, même
 * e-mail, ou même nom quand le téléphone ne permet pas de distinguer deux personnes.
 * Le verrou couvre deux créations simultanées ; il est rendu à la fin de la transaction.
 */
export async function assertNewCustomer(
  tx: Prisma.TransactionClient,
  input: Identity,
  scope: { commercialId?: string },
  current?: { id: string } & Identity,
): Promise<void> {
  const name = input.name === current?.name ? null : input.name;
  const phone = input.phone && input.phone !== current?.phone ? input.phone : null;
  const email = input.email && input.email !== current?.email ? input.email : null;
  if (!name && !phone && !email) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('customer-identity'))`;
  const [existing] = await tx.$queryRaw<Array<{ name: string; commercialId: string | null }>>(Prisma.sql`
    SELECT name, "commercialId" FROM "Customer"
    WHERE (${current?.id ?? null}::uuid IS NULL OR id <> ${current?.id ?? null}::uuid) AND (
      (length(${phoneKey(Prisma.sql`${phone}::text`)}) >= 6
        AND ${phoneKey(Prisma.sql`phone`)} = ${phoneKey(Prisma.sql`${phone}::text`)})
      OR lower(trim(email)) = lower(trim(${email}::text))
      OR (${nameKey(Prisma.sql`${name}::text`)} <> ''
        AND ${nameKey(Prisma.sql`name`)} = ${nameKey(Prisma.sql`${name}::text`)}
        AND (coalesce(phone, '') = '' OR coalesce(${input.phone ?? null}::text, '') = ''))
    ) LIMIT 1`);
  if (!existing) return;
  throw new ConflictException(
    !scope.commercialId || existing.commercialId === scope.commercialId
      ? `Ce client existe déjà : ${existing.name}. Utilisez sa fiche. S’il s’agit d’une autre personne, chaque fiche doit avoir son propre téléphone et son propre e-mail.`
      : 'Ce client est déjà enregistré, mais pas dans votre portefeuille : demandez à l’administrateur de vous l’attribuer.',
  );
}
