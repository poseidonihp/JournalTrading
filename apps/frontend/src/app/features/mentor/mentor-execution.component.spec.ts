import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { MentorExecution } from '@journal/shared-types';
import { describe, expect, it } from 'vitest';
import { MentorExecutionComponent } from './mentor-execution.component';

const evidence = {
  label: 'Sep–Nov 2026',
  from: '2026-09-01T00:00:00.000Z',
  to: '2026-11-30T23:59:59.999Z',
  trades: 46,
  netBeforeDataFees: '218.22',
  previous: null,
};

const uncovered: MentorExecution = {
  coverage: { trades: 46, withRisk: 0, withTarget: 0, withMae: 2, withMfe: 2 },
  risk: null,
  excursion: null,
};

describe('MentorExecutionComponent', () => {
  let fixture: ComponentFixture<MentorExecutionComponent>;

  async function render(execution: MentorExecution): Promise<HTMLElement> {
    fixture = TestBed.createComponent(MentorExecutionComponent);
    fixture.componentRef.setInput('execution', execution);
    fixture.componentRef.setInput('evidence', evidence);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('sin muestra dice qué falta registrar y no muestra métricas en cero', async () => {
    const element = await render(uncovered);
    const missing = element.querySelector('[data-test="label-riskcoverage-mentor"]');
    expect(missing?.textContent).toContain('0 de 46');
    expect(element.querySelector('[data-test="list-risk-mentor"]')).toBeNull();
    expect(element.textContent).not.toContain('0.00R');
  });

  it('con MFE y sin MAE muestra lo que hay y un guion en lo que falta', async () => {
    const element = await render({
      coverage: { trades: 50, withRisk: 0, withTarget: 0, withMae: 0, withMfe: 50 },
      risk: null,
      excursion: {
        winnersCapturePct: 62,
        avgMaeWinners: null,
        avgMaeLosers: null,
        losers: 9,
        losersOnceGreen: 4,
      },
    });
    const excursion = element.querySelector('[data-test="list-excursion-mentor"]')?.textContent;
    expect(excursion).toContain('4 de 9');
    expect(excursion).toContain('—');
    expect(element.querySelector('[data-test="label-excursioncoverage-mentor"]')).toBeNull();
    expect(element.textContent).toContain('Cada dato necesita al menos 10 trades');
  });

  it('con muestra muestra el R medio y los perdedores que iban a favor', async () => {
    const element = await render({
      coverage: { trades: 46, withRisk: 20, withTarget: 12, withMae: 20, withMfe: 20 },
      risk: {
        avgR: -0.25,
        avgWinR: 1.5,
        avgLossR: -1.1,
        avgPlannedReward: null,
        stopsExceeded: 3,
        avgRiskMoney: '40.00',
        maxRiskMoney: '95.00',
      },
      excursion: {
        winnersCapturePct: 62,
        avgMaeWinners: 4.5,
        avgMaeLosers: 14,
        losers: 9,
        losersOnceGreen: 4,
      },
    });
    const risk = element.querySelector('[data-test="list-risk-mentor"]')?.textContent;
    expect(risk).toContain('-0.25R');
    expect(risk).toContain('+1.50R');
    expect(risk).toContain('—');
    const excursion = element.querySelector('[data-test="list-excursion-mentor"]')?.textContent;
    expect(excursion).toContain('4 de 9');
    expect(excursion).toContain('4.5 pts');
  });
});
