// These exposed values are published only after the widget mounts or receives an interaction.
export const LATE_COMPONENT_KEYS: Record<string, readonly string[]> = {
  Kanban: ['selectedCard', 'lastAddedCard', 'lastRemovedCard', 'lastUpdatedCard', 'lastCardMovement'],
  Map: ['bounds', 'selectedMarker'],
};

export const EXPOSED_PROPERTY_ALIASES: Record<string, Record<string, string>> = {
  Button: { text: 'buttonText', visibility: 'isVisible', disabledState: 'isDisabled', loadingState: 'isLoading' },
};
