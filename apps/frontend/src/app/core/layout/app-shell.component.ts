import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  linkedSignal,
  signal,
  type Signal,
} from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet, isActive } from '@angular/router';
import { CdkMenu, CdkMenuItem, CdkMenuTrigger } from '@angular/cdk/menu';
import { Dialog } from '@angular/cdk/dialog';
import { LucideAngularModule, Sun, Moon, LogOut, Plus, Menu, X, ChevronDown } from 'lucide-angular';

import { ThemeService } from '../theme/theme.service';
import { AuthStore } from '../auth/auth.store';
import { IdleTimeoutService } from '../auth/idle-timeout.service';
import { AccountsStore } from '../accounts/accounts.store';
import { AccountSelectorComponent } from './account-selector.component';
import { BrandMarkComponent } from '../../shared/ui/brand-mark.component';
import {
  TradeFormDialogComponent,
  type TradeFormDialogData,
} from '../../features/trades/trade-form-dialog.component';
import type { Trade } from '@journal/shared-types';
import type { INavGroup, NavEntry } from './app-shell.types';

const navEntries: readonly NavEntry[] = [
  { kind: 'link', label: 'Dashboard', route: '/dashboard' },
  { kind: 'link', label: 'Trades', route: '/trades' },
  {
    kind: 'group',
    id: 'nav-gestion',
    label: 'Gestión',
    children: [
      { kind: 'link', label: 'Notebook', route: '/notebook' },
      { kind: 'link', label: 'Capital', route: '/capital' },
      { kind: 'link', label: 'Instrumentos', route: '/instruments' },
      { kind: 'link', label: 'Tipos de trade', route: '/tipos-trade' },
      { kind: 'link', label: 'Usuarios', route: '/users' },
    ],
  },
  { kind: 'link', label: 'Reports', route: '/reports' },
  { kind: 'link', label: 'Mentor Mode', route: '/mentor' },
  { kind: 'link', label: 'Tracker', route: '/tracker' },
  { kind: 'link', label: 'Accounts', route: '/accounts' },
  { kind: 'link', label: 'Playbooks', route: '/playbooks', disabled: true },
  { kind: 'link', label: 'Trade Replay', route: '/replay', disabled: true },
  { kind: 'link', label: 'Resource Center', route: '/resources', disabled: true },
];

/** Estrecha la unión a grupo para poder filtrar sin casts. */
function isNavGroup(entry: NavEntry): entry is INavGroup {
  return entry.kind === 'group';
}

/**
 * Crea una señal por grupo que indica si la ruta activa es uno de sus hijos.
 * @param router Router del que derivan las señales de ruta activa
 * @returns Señales indexadas por id de grupo
 */
function buildGroupActiveMap(router: Router): ReadonlyMap<string, Signal<boolean>> {
  const groups = navEntries.filter(isNavGroup);
  return new Map(
    groups.map(group => {
      // isActive usa por defecto la misma coincidencia que routerLinkActive con exact: false.
      const childFlags = group.children.map(child => isActive(child.route, router));
      return [group.id, computed(() => childFlags.some(flag => flag()))] as const;
    }),
  );
}

@Component({
  selector: 'app-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    LucideAngularModule,
    AccountSelectorComponent,
    BrandMarkComponent,
    CdkMenuTrigger,
    CdkMenu,
    CdkMenuItem,
  ],
  templateUrl: './app-shell.component.html',
  styleUrl: './app-shell.component.scss',
})
export class AppShellComponent {
  protected readonly theme = inject(ThemeService);
  private readonly auth = inject(AuthStore);
  private readonly accountsStore = inject(AccountsStore);
  private readonly dialog = inject(Dialog);
  private readonly router = inject(Router);

  constructor() {
    inject(IdleTimeoutService).start(inject(DestroyRef));
  }

  protected readonly iconSun = Sun;
  protected readonly iconMoon = Moon;
  protected readonly iconLogout = LogOut;
  protected readonly iconPlus = Plus;
  protected readonly iconMenu = Menu;
  protected readonly iconClose = X;

  /** Estado del drawer lateral en viewports móviles (<768px). */
  protected readonly sidebarOpen = signal(false);

  protected toggleSidebar(): void {
    this.sidebarOpen.update(v => !v);
  }

  protected closeSidebar(): void {
    this.sidebarOpen.set(false);
  }

  protected readonly iconChevron = ChevronDown;

  /** Señal por grupo: true si la ruta activa es uno de sus hijos. */
  private readonly groupActive = buildGroupActiveMap(this.router);

  /** Id del grupo cuya página está abierta ahora mismo, o null. */
  private readonly activeGroupId = computed(() => {
    for (const [id, active] of this.groupActive) {
      if (active()) {
        return id;
      }
    }
    return null;
  });

  /** Grupo desplegado: arranca cerrado y se reabre al entrar a una de sus páginas. */
  private readonly openGroupId = linkedSignal(() => this.activeGroupId());

  protected isGroupOpen(group: INavGroup): boolean {
    return this.openGroupId() === group.id;
  }

  /** Resalta el padre cuando su hijo activo queda oculto al plegar. */
  protected isGroupActive(group: INavGroup): boolean {
    return this.activeGroupId() === group.id;
  }

  protected toggleGroup(group: INavGroup): void {
    this.openGroupId.update(current => (current === group.id ? null : group.id));
  }

  protected readonly user = this.auth.user;
  protected readonly accountLabel = computed(() => {
    const id = this.accountsStore.selectedId();
    if (id === 'ALL') {
      const n = this.accountsStore.accounts().length;
      return n === 0 ? 'Sin cuentas' : `Todas las cuentas · ${n}`;
    }
    const sel = this.accountsStore.selected();
    if (!sel) {
      return 'Sin cuenta';
    }
    return sel.broker ? `${sel.broker} · ${sel.currency}` : sel.currency;
  });
  protected readonly initial = computed(() => {
    const u = this.auth.user();
    if (!u) {
      return 'J';
    }
    return (u.displayName || u.email).charAt(0).toUpperCase();
  });

  protected readonly nav = navEntries;

  async logout(): Promise<void> {
    await this.auth.logout();
    globalThis.location.href = '/login';
  }

  openNewTrade(): void {
    const data: TradeFormDialogData = {};
    this.dialog.open<Trade | null, TradeFormDialogData, TradeFormDialogComponent>(
      TradeFormDialogComponent,
      {
        data,
        hasBackdrop: true,
        backdropClass: ['bg-black/40'],
        panelClass: ['p-0'],
        autoFocus: 'first-tabbable',
        disableClose: true,
      },
    );
  }
}
