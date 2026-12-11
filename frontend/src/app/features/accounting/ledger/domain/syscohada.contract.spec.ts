import { describe, expect, it } from 'vitest';
import { parseSyscohada } from './syscohada.contract';

const line = (ref: string, amount: string) => ({
  ref,
  label: ref,
  total: ref.endsWith('Z'),
  amount,
  previous: null,
});

function statements(assets = '100.00', liabilities = '100.00') {
  return {
    balanceSheet: {
      assets: [line('BZ', assets)],
      liabilities: [line('DZ', liabilities)],
      balanced: assets === liabilities,
    },
    incomeStatement: [line('XI', '-5.00')],
    cashFlow: [line('ZH', '7.00')],
    cashReconciled: true,
  };
}

describe('États SYSCOHADA', () => {
  it('conserve l’ordre et les montants des postes', () => {
    const result = parseSyscohada(statements());
    expect(result?.incomeStatement[0]).toMatchObject({ ref: 'XI', amount: '-5.00', previous: null });
  });

  it('refuse un bilan annoncé équilibré alors que les totaux diffèrent', () => {
    const wrong = statements('100.00', '99.99');
    wrong.balanceSheet.balanced = true;
    expect(() => parseSyscohada(wrong)).toThrow();
  });

  it('refuse deux fois le même poste', () => {
    const wrong = statements();
    wrong.cashFlow.push(wrong.cashFlow[0]!);
    expect(() => parseSyscohada(wrong)).toThrow();
  });

  it('tolère une API qui ne fournit pas encore ces états', () => {
    expect(parseSyscohada(undefined)).toBeNull();
  });
});
