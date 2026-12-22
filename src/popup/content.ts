export interface PopupLink {
  readonly label: string;
  readonly href: string;
}

export interface PopupContent {
  readonly brand: string;
  readonly status: string;
  readonly detail: string;
  readonly privacy: string;
  readonly links: readonly PopupLink[];
}

export const POPUP_CONTENT: PopupContent = {
  brand: 'SafePaste',
  status: 'SafePaste is active on GitHub',
  detail:
    'Paste into a supported GitHub editor to check for potential credentials before posting. Native paste lands first; choose Redact or Dismiss in the warning.',
  privacy: 'Local-first • Zero network access • Zero secret retention',
  links: [
    {
      label: 'GitHub repository',
      href: 'https://github.com/necoz-oss/safe-paste',
    },
    {
      label: 'Privacy and safety docs',
      href: 'https://github.com/necoz-oss/safe-paste/blob/main/docs/privacy-and-safety.md',
    },
  ],
};
