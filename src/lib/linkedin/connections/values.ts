/**
 * The four results of the "1st connection" function, as stored in a cell. Stable
 * codes, never translated text: the label is chosen from an i18n key when shown.
 * Kept apart from the classifier so the interface can import it without the rest.
 */
export const FIRST_CONNECTION_VALUES = ["yes", "no", "no_linkedin", "not_verifiable"] as const;

export type FirstConnectionValue = (typeof FIRST_CONNECTION_VALUES)[number];
