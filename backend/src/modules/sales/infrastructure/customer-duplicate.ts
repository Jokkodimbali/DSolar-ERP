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
 * Condition SQL de recherche sur « Customer » c, avec les mêmes tolérances que le contrôle des doublons :
 * un client refusé comme déjà existant est toujours trouvable. Les mots du nom viennent dans n’importe quel ordre.
 */
export function customerMatches(search: string): Prisma.Sql {
  const text = search.toLowerCase();
  const words = text
    .split(/\s+/)
    .map((word) => word.normalize('NFD').replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);
  const phone = /^[+\d\s().-]+$/.test(search)
    ? search
        .replace(/^\s*(?:\+|00)\s*221/, '')
        .replace(/\D/g, '')
        .replace(/^221(?=\d{9}$)/, '')
    : '';
  const taxId = search.replace(/\s/g, '').toUpperCase();
  const conditions = [
    Prisma.sql`position(${text} in lower(c.name)) > 0`,
    Prisma.sql`position(${text} in lower(c.email)) > 0`,
    Prisma.sql`position(${taxId} in upper(regexp_replace(c."taxId", '\\s', '', 'g'))) > 0`,
  ];
  if (words.length)
    conditions.push(
      Prisma.sql`(${Prisma.join(
        words.map((word) => Prisma.sql`position(${word} in ${nameKey(Prisma.sql`c.name`)}) > 0`),
        ' AND ',
      )})`,
    );
  if (phone) conditions.push(Prisma.sql`position(${phone} in ${phoneKey(Prisma.sql`c.phone`)}) > 0`);
  return Prisma.sql`(${Prisma.join(conditions, ' OR ')})`;
}

/**
 * Refuse un client déjà enregistré, y compris dans le portefeuille d’un collègue : même téléphone, même
 * e-mail, ou même nom quand le téléphone ne permet pas de distinguer deux personnes.
 * Le verrou couvre deux créations simultanées ; il est rendu à la fin de la transaction.
 */
export async function assertNewCustomer(
  tx: Prisma.TransactionClient,
  input: Identity,
  current?: { id: string } & Identity,
): Promise<void> {
  const name = input.name === current?.name ? null : input.name;
  const phone = input.phone && input.phone !== current?.phone ? input.phone : null;
  const email = input.email && input.email !== current?.email ? input.email : null;
  if (!name && !phone && !email) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('customer-identity'))`;
  const [existing] = await tx.$queryRaw<Array<{ name: string }>>(Prisma.sql`
    SELECT name FROM "Customer"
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
    `Ce client existe déjà : ${existing.name}. Recherchez-le et utilisez sa fiche. S’il s’agit d’une autre personne, chaque fiche doit avoir son propre téléphone et son propre e-mail.`,
  );
}
