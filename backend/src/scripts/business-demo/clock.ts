import { Prisma, PrismaClient } from '@prisma/client';

const RealDate = Date;
let offset = 0;

/** Horloge du jeu de démonstration : `new Date()` rend l’instant choisi, le reste de `Date` est inchangé. */
class DemoDate extends RealDate {
  constructor(...args: [] | ConstructorParameters<typeof Date>) {
    if (args.length) super(...(args as ConstructorParameters<typeof Date>));
    else super(RealDate.now() + offset);
  }
  static now(): number {
    return RealDate.now() + offset;
  }
  static [Symbol.hasInstance](value: unknown): boolean {
    return Object.prototype.toString.call(value) === '[object Date]';
  }
}

export function installClock(): void {
  globalThis.Date = DemoDate as DateConstructor;
}

/** Place l’horloge à un instant passé, ou la rend à l’heure réelle avec `null`. */
export function setClock(at: Date | null): void {
  offset = at ? at.getTime() - RealDate.now() : 0;
}

type Row = Record<string, unknown>;
const models = new Map(Prisma.dmmf.datamodel.models.map((model) => [model.name, model]));

/** Remplit les dates que Prisma mettrait à l’heure réelle (`@default(now())`), créations imbriquées comprises. */
function stamp(modelName: string, input: unknown): void {
  if (Array.isArray(input)) return input.forEach((row) => stamp(modelName, row));
  const row = input as Row;
  for (const field of models.get(modelName)?.fields ?? []) {
    const value = row[field.name];
    if (field.kind === 'object') {
      const nested = value as { create?: unknown; createMany?: { data: unknown } } | undefined;
      if (nested?.create) stamp(field.type, nested.create);
      if (nested?.createMany) stamp(field.type, nested.createMany.data);
    } else if (value === undefined && (field.default as { name?: string } | undefined)?.name === 'now') {
      row[field.name] = new Date();
    }
  }
}

/** Fait passer toutes les créations du service Prisma, transactions comprises, par l’horloge. */
export function followClock(prisma: PrismaClient): void {
  const dated = prisma.$extends({
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          const input = args as { data?: unknown; create?: unknown };
          if (offset && operation.startsWith('create')) stamp(model, input.data);
          if (offset && operation === 'upsert') stamp(model, input.create);
          return query(args);
        },
      },
    },
  });
  const target = prisma as unknown as Row;
  // PrismaService remplace `$transaction` sur l’instance : on repart de la méthode d’origine.
  target.$transaction = (...args: unknown[]) =>
    (PrismaClient.prototype.$transaction as (...input: unknown[]) => unknown).apply(dated, args);
  for (const name of models.keys()) {
    const delegate = name[0].toLowerCase() + name.slice(1);
    target[delegate] = (dated as unknown as Row)[delegate];
  }
}
