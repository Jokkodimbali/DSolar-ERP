import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '../../..');

describe('droits du compte PostgreSQL restreint', () => {
  it('couvrent toutes les tables du schéma', () => {
    const schema = readFileSync(join(root, 'prisma/schema.prisma'), 'utf8');
    const script = readFileSync(join(root, 'scripts/provision-runtime-role.sql'), 'utf8');
    const models = [...schema.matchAll(/^model (\w+) \{/gm)].map((match) => match[1]!);
    expect(models.length).toBeGreaterThan(80);
    expect(models.filter((model) => !script.includes(`'${model}'`))).toEqual([]);
  });
});
