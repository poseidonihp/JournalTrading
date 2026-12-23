/** Enlace hoja del menú lateral. */
export interface INavLink {
  kind: 'link';
  label: string;
  route: string;
  disabled?: boolean;
}

/** Grupo desplegable del menú lateral: agrupa enlaces, no navega. */
export interface INavGroup {
  kind: 'group';
  id: string;
  label: string;
  children: readonly INavLink[];
}

export type NavEntry = INavLink | INavGroup;
