import { TestBed } from '@angular/core/testing';
import type { MentorDigest, MentorFollowUp } from '@journal/shared-types';
import { describe, expect, it } from 'vitest';
import { MentorFollowupComponent } from './mentor-followup.component';

const kept: MentorFollowUp = {
  rule: 'No operes los viernes.',
  intent: 'AVOID',
  dimensionId: 'WEEKDAY',
  bucketKey: '5',
  label: 'Viernes',
  dimensionLabel: 'Día de la semana',
  before: { trades: 9, tradesPct: 18, netBeforeDataFees: '-90.00', expectancy: '-10.00' },
  after: { trades: 1, tradesPct: 8, netBeforeDataFees: '12.00', expectancy: '12.00' },
  status: 'KEPT',
};
const broken: MentorFollowUp = { ...kept, rule: 'Reduce los short.', status: 'BROKEN' };

const digest = {
  period: { label: 'Noviembre 2026' },
  previousAdvice: { periodLabel: 'Octubre 2026' },
  followUp: [kept, broken],
} as unknown as MentorDigest;

describe('MentorFollowupComponent', () => {
  it('muestra cada regla con su veredicto y el antes y ahora', async () => {
    const fixture = TestBed.createComponent(MentorFollowupComponent);
    fixture.componentRef.setInput('digest', digest);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    const items = element.querySelectorAll('[data-test="item-rule-followup"]');
    expect(items).toHaveLength(digest.followUp.length);
    expect(items[0]?.textContent).toContain('Cumplida');
    expect(items[0]?.textContent).toContain('18% → 8%');
    expect(items[1]?.textContent).toContain('Incumplida');
    expect(element.textContent).toContain('Octubre 2026 → Noviembre 2026');
  });

  it('sin el dato en el periodo muestra un guion y no un cero', async () => {
    const unmeasured: MentorFollowUp = { ...kept, after: null, status: 'UNKNOWN' };
    const fixture = TestBed.createComponent(MentorFollowupComponent);
    fixture.componentRef.setInput('digest', { ...digest, followUp: [unmeasured] });
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    const item = element.querySelector('[data-test="item-rule-followup"]')?.textContent;
    expect(item).toContain('18% → —');
    expect(item).toContain('Sin veredicto');
    expect(item).not.toContain('$0.00');
  });
});
