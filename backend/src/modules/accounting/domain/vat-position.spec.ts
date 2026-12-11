import { vatDueBefore, vatPosition } from './vat-position';

const history = [
  { month: '2026-10', net: -5000n },
  { month: '2026-11', net: 3000n },
  { month: '2026-12', net: 10000n },
];

describe('vatPosition', () => {
  it('carries a VAT credit forward until later months use it up', () => {
    expect(vatPosition(history, '2026-11')).toEqual({
      previousCredit: 5000n,
      net: 3000n,
      payable: 0n,
      credit: 2000n,
    });
    expect(vatPosition(history, '2026-12')).toEqual({
      previousCredit: 2000n,
      net: 10000n,
      payable: 8000n,
      credit: 0n,
    });
  });

  it('keeps the credit through a month without any document', () => {
    expect(vatPosition(history, '2027-03').previousCredit).toBe(0n);
    expect(vatPosition([history[0]], '2027-03')).toEqual({
      previousCredit: 5000n,
      net: 0n,
      payable: 0n,
      credit: 5000n,
    });
  });

  it('adds up what is owed for the finished months only', () => {
    expect(vatDueBefore(history, '2026-12')).toBe(0n);
    expect(vatDueBefore(history, '2027-01')).toBe(8000n);
  });
});
