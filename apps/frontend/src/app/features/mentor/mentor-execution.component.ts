import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import {
  mentorMinimumSample,
  type MentorDigest,
  type MentorExecution,
} from '@journal/shared-types';
import { formatUsd } from '../../shared/format';
import { formatPct, formatPoints, formatR } from './mentor.labels';

/**
 * Riesgo en R y recorrido MAE/MFE de la evidencia. Sin muestra suficiente
 * muestra la cobertura y qué falta registrar, nunca una métrica en cero.
 * @class
 */
@Component({
  selector: 'app-mentor-execution',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mentor-execution.component.html',
  styleUrl: './mentor-execution.component.scss',
})
export class MentorExecutionComponent {
  readonly execution = input.required<MentorExecution>();
  readonly evidence = input.required<MentorDigest['evidence']>();

  protected readonly formatUsd = formatUsd;
  protected readonly formatPct = formatPct;
  protected readonly formatR = formatR;
  protected readonly formatPoints = formatPoints;
  protected readonly minimumSample = mentorMinimumSample;

  protected readonly coverage = computed(() => this.execution().coverage);
  protected readonly risk = computed(() => this.execution().risk);
  protected readonly excursion = computed(() => this.execution().excursion);
}
