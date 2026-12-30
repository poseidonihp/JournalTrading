import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import {
  enumLabels,
  mentorFollowUpMinimumTrades,
  type MentorDigest,
  type MentorFollowUpStatus,
} from '@journal/shared-types';
import { formatUsd } from '../../shared/format';
import { formatPct } from './mentor.labels';

/**
 * Reglas del informe anterior contra lo que pasó después. El veredicto lo
 * calcula el backend con el peso del grupo; la IA no lo decide.
 * @class
 */
@Component({
  selector: 'app-mentor-followup',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mentor-followup.component.html',
  styleUrl: './mentor-followup.component.scss',
})
export class MentorFollowupComponent {
  readonly digest = input.required<MentorDigest>();

  protected readonly formatUsd = formatUsd;
  protected readonly formatPct = formatPct;
  protected readonly minimumTrades = mentorFollowUpMinimumTrades;

  protected readonly items = computed(() => this.digest().followUp);
  protected readonly previousLabel = computed(
    () => this.digest().previousAdvice?.periodLabel ?? 'Informe anterior',
  );

  protected statusLabel(status: MentorFollowUpStatus): string {
    return enumLabels.mentorFollowUp[status];
  }

  protected statusClass(status: MentorFollowUpStatus): string {
    return `fu-status fu-${status.toLowerCase()}`;
  }
}
