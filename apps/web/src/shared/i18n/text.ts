export const text = {
  status: {
    stock: { none: 'Out of stock', low: 'Low', ok: 'In stock', inTransit: 'In transit', reserved: 'Reserved' },
    expiry: { expired: 'Expired', soon: 'Expiring' },
    document: {
      DRAFT: 'Draft',
      RESERVED: 'Reserved',
      PENDING_APPROVAL: 'Awaiting approval',
      IN_TRANSIT: 'In transit',
      POSTED: 'Posted',
      CANCELLED: 'Reversed',
    },
    cell: { blocked: 'Blocked' },
  },
  states: {
    retry: 'Try again',
    loading: 'Loading',
  },
  confirm: {
    cancel: 'Cancel',
    leaveTitle: 'Leave this page?',
    leaveMessage: 'You have unsaved changes. If you leave now they will be lost.',
    leaveConfirm: 'Leave',
    stay: 'Stay',
    deleteDraftTitle: 'Delete this draft?',
    deleteDraftMessage: 'The draft and all its lines will be deleted permanently.',
    deleteDraftConfirm: 'Delete draft',
  },
  appearance: {
    menu: 'Appearance',
    theme: 'Theme',
    themes: { system: 'System', light: 'Light', dark: 'Dark' },
    surface: 'Surfaces',
    surfaces: { glass: 'Glass', frosted: 'Frosted', solid: 'Solid' },
  },
};
